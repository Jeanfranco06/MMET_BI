import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EtlService } from '../database/etl.service';
import { bindParameters, DatabaseService, DatabaseTransaction } from '../database/database.service';
import { bloquearParticipacion, comprobarProgramaDisponible } from './programa-exclusivo';
import {
  CrearAsignacionDto,
  CrearEstudianteDto,
  CrearEventoIndiceDto,
  CrearSesionDto,
  EstadoSesionDto,
  RegistrarAsistenciaDto,
  RegistrarResultadoDto,
} from './operacion.controller';

@Injectable()
export class OperacionService {
  constructor(private readonly db: DatabaseService, private readonly etl: EtlService) {}

  async getEstudiantes(f: { buscar?: string; facultad?: string; page?: number; pageSize?: number }) {
    const page = f.page ?? 1;
    const pageSize = f.pageSize ?? 15;
    const offset = (page - 1) * pageSize;
    const params = {
      buscar: f.buscar ? `%${f.buscar}%` : null,
      facultad: f.facultad || null,
      offset,
      pageSize,
    };

    const whereClause = `
      WHERE (@facultad IS NULL OR e.facultad = @facultad)
        AND (
          @buscar IS NULL
          OR e.codigo_estudiante LIKE @buscar
          OR e.nombres LIKE @buscar
          OR e.apellidos LIKE @buscar
          OR e.correo_institucional LIKE @buscar
          OR e.carrera LIKE @buscar
        )
    `;

    const [countRows, rows] = await Promise.all([
      this.db.query<{ total_registros: number }>(
        `SELECT COUNT(*) AS total_registros FROM dbo.estudiantes e ${whereClause}`,
        params,
      ),
      this.db.query(
        `
        SELECT
          e.id_estudiante,
          e.codigo_estudiante,
          e.nombres,
          e.apellidos,
          e.correo_institucional,
          e.edad_anios,
          e.sexo_codificado,
          e.facultad,
          e.carrera,
          e.ciclo_academico,
          COUNT(a.id_asignacion) AS programas_inscritos,
          COALESCE(STRING_AGG(p.codigo_programa, ', '), '') AS programas_codigos
        FROM dbo.estudiantes e
        LEFT JOIN dbo.asignaciones a ON a.id_estudiante = e.id_estudiante
        LEFT JOIN dbo.programas p ON p.id_programa = a.id_programa
        ${whereClause}
        GROUP BY
          e.id_estudiante,
          e.codigo_estudiante,
          e.nombres,
          e.apellidos,
          e.correo_institucional,
          e.edad_anios,
          e.sexo_codificado,
          e.facultad,
          e.carrera,
          e.ciclo_academico
        ORDER BY e.id_estudiante DESC
        LIMIT @pageSize OFFSET @offset
        `,
        params,
      ),
    ]);

    const totalRegistros = Number(countRows[0]?.total_registros || 0);
    return {
      paginacion: {
        page,
        pageSize,
        totalRegistros,
        totalPaginas: Math.max(1, Math.ceil(totalRegistros / pageSize)),
      },
      estudiantes: rows.map((r) => ({
        ...r,
        id_estudiante: Number(r.id_estudiante),
        edad_anios: Number(r.edad_anios),
        ciclo_academico: Number(r.ciclo_academico),
        programas_inscritos: Number(r.programas_inscritos || 0),
        programas_codigos: r.programas_codigos ? String(r.programas_codigos).split(', ') : [],
      })),
    };
  }

  async crearEstudiante(dto: CrearEstudianteDto) {
    const codigo = dto.codigo_estudiante.trim().toUpperCase();
    const correo = dto.correo_institucional.trim().toLowerCase();
    const nombres = dto.nombres.trim();
    const apellidos = dto.apellidos.trim();
    const facultad = dto.facultad.trim();
    const carrera = dto.carrera.trim();

    if (dto.edad_anios < 18 || dto.edad_anios > 99) {
      throw new BadRequestException('La edad del estudiante debe estar entre 18 y 99 años.');
    }
    if (dto.ciclo_academico < 1 || dto.ciclo_academico > 14) {
      throw new BadRequestException('El ciclo académico debe estar entre 1 y 14.');
    }

    const dup = await this.db.query<{ codigo_estudiante: string; correo_institucional: string }>(
      `
      SELECT codigo_estudiante, correo_institucional
      FROM dbo.estudiantes
      WHERE codigo_estudiante = @codigo OR LOWER(correo_institucional) = @correo LIMIT 1`,
      { codigo, correo },
    );
    if (dup.length > 0) {
      if (dup[0].codigo_estudiante.toUpperCase() === codigo) {
        throw new ConflictException(`Ya existe un estudiante registrado con el código ${codigo}.`);
      }
      throw new ConflictException(`Ya existe un estudiante registrado con el correo ${correo}.`);
    }

    try {
      const inserted = await this.db.query<any>(
        `INSERT INTO dbo.estudiantes(codigo_estudiante,nombres,apellidos,correo_institucional,edad_anios,sexo_codificado,facultad,carrera,ciclo_academico) VALUES(@codigo,@nombres,@apellidos,@correo,@edad,@sexo,@facultad,@carrera,@ciclo) RETURNING *`,
        {
          codigo,
          nombres,
          apellidos,
          correo,
          edad: dto.edad_anios,
          sexo: dto.sexo_codificado,
          facultad,
          carrera,
          ciclo: dto.ciclo_academico,
        },
      );

      return {
        ok: true,
        mensaje: `Estudiante ${codigo} (${nombres} ${apellidos}) registrado correctamente.`,
        estudiante: inserted[0],
      };
    } catch (err: any) {
      if (err?.code === '23505') {
        throw new ConflictException('El código de estudiante o el correo institucional ya se encuentran registrados.');
      }
      throw new BadRequestException(err?.message || 'Error al registrar el estudiante en PostgreSQL.');
    }
  }

  async crearAsignacion(dto: CrearAsignacionDto) {
    const [estRows, progRows, existingRows] = await Promise.all([
      this.db.query<any>(
        `SELECT id_estudiante, codigo_estudiante, nombres, apellidos FROM dbo.estudiantes WHERE id_estudiante = @id`,
        { id: dto.id_estudiante },
      ),
      this.db.query<any>(
        `
        SELECT
          id_programa,
          codigo_programa,
          nombre_programa,
          estado_programa,
          to_char(ventana_inicial_inicio, 'YYYY-MM-DD') AS ventana_inicial_inicio,
          to_char(ventana_inicial_fin, 'YYYY-MM-DD') AS ventana_inicial_fin,
          to_char(ventana_final_inicio, 'YYYY-MM-DD') AS ventana_final_inicio,
          to_char(ventana_final_fin, 'YYYY-MM-DD') AS ventana_final_fin
        FROM dbo.programas
        WHERE id_programa = @id
        `,
        { id: dto.id_programa },
      ),
      this.db.query<any>(
        `
        SELECT id_asignacion
        FROM dbo.asignaciones
        WHERE id_estudiante = @idEst AND id_programa = @idProg
        `,
        { idEst: dto.id_estudiante, idProg: dto.id_programa },
      ),
    ]);

    if (!estRows.length) {
      throw new NotFoundException(`No existe el estudiante con id ${dto.id_estudiante}.`);
    }
    if (!progRows.length) {
      throw new NotFoundException(`No existe el programa con id ${dto.id_programa}.`);
    }
    if (progRows[0].estado_programa === 'CANCELADO') {
      throw new BadRequestException(`El programa ${progRows[0].codigo_programa} está CANCELADO y no admite inscripciones.`);
    }
    if (existingRows.length > 0) {
      throw new ConflictException(
        `El estudiante ${estRows[0].codigo_estudiante} ya se encuentra inscrito en el programa ${progRows[0].codigo_programa}.`,
      );
    }

    const fechaInscripcion = dto.fecha_inscripcion
      ? String(dto.fecha_inscripcion).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    let prog = progRows[0];
    let tieneVentanasActivas =
      (prog.estado_programa === 'ACTIVO' || prog.estado_programa === 'PLANIFICADO') &&
      Boolean(
        prog.ventana_inicial_inicio &&
          prog.ventana_inicial_fin &&
          prog.ventana_final_inicio &&
          prog.ventana_final_fin,
      );

    const tx = await this.db.beginTransaction();
    try {
      await bloquearParticipacion(tx, dto.id_estudiante);
      const locked = await tx.client.query('SELECT * FROM dbo.programas WHERE id_programa=$1 FOR UPDATE', [dto.id_programa]);
      if (!locked.rows.length) throw new NotFoundException('Programa no encontrado.');
      prog = locked.rows[0];
      tieneVentanasActivas = ['PLANIFICADO','ACTIVO'].includes(prog.estado_programa);
      if (!tieneVentanasActivas) throw new BadRequestException('El programa no admite inscripciones.');
      await comprobarProgramaDisponible(tx, dto.id_estudiante, dto.id_programa, fechaInscripcion);
      const reqIns = tx.request();
      reqIns.input('idEst', dto.id_estudiante);
      reqIns.input('idProg', dto.id_programa);
      reqIns.input('fecha', fechaInscripcion);
      const insRes = await reqIns.query(`
WITH nueva AS (
 INSERT INTO dbo.asignaciones(id_estudiante,id_programa,fecha_inscripcion,estado_asignacion)
 VALUES(@idEst,@idProg,CAST(@fecha AS DATE),'INSCRITO') RETURNING *
), historial AS (
 INSERT INTO dbo.historial_estados_asignacion(id_asignacion,estado_anterior,estado_nuevo,fecha_efectiva,motivo_codigo)
 SELECT id_asignacion,NULL,'INSCRITO',fecha_inscripcion,'INSCRIPCION_DIRECTA' FROM nueva
) SELECT * FROM nueva
`);

      const asignacion = insRes.recordset?.[0];
      let oportunidadesGeneradas = 0;

      if (tieneVentanasActivas && asignacion?.id_asignacion) {
        const reqOps = tx.request();
        reqOps.input('idAsig', Number(asignacion.id_asignacion));
        reqOps.input('idEst', dto.id_estudiante);
        reqOps.input('idProg', dto.id_programa);
        reqOps.input('viIni', prog.ventana_inicial_inicio);
        reqOps.input('viFin', prog.ventana_inicial_fin);
        reqOps.input('vfIni', prog.ventana_final_inicio);
        reqOps.input('vfFin', prog.ventana_final_fin);

        const opsRes = await reqOps.query(`
WITH instrumento AS (
 SELECT i.id_instrumento, v.id_version_instrumento FROM dbo.cat_instrumentos i
 LEFT JOIN LATERAL (SELECT id_version_instrumento FROM dbo.instrumento_versiones WHERE id_instrumento=i.id_instrumento AND estado_contenido='PUBLICADO' ORDER BY id_version_instrumento DESC LIMIT 1) v ON true
 WHERE i.codigo_instrumento='PSS-10' AND i.activo=1 ORDER BY i.id_instrumento LIMIT 1
), nuevas AS (
 INSERT INTO dbo.oportunidades_evaluacion(id_asignacion,id_estudiante,id_programa,id_instrumento,codigo_instrumento,id_evento_indice,momento,fecha_ventana_inicio,fecha_ventana_fin,fecha_prevista,aplicable,id_version_instrumento)
 SELECT @idAsig,@idEst,@idProg,i.id_instrumento,'PSS-10',NULL,d.momento,d.inicio,d.fin,d.prevista,1,i.id_version_instrumento
 FROM instrumento i CROSS JOIN (VALUES('INICIAL',CAST(@viIni AS DATE),CAST(@viFin AS DATE),CAST(@viFin AS DATE)),('FINAL',CAST(@vfIni AS DATE),CAST(@vfFin AS DATE),CAST(@vfIni AS DATE))) AS d(momento,inicio,fin,prevista)
 RETURNING id_oportunidad
) SELECT count(*) AS generadas FROM nuevas
`);
        oportunidadesGeneradas = Number(opsRes.recordset?.[0]?.generadas || 0);
      }

      await tx.commit();

      return {
        ok: true,
        mensaje:
          oportunidadesGeneradas > 0
            ? `Estudiante ${estRows[0].codigo_estudiante} inscrito en ${prog.codigo_programa}. Se generaron automáticamente ${oportunidadesGeneradas} oportunidades PSS-10 (INICIAL y FINAL).`
            : `Estudiante ${estRows[0].codigo_estudiante} inscrito en ${prog.codigo_programa}.`,
        asignacion,
        oportunidades_generadas: oportunidadesGeneradas,
      };
    } catch (err: any) {
      await tx.rollback();
      if (err instanceof ConflictException || err instanceof NotFoundException || err instanceof BadRequestException) throw err;
      if (err?.code === '23505') {
        throw new ConflictException(
          `El estudiante ${estRows[0].codigo_estudiante} ya se encuentra inscrito en ${prog.codigo_programa}.`,
        );
      }
      throw new BadRequestException(err?.message || 'Error al registrar la inscripción en PostgreSQL.');
    }
  }

  async getCategoriasEvento() {
    return this.db.query(
      `
      SELECT id_categoria_evento, codigo_categoria, nombre_categoria
      FROM dbo.cat_categorias_evento_indice
      WHERE activo = 1
      ORDER BY id_categoria_evento
      `,
    );
  }

  async getEventosIndice(f: { idEstudiante?: number; codigoEstudiante?: string }) {
    const rows = await this.db.query(
      `
      SELECT ev.id_evento_indice,
        ev.id_estudiante,
        e.codigo_estudiante,
        e.nombres,
        e.apellidos,
        ev.id_categoria_evento,
        c.codigo_categoria,
        c.nombre_categoria,
        ev.codigo_evento_local,
        ev.anio_ocurrencia_aprox,
        ev.descripcion_evento,
        ev.antecedente_clinico_externo,
        ev.requiere_derivacion,
        ev.vigente,
        ev.creado_en
      FROM dbo.eventos_indice ev
      JOIN dbo.estudiantes e ON e.id_estudiante = ev.id_estudiante
      JOIN dbo.cat_categorias_evento_indice c ON c.id_categoria_evento = ev.id_categoria_evento
      WHERE (@idEst IS NULL OR ev.id_estudiante = @idEst)
        AND (@codEst IS NULL OR e.codigo_estudiante LIKE @codEst)
      ORDER BY ev.creado_en DESC, ev.id_evento_indice DESC LIMIT 60`,
      {
        idEst: f.idEstudiante ?? null,
        codEst: f.codigoEstudiante ? `%${f.codigoEstudiante}%` : null,
      },
    );

    return rows.map((r) => ({
      ...r,
      id_evento_indice: Number(r.id_evento_indice),
      id_estudiante: Number(r.id_estudiante),
      id_categoria_evento: Number(r.id_categoria_evento),
      anio_ocurrencia_aprox: r.anio_ocurrencia_aprox != null ? Number(r.anio_ocurrencia_aprox) : null,
      antecedente_clinico_externo: Boolean(r.antecedente_clinico_externo),
      requiere_derivacion: Boolean(r.requiere_derivacion),
      vigente: Boolean(r.vigente),
    }));
  }

  async crearEventoIndice(dto: CrearEventoIndiceDto) {
    if (!Number.isInteger(dto.id_asignacion) || dto.id_asignacion < 1) {
      throw new BadRequestException('Primero inscriba al estudiante en un programa y seleccione su inscripción.');
    }
    const tx = await this.db.beginTransaction();
    try {
      const enrollment = (await tx.client.query(`SELECT a.id_asignacion,a.id_estudiante,
          dbo.estado_asignacion_en_fecha(a.id_asignacion,(CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date) AS estado_hoy,
          a.estado_asignacion,p.estado_programa
        FROM dbo.asignaciones a JOIN dbo.programas p USING(id_programa)
        WHERE a.id_asignacion=$1 AND a.id_estudiante=$2 FOR UPDATE OF a`,
        [dto.id_asignacion,dto.id_estudiante])).rows[0];
      if (!enrollment) throw new BadRequestException('La inscripción no existe o no pertenece al estudiante. Inscríbalo primero en un programa.');
      if ((enrollment.estado_hoy || enrollment.estado_asignacion) === 'RETIRADO') {
        throw new BadRequestException('La inscripción está retirada. No se puede registrar el evento para ese programa.');
      }
      if (!['PLANIFICADO','ACTIVO'].includes(enrollment.estado_programa)) {
        throw new BadRequestException('Seleccione una inscripción en un programa ACTIVO o PLANIFICADO.');
      }
      // Serializa EVT-01, EVT-02, ... por estudiante sin bloquear las claves foráneas de otras inscripciones.
      const student = (await tx.client.query(`SELECT id_estudiante,codigo_estudiante FROM dbo.estudiantes
        WHERE id_estudiante=$1 FOR NO KEY UPDATE`, [dto.id_estudiante])).rows[0];
      if (!student) throw new NotFoundException('El estudiante no existe.');
      const category = (await tx.client.query(`SELECT id_categoria_evento,nombre_categoria
        FROM dbo.cat_categorias_evento_indice WHERE id_categoria_evento=$1 AND activo=1`,
        [dto.id_categoria_evento])).rows[0];
      if (!category) throw new BadRequestException('La categoría del evento no existe o no está activa.');
      const previous = (await tx.client.query('SELECT codigo_evento_local FROM dbo.eventos_indice WHERE id_estudiante=$1', [dto.id_estudiante])).rows;
      let maxNum = 0;
      for (const row of previous) {
        const match = /^EVT-(\d+)$/i.exec(String(row.codigo_evento_local || '').trim());
        if (match) maxNum = Math.max(maxNum, Number(match[1]));
      }
      const code = 'EVT-' + String(Math.max(maxNum + 1, previous.length + 1)).padStart(2,'0');
      const request = tx.request();
      request.input('idEst',dto.id_estudiante); request.input('idCat',dto.id_categoria_evento);
      request.input('codigo',code); request.input('anio',dto.anio_ocurrencia_aprox ?? 0);
      request.input('desc',dto.descripcion_evento?.trim() || '');
      request.input('antExt',dto.antecedente_clinico_externo ? 1 : 0);
      request.input('reqDer',dto.requiere_derivacion ? 1 : 0);
      const inserted = await request.query(`WITH nuevo AS (
        INSERT INTO dbo.eventos_indice(id_estudiante,id_categoria_evento,codigo_evento_local,anio_ocurrencia_aprox,
          descripcion_evento,antecedente_clinico_externo,requiere_derivacion,vigente)
        VALUES(@idEst,@idCat,@codigo,NULLIF(@anio,0),NULLIF(@desc,''),@antExt,@reqDer,1) RETURNING *)
        SELECT ev.*,e.codigo_estudiante,e.nombres,e.apellidos,c.codigo_categoria,c.nombre_categoria
        FROM nuevo ev JOIN dbo.estudiantes e USING(id_estudiante)
        JOIN dbo.cat_categorias_evento_indice c USING(id_categoria_evento)`);
      const event = inserted.recordset[0];
      const generated = await this.crearPcl5EnTransaccion(tx, {
        id_asignacion: dto.id_asignacion, id_evento_indice: Number(event.id_evento_indice),
      });
      await tx.commit();
      return {
        ok: true,
        mensaje: 'Evento índice ' + code + ' registrado. Se generaron automáticamente PCL-5 INICIAL y FINAL para el programa seleccionado.',
        evento: event,
        oportunidades_generadas: generated.oportunidades_generadas,
        oportunidades: generated.oportunidades,
      };
    } catch (err: any) {
      await tx.rollback();
      if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException) throw err;
      throw new BadRequestException('No se pudo registrar el evento y sus evaluaciones PCL-5. No se guardaron cambios.');
    }
  }

  async getAsignacionesEstudiante(idEstudiante: number) {
    return this.db.query(
      `
      SELECT
        a.id_asignacion,
        a.id_estudiante,
        a.id_programa,
        dbo.estado_asignacion_en_fecha(a.id_asignacion, (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date) AS estado_asignacion,
        p.codigo_programa,
        p.nombre_programa,
        p.estado_programa,
        ((CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date
          BETWEEN GREATEST(a.fecha_inscripcion,LEAST(p.fecha_inicio,p.ventana_inicial_inicio))
          AND GREATEST(p.fecha_cierre,p.ventana_final_fin)) AS es_programa_actual,
        to_char(p.ventana_inicial_inicio, 'YYYY-MM-DD') AS ventana_inicial_inicio,
        to_char(p.ventana_inicial_fin, 'YYYY-MM-DD') AS ventana_inicial_fin,
        to_char(p.ventana_final_inicio, 'YYYY-MM-DD') AS ventana_final_inicio,
        to_char(p.ventana_final_fin, 'YYYY-MM-DD') AS ventana_final_fin
      FROM dbo.asignaciones a
      JOIN dbo.programas p ON p.id_programa = a.id_programa
      WHERE a.id_estudiante = @idEstudiante
      ORDER BY a.fecha_inscripcion DESC, a.id_asignacion DESC
      `,
      { idEstudiante },
    );
  }

  async asignarOportunidadesPcl5(dto: {
    id_asignacion: number;
    id_evento_indice: number;
    ventana_inicial_inicio?: string;
    ventana_inicial_fin?: string;
    ventana_final_inicio?: string;
    ventana_final_fin?: string;
  }) {
    const tx = await this.db.beginTransaction();
    try {
      const result = await this.crearPcl5EnTransaccion(tx, dto);
      await tx.commit();
      return result;
    } catch (err: any) {
      await tx.rollback();
      if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException) throw err;
      throw new BadRequestException('No se pudieron generar las oportunidades PCL-5.');
    }
  }

  private async crearPcl5EnTransaccion(tx: DatabaseTransaction, dto: {
    id_asignacion: number;
    id_evento_indice: number;
    ventana_inicial_inicio?: string;
    ventana_inicial_fin?: string;
    ventana_final_inicio?: string;
    ventana_final_fin?: string;
  }) {
    const query = async (sql: string, params: Record<string, any>) => {
      const bound = bindParameters(sql, params);
      return (await tx.client.query(bound.text, bound.values)).rows;
    };
    const asigRows = await query(
        `
        SELECT
          a.id_asignacion,
          a.id_estudiante,
          a.id_programa,
          a.estado_asignacion,
          dbo.estado_asignacion_en_fecha(a.id_asignacion, (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date) AS estado_hoy,
          p.codigo_programa,
          to_char(p.fecha_inicio, 'YYYY-MM-DD') AS programa_fecha_inicio,
          to_char(p.fecha_cierre, 'YYYY-MM-DD') AS programa_fecha_cierre,
          to_char(p.ventana_inicial_inicio, 'YYYY-MM-DD') AS ventana_inicial_inicio,
          to_char(p.ventana_inicial_fin, 'YYYY-MM-DD') AS ventana_inicial_fin,
          to_char(p.ventana_final_inicio, 'YYYY-MM-DD') AS ventana_final_inicio,
          to_char(p.ventana_final_fin, 'YYYY-MM-DD') AS ventana_final_fin
        FROM dbo.asignaciones a
        JOIN dbo.programas p ON p.id_programa = a.id_programa
        WHERE a.id_asignacion = @idAsig FOR UPDATE OF a
        `,
        { idAsig: dto.id_asignacion },
      );
    const evRows = await query(
        `
        SELECT id_evento_indice, id_estudiante, codigo_evento_local, vigente
        FROM dbo.eventos_indice
        WHERE id_evento_indice = @idEv
        `,
        { idEv: dto.id_evento_indice },
      );

    if (!asigRows.length) throw new NotFoundException('La inscripción seleccionada no existe.');
    if (!evRows.length) throw new NotFoundException('El evento índice seleccionado no existe.');

    const asig = asigRows[0];
    const ev = evRows[0];

    if (Number(asig.id_estudiante) !== Number(ev.id_estudiante)) {
      throw new BadRequestException('El evento índice no pertenece al estudiante de la inscripción seleccionada.');
    }
    if (Number(ev.vigente) !== 1) {
      throw new BadRequestException('El evento índice no se encuentra vigente.');
    }
    if ((asig.estado_hoy || asig.estado_asignacion) === 'RETIRADO') {
      throw new BadRequestException('No se pueden asignar oportunidades PCL-5 a una inscripción retirada.');
    }

    const viIni = (dto.ventana_inicial_inicio || asig.ventana_inicial_inicio || '').slice(0, 10);
    const viFin = (dto.ventana_inicial_fin || asig.ventana_inicial_fin || '').slice(0, 10);
    const vfIni = (dto.ventana_final_inicio || asig.ventana_final_inicio || '').slice(0, 10);
    const vfFin = (dto.ventana_final_fin || asig.ventana_final_fin || '').slice(0, 10);

    if (!viIni || !viFin || !vfIni || !vfFin) {
      throw new BadRequestException('El programa no tiene ventanas definidas; indique las fechas inicial y final para PCL-5.');
    }
    if (viIni > viFin || vfIni > vfFin) {
      throw new BadRequestException('La fecha de inicio de cada ventana debe ser menor o igual a su fecha de fin.');
    }
    if (viFin >= vfIni) {
      throw new BadRequestException(
        `La ventana INICIAL (${viIni}..${viFin}) debe finalizar antes de que inicie la ventana FINAL (${vfIni}..${vfFin}).`,
      );
    }


      const instr = (
        await tx.client.query(
          `SELECT i.id_instrumento, v.id_version_instrumento
           FROM dbo.cat_instrumentos i
           JOIN LATERAL (
             SELECT id_version_instrumento
             FROM dbo.instrumento_versiones
             WHERE id_instrumento = i.id_instrumento AND estado_contenido = 'PUBLICADO'
             ORDER BY id_version_instrumento DESC LIMIT 1
           ) v ON true
           WHERE i.codigo_instrumento = 'PCL-5' AND i.activo = 1
           ORDER BY i.id_instrumento LIMIT 1`,
        )
      ).rows[0];

      if (!instr) {
        throw new BadRequestException('No existe una versión PUBLICADA del instrumento PCL-5.');
      }

      const inserted = (
        await tx.client.query(
          `
          INSERT INTO dbo.oportunidades_evaluacion (
            id_asignacion, id_estudiante, id_programa, id_instrumento, codigo_instrumento,
            id_evento_indice, momento, fecha_ventana_inicio, fecha_ventana_fin, fecha_prevista,
            aplicable, id_version_instrumento
          )
          SELECT
            $1, $2, $3, $4, 'PCL-5',
            $5, d.momento, d.inicio, d.fin, d.prevista,
            1, $6
          FROM (VALUES
            ('INICIAL', CAST($7 AS DATE), CAST($8 AS DATE), CAST($8 AS DATE)),
            ('FINAL',   CAST($9 AS DATE), CAST($10 AS DATE), CAST($9 AS DATE))
          ) AS d(momento, inicio, fin, prevista)
          WHERE NOT EXISTS (
            SELECT 1 FROM dbo.oportunidades_evaluacion o
            WHERE o.id_asignacion = $1
              AND o.id_instrumento = $4
              AND o.momento = d.momento
              AND o.id_evento_indice = $5
          )
          ON CONFLICT DO NOTHING
          RETURNING id_oportunidad, codigo_instrumento, momento,
                    to_char(fecha_ventana_inicio, 'YYYY-MM-DD') AS fecha_ventana_inicio,
                    to_char(fecha_ventana_fin, 'YYYY-MM-DD') AS fecha_ventana_fin
          `,
          [
            Number(asig.id_asignacion),
            Number(asig.id_estudiante),
            Number(asig.id_programa),
            Number(instr.id_instrumento),
            Number(ev.id_evento_indice),
            Number(instr.id_version_instrumento),
            viIni,
            viFin,
            vfIni,
            vfFin,
          ],
        )
      ).rows;

      if (!inserted.length) {
        throw new ConflictException(
          `Ya existen las oportunidades PCL-5 (INICIAL y FINAL) para ${ev.codigo_evento_local} en ${asig.codigo_programa}.`,
        );
      }

      return {
        ok: true,
        mensaje: `Se asignaron ${inserted.length} oportunidad(es) PCL-5 para ${ev.codigo_evento_local} en ${asig.codigo_programa}.`,
        oportunidades_generadas: inserted.length,
        oportunidades: inserted,
      };
  }

  async getSesiones(idPrograma?: number) {
    return this.db.query(
      `
      SELECT s.id_sesion,
        s.id_programa,
        p.codigo_programa,
        s.numero_sesion,
        cp.codigo_practica,
        cp.nombre_practica,
        s.modalidad,
        s.duracion_programada_min,
        to_char(s.fecha_sesion, 'YYYY-MM-DD') AS fecha_sesion,
        s.estado_sesion,
        p.estado_programa,
        s.fecha_cambio_estado::text AS revision_estado,
        to_char(s.fecha_hora_inicio AT TIME ZONE 'America/Lima','HH24:MI') AS hora_inicio,
        s.fecha_hora_inicio + make_interval(mins=>s.duracion_programada_min) AS fin_previsto,
        clock_timestamp() >= s.fecha_hora_inicio + make_interval(mins=>s.duracion_programada_min) AS puede_confirmar,
        (SELECT COUNT(*) FROM dbo.asistencias a WHERE a.id_sesion=s.id_sesion) AS registros_asistencia,
        (SELECT COUNT(*) FROM dbo.asistencias a WHERE a.id_sesion = s.id_sesion AND a.estado_asistencia = 'ASISTIO') AS total_asistieron,
        (SELECT COUNT(*) FROM dbo.asistencias a WHERE a.id_sesion = s.id_sesion AND a.estado_asistencia = 'INASISTENCIA') AS total_faltaron
      FROM dbo.sesiones s
      JOIN dbo.programas p ON p.id_programa = s.id_programa
      JOIN dbo.cat_practicas cp ON cp.id_practica = s.id_practica_tecnica
      WHERE (@idPrograma IS NULL OR s.id_programa = @idPrograma)
      ORDER BY s.id_programa, s.numero_sesion LIMIT 200`,
      { idPrograma: idPrograma ?? null },
    );
  }

  async getParticipantesSesion(idSesion: number) {
    const sesRows = await this.db.query<any>(
      `
      SELECT
        s.id_sesion,
        s.id_programa,
        p.codigo_programa,
        p.nombre_programa,
        s.numero_sesion,
        cp.codigo_practica,
        cp.nombre_practica,
        s.modalidad,
        s.duracion_programada_min,
        to_char(s.fecha_sesion, 'YYYY-MM-DD') AS fecha_sesion,
        s.estado_sesion,
        p.estado_programa,
        to_char(p.fecha_inicio, 'YYYY-MM-DD') AS programa_fecha_inicio,
        to_char(p.fecha_cierre, 'YYYY-MM-DD') AS programa_fecha_cierre
      FROM dbo.sesiones s
      JOIN dbo.programas p ON p.id_programa = s.id_programa
      JOIN dbo.cat_practicas cp ON cp.id_practica = s.id_practica_tecnica
      WHERE s.id_sesion = @idSesion
      `,
      { idSesion },
    );

    if (!sesRows.length) {
      throw new NotFoundException(`No existe la sesión con id ${idSesion}.`);
    }

    const ses = sesRows[0];
    const rows = await this.db.query<any>(
      `
      SELECT
        asig.id_asignacion,
        e.id_estudiante,
        e.codigo_estudiante,
        e.nombres,
        e.apellidos,
        e.facultad,
        e.carrera,
        asig.estado_asignacion,
        dbo.estado_asignacion_en_fecha(asig.id_asignacion, CAST(@fechaSesion AS DATE)) AS estado_en_sesion,
        dbo.estado_asignacion_en_fecha(asig.id_asignacion, (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date) AS estado_hoy,
        to_char(asig.fecha_inscripcion, 'YYYY-MM-DD') AS fecha_inscripcion,
        COALESCE(ret.fecha_retiro_hist, to_char(asig.fecha_retiro, 'YYYY-MM-DD')) AS fecha_retiro,
        reinc.fecha_reincorporacion AS reincorporacion_programada,
        COALESCE(asis.estado_asistencia, 'PENDIENTE') AS estado,
        asis.minutos_asistidos
      FROM dbo.asignaciones asig
      JOIN dbo.estudiantes e ON e.id_estudiante = asig.id_estudiante
      LEFT JOIN dbo.asistencias asis
        ON asis.id_asignacion = asig.id_asignacion
       AND asis.id_sesion = @idSesion
      LEFT JOIN LATERAL (
        SELECT to_char(h.fecha_efectiva, 'YYYY-MM-DD') AS fecha_retiro_hist
        FROM dbo.historial_estados_asignacion h
        WHERE h.id_asignacion = asig.id_asignacion
          AND h.estado_registro = 'VIGENTE'
          AND h.estado_nuevo = 'RETIRADO'
          AND h.fecha_efectiva <= (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date
        ORDER BY h.fecha_efectiva DESC, h.id_historial_asignacion DESC
        LIMIT 1
      ) ret ON true
      LEFT JOIN LATERAL (
        SELECT to_char(h.fecha_efectiva, 'YYYY-MM-DD') AS fecha_reincorporacion
        FROM dbo.historial_estados_asignacion h
        WHERE h.id_asignacion = asig.id_asignacion
          AND h.estado_registro = 'VIGENTE'
          AND h.estado_nuevo = 'ACTIVO'
          AND h.fecha_efectiva > (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date
        ORDER BY h.fecha_efectiva ASC, h.id_historial_asignacion ASC
        LIMIT 1
      ) reinc ON true
      WHERE asig.id_programa = @idPrograma
        AND (asig.fecha_inscripcion <= CAST(@fechaSesion AS DATE) OR asis.id_asistencia IS NOT NULL)
      ORDER BY e.apellidos ASC, e.nombres ASC, e.codigo_estudiante ASC
      `,
      { idSesion, idPrograma: Number(ses.id_programa), fechaSesion: ses.fecha_sesion },
    );

    return {
      sesion: {
        ...ses,
        id_sesion: Number(ses.id_sesion),
        id_programa: Number(ses.id_programa),
        numero_sesion: Number(ses.numero_sesion),
        duracion_programada_min: Number(ses.duracion_programada_min),
      },
      participantes: rows.map((r) => ({
        id_asignacion: Number(r.id_asignacion),
        id_estudiante: Number(r.id_estudiante),
        codigo_estudiante: r.codigo_estudiante,
        nombres: r.nombres,
        apellidos: r.apellidos,
        facultad: r.facultad,
        carrera: r.carrera,
        estado_asignacion: r.estado_hoy || r.estado_asignacion,
        estado_en_sesion: r.estado_en_sesion || r.estado_asignacion,
        fecha_inscripcion: r.fecha_inscripcion || null,
        fecha_retiro: r.fecha_retiro || null,
        reincorporacion_programada: r.reincorporacion_programada || null,
        estado: r.estado as 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA' | 'PENDIENTE',
        minutos_asistidos: r.minutos_asistidos != null ? Number(r.minutos_asistidos) : null,
      })),
    };
  }

  async getOportunidadesAbiertas(params?: {
    idPrograma?: number;
    buscar?: string;
    instrumento?: 'PSS-10' | 'PCL-5';
    estado?: 'PENDIENTE' | 'COMPLETADA';
    page?: number;
    pageSize?: number;
  }) {
    const idPrograma = params?.idPrograma ?? null;
    const buscar = params?.buscar?.trim() || null;
    const instrumento = params?.instrumento ?? null;
    const estado = params?.estado ?? null;
    const page = Math.max(1, Number(params?.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(params?.pageSize || 25)));
    const offset = (page - 1) * pageSize;

    const where = `
      WHERE op.aplicable = 1
        AND (@idPrograma IS NULL OR op.id_programa = @idPrograma)
        AND (@instrumento IS NULL OR op.codigo_instrumento = @instrumento)
        AND (
          @estado IS NULL
          OR (@estado = 'PENDIENTE' AND r.id_resultado IS NULL)
          OR (@estado = 'COMPLETADA' AND r.id_resultado IS NOT NULL)
        )
        AND (
          @buscar IS NULL
          OR e.codigo_estudiante ILIKE '%' || @buscar || '%'
          OR e.nombres ILIKE '%' || @buscar || '%'
          OR e.apellidos ILIKE '%' || @buscar || '%'
          OR p.codigo_programa ILIKE '%' || @buscar || '%'
          OR op.codigo_instrumento ILIKE '%' || @buscar || '%'
          OR COALESCE(ev.codigo_evento_local, '') ILIKE '%' || @buscar || '%'
          OR CAST(op.id_oportunidad AS TEXT) = @buscar
        )
    `;
    const queryParams = { idPrograma, buscar, instrumento, estado, pageSize, offset };

    const [countRows, rows] = await Promise.all([
      this.db.query<{ total: number }>(
        `
        SELECT COUNT(*)::int AS total
        FROM dbo.oportunidades_evaluacion op
        JOIN dbo.estudiantes e ON e.id_estudiante = op.id_estudiante
        JOIN dbo.programas p ON p.id_programa = op.id_programa
        LEFT JOIN dbo.eventos_indice ev ON ev.id_evento_indice = op.id_evento_indice
        LEFT JOIN dbo.resultados_evaluacion r
          ON r.id_oportunidad = op.id_oportunidad
         AND r.es_vigente = 1 AND r.estado_validez = 'VALIDO'
        ${where}
        `,
        queryParams,
      ),
      this.db.query(
        `
        SELECT op.id_oportunidad,
          op.id_asignacion,
          e.codigo_estudiante,
          e.nombres,
          e.apellidos,
          p.codigo_programa,
          op.codigo_instrumento,
          op.momento,
          ev.codigo_evento_local,
          to_char(op.fecha_ventana_inicio, 'YYYY-MM-DD') AS fecha_ventana_inicio,
          to_char(op.fecha_ventana_fin, 'YYYY-MM-DD') AS fecha_ventana_fin,
          r.id_resultado,
          r.numero_version,
          r.puntaje_total,
          to_char(r.fecha_realizacion, 'YYYY-MM-DD') AS fecha_realizacion,
          r.en_ventana
        FROM dbo.oportunidades_evaluacion op
        JOIN dbo.estudiantes e ON e.id_estudiante = op.id_estudiante
        JOIN dbo.programas p ON p.id_programa = op.id_programa
        LEFT JOIN dbo.eventos_indice ev ON ev.id_evento_indice = op.id_evento_indice
        LEFT JOIN dbo.resultados_evaluacion r
          ON r.id_oportunidad = op.id_oportunidad
         AND r.es_vigente = 1 AND r.estado_validez = 'VALIDO'
        ${where}
        ORDER BY CASE WHEN r.id_resultado IS NULL THEN 0 ELSE 1 END, op.fecha_ventana_fin ASC, op.id_oportunidad ASC
        LIMIT @pageSize OFFSET @offset
        `,
        queryParams,
      ),
    ]);

    const totalRegistros = Number(countRows[0]?.total || 0);
    return {
      rows,
      paginacion: {
        page,
        pageSize,
        totalRegistros,
        totalPaginas: Math.max(1, Math.ceil(totalRegistros / pageSize)),
      },
    };
  }

  async registrarAsistencia(dto: RegistrarAsistenciaDto) {
    const estado = dto.estado_asistencia ?? dto.estado;
    if (!estado) {
      throw new BadRequestException('Debe indicar el estado de asistencia (ASISTIO, INASISTENCIA o RETIRO_BAJA).');
    }

    const [sesRows, asigRows] = await Promise.all([
      this.db.query<any>(
        `
        SELECT
          id_sesion,
          id_programa,
          estado_sesion,
          duracion_programada_min,
          to_char(fecha_sesion, 'YYYY-MM-DD') AS fecha_sesion
        FROM dbo.sesiones
        WHERE id_sesion = @id
        `,
        { id: dto.id_sesion },
      ),
      this.db.query<any>(
        `
        SELECT
          id_asignacion,
          id_programa,
          estado_asignacion,
          to_char(fecha_inscripcion, 'YYYY-MM-DD') AS fecha_inscripcion,
          to_char(fecha_retiro, 'YYYY-MM-DD') AS fecha_retiro,
          dbo.estado_asignacion_en_fecha(id_asignacion, CAST(@fechaSes AS DATE)) AS estado_en_sesion
        FROM dbo.asignaciones
        WHERE id_asignacion = @idAsig
        `,
        { idAsig: dto.id_asignacion, fechaSes: '1900-01-01' },
      ),
    ]);

    if (!sesRows.length) throw new BadRequestException('La sesión no existe.');
    if (!asigRows.length) throw new BadRequestException('La inscripción del estudiante no existe.');

    const ses = sesRows[0];
    const asig = asigRows[0];

    if (Number(ses.id_programa) !== Number(asig.id_programa)) {
      throw new BadRequestException('La inscripción seleccionada no pertenece al programa de esta sesión.');
    }

    if (ses.estado_sesion !== 'REALIZADA' && estado !== 'RETIRO_BAJA') {
      throw new BadRequestException(
        `No se puede registrar ${estado} sobre una sesión en estado ${ses.estado_sesion}.`,
      );
    }

    if (asig.fecha_inscripcion && ses.fecha_sesion < asig.fecha_inscripcion) {
      throw new BadRequestException(
        `La sesión (${ses.fecha_sesion}) es anterior a la fecha de inscripción del estudiante (${asig.fecha_inscripcion}).`,
      );
    }

    const minutosInput = dto.minutos_asistidos ?? dto.minutos;
    const mins = estado === 'ASISTIO' ? minutosInput ?? Number(ses.duracion_programada_min) : 0;

    const tx = await this.db.beginTransaction();
    try {
      // Mismo orden que el cierre: programa, sesión y después inscripción.
      await tx.client.query('SELECT id_programa FROM dbo.programas WHERE id_programa=$1 FOR UPDATE', [ses.id_programa]);
      const actual = (await tx.client.query('SELECT estado_sesion FROM dbo.sesiones WHERE id_sesion=$1 FOR UPDATE', [dto.id_sesion])).rows[0];
      if (!actual || (actual.estado_sesion !== 'REALIZADA' && estado !== 'RETIRO_BAJA')) throw new ConflictException('El estado de la sesión cambió; actualice el pase de lista.');
      const req = tx.request();
      req.input('idProg', Number(ses.id_programa));
      req.input('idAsig', dto.id_asignacion);
      req.input('idSes', dto.id_sesion);
      req.input('estado', estado);
      req.input('mins', mins);
      req.input('fechaSes', ses.fecha_sesion);

      const res = await req.query(`
WITH anterior AS MATERIALIZED (
 SELECT a.*,
        dbo.estado_asignacion_en_fecha(a.id_asignacion, CAST(@fechaSes AS DATE)) AS estado_en_sesion
 FROM dbo.asignaciones a WHERE a.id_asignacion=@idAsig FOR UPDATE
), asistencia AS (
 INSERT INTO dbo.asistencias(id_programa,id_asignacion,id_sesion,estado_asistencia,minutos_asistidos)
 SELECT @idProg,@idAsig,@idSes,@estado,@mins FROM anterior
 WHERE (anterior.fecha_inscripcion IS NULL OR CAST(@fechaSes AS DATE)>=anterior.fecha_inscripcion)
   AND (@estado='RETIRO_BAJA' OR COALESCE(anterior.estado_en_sesion, anterior.estado_asignacion)<>'RETIRADO')
 ON CONFLICT(id_asignacion,id_sesion) DO UPDATE SET estado_asistencia=EXCLUDED.estado_asistencia,minutos_asistidos=EXCLUDED.minutos_asistidos,actualizado_en=CURRENT_TIMESTAMP
 RETURNING id_asistencia
), historial AS (
 INSERT INTO dbo.historial_estados_asignacion(id_asignacion,estado_anterior,estado_nuevo,fecha_efectiva,motivo_codigo)
 SELECT p.id_asignacion,COALESCE(p.estado_en_sesion,p.estado_asignacion),'RETIRADO',CAST(@fechaSes AS DATE),'RETIRO_EN_SESION'
 FROM anterior p
 WHERE @estado='RETIRO_BAJA'
   AND COALESCE(p.estado_en_sesion,p.estado_asignacion)<>'RETIRADO'
   AND EXISTS(SELECT 1 FROM asistencia)
), actualizada AS (
 UPDATE dbo.asignaciones a SET
 estado_asignacion=CASE WHEN @estado='RETIRO_BAJA' AND CAST(@fechaSes AS DATE)<=(CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date THEN 'RETIRADO' ELSE p.estado_asignacion END,
 fecha_retiro=CASE WHEN @estado='RETIRO_BAJA' AND CAST(@fechaSes AS DATE)<=(CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date THEN COALESCE(p.fecha_retiro,CAST(@fechaSes AS DATE)) ELSE p.fecha_retiro END,
 motivo_retiro_codigo=CASE WHEN @estado='RETIRO_BAJA' THEN COALESCE(p.motivo_retiro_codigo,'RETIRO_EN_SESION') ELSE p.motivo_retiro_codigo END,
 actualizado_en=CURRENT_TIMESTAMP FROM anterior p
 WHERE @estado='RETIRO_BAJA' AND a.id_asignacion=p.id_asignacion AND EXISTS(SELECT 1 FROM asistencia) RETURNING a.*
)
SELECT
 COALESCE(u.estado_asignacion,a.estado_asignacion) AS estado_asignacion,
 to_char(COALESCE(u.fecha_retiro,a.fecha_retiro),'YYYY-MM-DD') AS fecha_retiro,
 to_char(a.fecha_inscripcion,'YYYY-MM-DD') AS fecha_inscripcion,
 a.estado_en_sesion,
 EXISTS(SELECT 1 FROM asistencia) AS registrada
FROM anterior a LEFT JOIN actualizada u USING(id_asignacion)
`);

      const updatedAsig = res.recordset?.[0];
      if (!updatedAsig?.registrada) {
        if (updatedAsig?.fecha_inscripcion && ses.fecha_sesion < updatedAsig.fecha_inscripcion) {
          throw new BadRequestException(
            `La sesión (${ses.fecha_sesion}) es anterior a la fecha de inscripción del estudiante (${updatedAsig.fecha_inscripcion}).`,
          );
        }
        throw new ConflictException(
          `El estudiante estuvo retirado en la fecha de esta sesión (${ses.fecha_sesion}).`,
        );
      }

      await tx.commit();

      return {
        ok: true,
        mensaje:
          estado === 'RETIRO_BAJA'
            ? 'Retiro registrado en el historial correctamente.'
            : asig.estado_asignacion === 'RETIRADO' || updatedAsig?.estado_en_sesion !== asig.estado_asignacion
              ? 'Asistencia histórica registrada conservando el historial de retiros y reincorporaciones.'
              : 'Asistencia registrada correctamente.',
        estado,
        minutos_asistidos: mins,
        estado_asignacion: updatedAsig?.estado_asignacion ?? asig.estado_asignacion,
        fecha_retiro: updatedAsig?.fecha_retiro ?? null,
      };
    } catch (err: any) {
      await tx.rollback();
      if (err instanceof ConflictException || err instanceof BadRequestException) throw err;
      throw new BadRequestException(err?.message || 'Error al registrar asistencia en PostgreSQL.');
    }
  }

  async reincorporarAsignacion(
    idAsignacion: number,
    dto: { fecha_reincorporacion?: string; motivo?: string },
    actorId?: number,
  ) {
    const motivo = dto.motivo?.trim() || '';
    if (motivo.length < 6) {
      throw new BadRequestException('Indique un motivo de reincorporación de al menos 6 caracteres.');
    }

    const tx = await this.db.beginTransaction();
    try {
      const identity = (await tx.client.query('SELECT id_estudiante FROM dbo.asignaciones WHERE id_asignacion=$1', [idAsignacion])).rows[0];
      if (!identity) throw new NotFoundException('La inscripción no existe.');
      await bloquearParticipacion(tx, Number(identity.id_estudiante));
      const row = (
        await tx.client.query(
          `SELECT a.id_asignacion, a.id_estudiante, a.id_programa,
                  a.estado_asignacion,
                  p.estado_programa,
                  to_char(p.fecha_inicio,'YYYY-MM-DD') AS programa_fecha_inicio,
                  to_char(p.fecha_cierre,'YYYY-MM-DD') AS programa_fecha_cierre,
                  to_char(a.fecha_inscripcion,'YYYY-MM-DD') AS fecha_inscripcion,
                  to_char(a.fecha_retiro,'YYYY-MM-DD') AS fecha_retiro,
                  to_char(CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima','YYYY-MM-DD') AS hoy_lima,
                  dbo.estado_asignacion_en_fecha(a.id_asignacion, (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date) AS estado_hoy,
                  (
                    SELECT to_char(h.fecha_efectiva,'YYYY-MM-DD')
                    FROM dbo.historial_estados_asignacion h
                    WHERE h.id_asignacion = a.id_asignacion
                      AND h.estado_registro = 'VIGENTE'
                      AND h.estado_nuevo = 'RETIRADO'
                    ORDER BY h.fecha_efectiva DESC, h.id_historial_asignacion DESC
                    LIMIT 1
                  ) AS fecha_ultimo_retiro
           FROM dbo.asignaciones a
           JOIN dbo.programas p ON p.id_programa = a.id_programa
           WHERE a.id_asignacion=$1 FOR UPDATE OF a`,
          [idAsignacion],
        )
      ).rows[0];
      if (!row) throw new NotFoundException('La inscripción no existe.');
      if (['FINALIZADO', 'CANCELADO'].includes(row.estado_programa)) {
        throw new BadRequestException(
          `No se permite reincorporación ordinaria en un programa ${row.estado_programa.toLowerCase()}.`,
        );
      }

      const estadoHoy = row.estado_hoy || row.estado_asignacion;
      if (estadoHoy !== 'RETIRADO') {
        throw new BadRequestException('Solo se puede reincorporar una inscripción que se encuentra RETIRADA.');
      }

      const hoyLima =
        row.hoy_lima || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
      const fecha = dto.fecha_reincorporacion
        ? String(dto.fecha_reincorporacion).slice(0, 10)
        : hoyLima;
      const ultimoRetiro = row.fecha_ultimo_retiro || row.fecha_retiro;

      if (ultimoRetiro && fecha < ultimoRetiro) {
        throw new BadRequestException(
          `La fecha de reincorporación (${fecha}) no puede ser anterior al retiro (${ultimoRetiro}).`,
        );
      }
      if (row.fecha_inscripcion && fecha < row.fecha_inscripcion) {
        throw new BadRequestException(
          `La fecha de reincorporación (${fecha}) no puede ser anterior a la inscripción (${row.fecha_inscripcion}).`,
        );
      }
      if (row.programa_fecha_inicio && fecha < row.programa_fecha_inicio) {
        throw new BadRequestException(
          `La fecha de reincorporación (${fecha}) es anterior al inicio del programa (${row.programa_fecha_inicio}).`,
        );
      }
      if (row.programa_fecha_cierre && fecha > row.programa_fecha_cierre) {
        throw new BadRequestException(
          `La fecha de reincorporación (${fecha}) excede el cierre del programa (${row.programa_fecha_cierre}).`,
        );
      }

      await comprobarProgramaDisponible(tx, Number(row.id_estudiante), Number(row.id_programa), fecha);

      // Si existía una reincorporación programada futura, se anula dejando trazabilidad.
      await tx.client.query(
        `UPDATE dbo.historial_estados_asignacion
         SET estado_registro='ANULADO',
             anulado_en=CURRENT_TIMESTAMP,
             anulado_por=$2,
             motivo_anulacion=$3
         WHERE id_asignacion=$1
           AND estado_registro='VIGENTE'
           AND estado_nuevo='ACTIVO'
           AND fecha_efectiva > CAST($4 AS DATE)`,
        [idAsignacion, actorId ?? null, `Reprogramada: ${motivo}`, hoyLima],
      );

      await tx.client.query(
        `INSERT INTO dbo.historial_estados_asignacion(id_asignacion,estado_anterior,estado_nuevo,fecha_efectiva,motivo_codigo,id_usuario,motivo_detalle)
         VALUES($1,'RETIRADO','ACTIVO',CAST($2 AS DATE),'REINCORPORACION',$3,$4)`,
        [idAsignacion, fecha, actorId ?? null, motivo],
      );

      const programada = fecha > hoyLima;
      const updated = (
        await tx.client.query(
          `UPDATE dbo.asignaciones
           SET estado_asignacion=CASE WHEN $2 THEN 'RETIRADO' ELSE 'ACTIVO' END,
               fecha_retiro=CASE WHEN $2 THEN COALESCE(fecha_retiro, CAST($3 AS DATE)) ELSE NULL END,
               motivo_retiro_codigo=CASE WHEN $2 THEN motivo_retiro_codigo ELSE NULL END,
               actualizado_en=CURRENT_TIMESTAMP
           WHERE id_asignacion=$1
           RETURNING id_asignacion, estado_asignacion, to_char(fecha_retiro,'YYYY-MM-DD') AS fecha_retiro`,
          [idAsignacion, programada, ultimoRetiro || null],
        )
      ).rows[0];

      await tx.commit();
      return {
        ok: true,
        programada,
        fecha_reincorporacion: fecha,
        mensaje: programada
          ? `Reincorporación programada para el ${fecha}. Hasta un día antes continuará retirada.`
          : 'Estudiante reincorporado inmediatamente a estado ACTIVO.',
        asignacion: updated,
      };
    } catch (err: any) {
      await tx.rollback();
      if (err instanceof NotFoundException || err instanceof BadRequestException || err instanceof ConflictException) throw err;
      throw new BadRequestException(err?.message || 'No se pudo reincorporar la inscripción.');
    }
  }

  async cancelarReincorporacionProgramada(
    idAsignacion: number,
    dto: { motivo?: string },
    actorId?: number,
  ) {
    const motivo = dto.motivo?.trim() || '';
    if (motivo.length < 6) {
      throw new BadRequestException('Indique un motivo de cancelación de al menos 6 caracteres.');
    }

    const tx = await this.db.beginTransaction();
    try {
      const updated = (
        await tx.client.query(
          `UPDATE dbo.historial_estados_asignacion
           SET estado_registro='ANULADO',
               anulado_en=CURRENT_TIMESTAMP,
               anulado_por=$2,
               motivo_anulacion=$3
           WHERE id_asignacion=$1
             AND estado_registro='VIGENTE'
             AND estado_nuevo='ACTIVO'
             AND fecha_efectiva > (CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date
           RETURNING id_historial_asignacion, to_char(fecha_efectiva,'YYYY-MM-DD') AS fecha_efectiva`,
          [idAsignacion, actorId ?? null, motivo],
        )
      ).rows;

      if (!updated.length) {
        throw new BadRequestException('No existe una reincorporación programada futura para cancelar.');
      }

      await tx.commit();
      return {
        ok: true,
        mensaje: `Reincorporación programada (${updated[0].fecha_efectiva}) cancelada con trazabilidad.`,
      };
    } catch (err: any) {
      await tx.rollback();
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(err?.message || 'No se pudo cancelar la reincorporación programada.');
    }
  }

  async cambiarEstadoSesion(id: number, dto: EstadoSesionDto, actor: number) {
    const tx = await this.db.beginTransaction();
    try {
      const ref = (await tx.client.query('SELECT id_programa FROM dbo.sesiones WHERE id_sesion=$1', [id])).rows[0];
      if (!ref) throw new NotFoundException('Sesión no encontrada.');
      await tx.client.query('SELECT id_programa FROM dbo.programas WHERE id_programa=$1 FOR UPDATE', [ref.id_programa]);
      const current = (await tx.client.query('SELECT *,fecha_cambio_estado::text revision FROM dbo.sesiones WHERE id_sesion=$1 FOR UPDATE', [id])).rows[0];
      const user = (await tx.client.query("SELECT rol FROM dbo.usuarios_sistema WHERE id_usuario=$1 AND activo=1 AND rol IN ('ADMIN','COORDINACION')", [actor])).rows[0];
      if (!user) throw new ForbiddenException('No tiene permiso para gestionar sesiones.');
      const program = (await tx.client.query('SELECT estado_programa FROM dbo.programas WHERE id_programa=$1', [ref.id_programa])).rows[0];
      if (['FINALIZADO','CANCELADO'].includes(program.estado_programa) && user.rol !== 'ADMIN') throw new ForbiddenException('Solo ADMIN puede regularizar sesiones de programas cerrados.');
      if (current.estado_sesion === dto.estado) {
        await tx.commit();
        return { ok: true, sin_cambio: true, mensaje: 'La sesión ya tiene ese estado; no se creó otro historial.' };
      }
      if (current.estado_sesion !== dto.estado_esperado || current.revision !== dto.revision_esperada) throw new ConflictException('Otro usuario cambió la sesión. Actualice y vuelva a revisar.');
      await tx.client.query("SELECT set_config('mmet.actor_sesion',$1,true),set_config('mmet.motivo_sesion',$2,true)", [String(actor),dto.motivo?.trim() || '']);
      await tx.client.query('UPDATE dbo.sesiones SET estado_sesion=$1 WHERE id_sesion=$2', [dto.estado,id]);
      await tx.commit();
      return { ok: true, sin_cambio: false, mensaje: 'Estado e historial guardados. Los reportes BI se actualizarán al ejecutar el ETL del corte correspondiente.' };
    } catch (e) {
      await tx.rollback();
      if (e.getStatus) throw e;
      if (e.code === '42501') throw new ForbiddenException(e.message);
      throw new BadRequestException(e.message);
    }
  }

  async crearSesion(dto: CrearSesionDto, actor?: number) {
    const [progRows, practRows] = await Promise.all([
      this.db.query(
        `SELECT id_programa, codigo_programa, estado_programa FROM dbo.programas WHERE id_programa = @id`,
        { id: dto.id_programa },
      ),
      this.db.query(
        `SELECT id_practica, codigo_practica, nombre_practica FROM dbo.cat_practicas WHERE id_practica = @id AND activo = 1`,
        { id: dto.id_practica_tecnica },
      ),
    ]);

    if (!progRows.length) {
      throw new NotFoundException(`No existe el programa con id ${dto.id_programa}.`);
    }
    if (!practRows.length) {
      throw new BadRequestException(`No existe la práctica técnica activa con id ${dto.id_practica_tecnica}.`);
    }

    const fecha = String(dto.fecha_sesion).slice(0, 10);
    const hora = dto.hora_inicio || '09:00';
    const fechaHoraInicio = `${fecha}T${hora}:00-05:00`;
    const estado = dto.estado_sesion || 'PROGRAMADA';
    const motivo = estado === 'REALIZADA' ? 'EJECUCION_NORMAL' : 'PROGRAMACION_INICIAL';

    const tx = await this.db.beginTransaction();
    try {
      await tx.client.query("SELECT set_config('mmet.actor_sesion',$1,true),set_config('mmet.motivo_sesion','',true)", [actor ? String(actor) : '']);
      const inserted = await tx.request().input('idPrograma',dto.id_programa).input('numeroSesion',dto.numero_sesion).input('idPractica',dto.id_practica_tecnica).input('modalidad',dto.modalidad).input('duracion',dto.duracion_programada_min).input('fecha',fecha).input('fechaHoraInicio',fechaHoraInicio).input('estado',estado).input('motivo',motivo).query(
        `WITH nueva AS (INSERT INTO dbo.sesiones(id_programa,numero_sesion,id_practica_tecnica,modalidad,duracion_programada_min,fecha_sesion,fecha_hora_inicio,estado_sesion,motivo_estado_codigo) VALUES(@idPrograma,@numeroSesion,@idPractica,@modalidad,@duracion,CAST(@fecha AS DATE),CAST(@fechaHoraInicio AS TIMESTAMPTZ),@estado,@motivo) RETURNING *) SELECT s.*,p.codigo_programa,cp.codigo_practica,cp.nombre_practica FROM nueva s JOIN dbo.programas p USING(id_programa) JOIN dbo.cat_practicas cp ON cp.id_practica=s.id_practica_tecnica`
      );
      await tx.commit();
      return { ok: true, mensaje: 'Sesión guardada correctamente.', sesion: inserted.recordset[0] };

    } catch (err: any) {
      await tx.rollback();
      if (err?.code === '23505') {
        throw new BadRequestException(
          `Ya existe la sesión número ${dto.numero_sesion} en el programa ${progRows[0].codigo_programa}.`,
        );
      }
      throw new BadRequestException(err?.message || 'Error al crear la sesión en PostgreSQL.');
    }
  }
  // INICIO DEL ETL: el controlador delega aquí y este método llama al coordinador EtlService.run().
  // Publica continuidad, cumplimiento y resultados; no ejecuta sus reglas analíticas en este método.
  // Si no llega fecha, usa el corte fijo 2026-11-23 (no la fecha actual).
  async historialEtl(idEjecucion?: number) {
    const ejecuciones=await this.db.queryDm<any>(`SELECT id_ejecucion_etl,fecha_corte,inicio_ejecucion,fin_ejecucion,estado,
      filas_continuidad,filas_cumplimiento,filas_resultados,incidencias_detectadas,mensaje
      FROM dm.etl_log_ejecuciones ORDER BY inicio_ejecucion DESC,id_ejecucion_etl DESC LIMIT 30`);
    const selected=idEjecucion||ejecuciones[0]?.id_ejecucion_etl||null;
    const incidencias=selected?await this.db.queryDm(`SELECT id_incidencia,regla_codigo,severidad,entidad_origen,id_registro_origen,detalle
      FROM dm.etl_incidencias_calidad WHERE id_ejecucion_etl=@id ORDER BY id_incidencia LIMIT 100`,{id:selected}):[];
    return {ejecuciones,incidencias,id_ejecucion_seleccionada:selected};
  }

  async ejecutarEtl(fechaCorte?: string, soloActivos = true) {
    return this.etl.run(fechaCorte || '2026-11-23', { soloActivos });
  }

  async registrarResultado(dto: RegistrarResultadoDto) {
    const ops = await this.db.query(
      `
      SELECT id_oportunidad, codigo_instrumento, aplicable,
             to_char(fecha_ventana_inicio, 'YYYY-MM-DD') AS fecha_ventana_inicio,
             to_char(fecha_ventana_fin, 'YYYY-MM-DD') AS fecha_ventana_fin
      FROM dbo.oportunidades_evaluacion
      WHERE id_oportunidad = @id
      `,
      { id: dto.id_oportunidad },
    );
    if (!ops.length) throw new BadRequestException('Oportunidad de evaluación no encontrada.');
    const op = ops[0];
    if (!op.aplicable) throw new BadRequestException('La oportunidad está marcada como no aplicable.');
    if (op.codigo_instrumento === 'PSS-10' && dto.puntaje_total > 40) {
      throw new BadRequestException('PSS-10 admite puntajes entre 0 y 40.');
    }

    const enVentana =
      dto.fecha_realizacion >= op.fecha_ventana_inicio &&
      dto.fecha_realizacion <= op.fecha_ventana_fin;

    const tx = await this.db.beginTransaction();
    try {
      const reqCheck = tx.request();
      reqCheck.input('idOp', dto.id_oportunidad);
      const prevRes = await reqCheck.query(`
        SELECT id_resultado, numero_version
        FROM dbo.resultados_evaluacion
        WHERE id_oportunidad = @idOp AND es_vigente = 1 AND estado_validez = 'VALIDO'
      `);

      const prev = prevRes.recordset?.[0];

      if (prev) {
        if (!dto.motivo_correccion?.trim()) {
          throw new BadRequestException(
            'Ya existe un resultado vigente para esta oportunidad; debe indicar motivo_correccion para versionarlo.',
          );
        }
        const reqUpd = tx.request();
        reqUpd.input('idPrev', prev.id_resultado);
        await reqUpd.query(`
          UPDATE dbo.resultados_evaluacion
          SET es_vigente = 0, estado_validez = 'REEMPLAZADO', vigente_hasta = CURRENT_TIMESTAMP
          WHERE id_resultado = @idPrev
        `);

        const reqIns = tx.request();
        reqIns.input('idOp', dto.id_oportunidad);
        reqIns.input('instr', op.codigo_instrumento);
        reqIns.input('ver', Number(prev.numero_version) + 1);
        reqIns.input('pts', dto.puntaje_total);
        reqIns.input('freal', dto.fecha_realizacion);
        reqIns.input('enVent', enVentana ? 1 : 0);
        reqIns.input('idPrev', prev.id_resultado);
        reqIns.input('motivo', dto.motivo_correccion.trim());
        await reqIns.query(`
          INSERT INTO dbo.resultados_evaluacion (
            id_oportunidad, codigo_instrumento, numero_version, puntaje_total,
            fecha_realizacion, en_ventana, estado_validez, es_vigente,
            id_resultado_reemplazado, motivo_correccion
          )
          VALUES (@idOp, @instr, @ver, @pts, CAST(@freal AS DATE), @enVent, 'VALIDO', 1, @idPrev, @motivo)
        `);
        await tx.commit();
        return {
          ok: true,
          version: Number(prev.numero_version) + 1,
          en_ventana: enVentana,
          mensaje: `Resultado corregido y versionado a v${Number(prev.numero_version) + 1} conservando historial.`,
        };
      } else {
        const reqIns = tx.request();
        reqIns.input('idOp', dto.id_oportunidad);
        reqIns.input('instr', op.codigo_instrumento);
        reqIns.input('pts', dto.puntaje_total);
        reqIns.input('freal', dto.fecha_realizacion);
        reqIns.input('enVent', enVentana ? 1 : 0);
        await reqIns.query(`
          INSERT INTO dbo.resultados_evaluacion (
            id_oportunidad, codigo_instrumento, numero_version, puntaje_total,
            fecha_realizacion, en_ventana, estado_validez, es_vigente
          )
          VALUES (@idOp, @instr, 1, @pts, CAST(@freal AS DATE), @enVent, 'VALIDO', 1)
        `);
        await tx.commit();
        return {
          ok: true,
          version: 1,
          en_ventana: enVentana,
          mensaje: enVentana
            ? 'Resultado registrado dentro de la ventana reglamentaria.'
            : 'Resultado registrado como completado tardío (válido para KPI-04, excluido de pares KPI-01/02).',
        };
      }
    } catch (err: any) {
      await tx.rollback();
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(err?.message || 'Error al registrar resultado.');
    }
  }
}
