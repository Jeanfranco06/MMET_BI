const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { pool } = require('../scripts/connection.cjs');
const { ETL_SOURCE_COLUMNS } = require('../dist/database/etl-snapshot');

function buildSnapshot({
  edadAnios,
  cicloAcademico,
  facultad,
  estadoPrograma,
  anioEvento,
}) {
  const idEst = 990001;
  const idProg = 990001;
  const idAsig = 990001;
  const idInst = 2;
  const idCat = 9901;
  const idEvt = 990001;
  const idPrac = 1;

  return {
    _captured_at: estadoPrograma === 'ACTIVO' ? '2026-10-15T18:00:00-05:00' : '2026-11-15T18:00:00-05:00',
    instrumento_versiones: [{id_version_instrumento:1,id_instrumento:2,numero_version:'PCL-TEST-V1',idioma:'ES',estado_contenido:'PUBLICADO'}],
    estudiantes: [
      {
        id_estudiante: idEst,
        codigo_estudiante: 'TEST-SCD2-990001',
        edad_anios: edadAnios,
        sexo_codificado: 'F',
        facultad_o_area: facultad,
        carrera: 'Psicología',
        ciclo_academico: cicloAcademico,
      },
    ],
    programas: [
      {
        id_programa: idProg,
        codigo_programa: 'PROG-SCD2-990001',
        nombre_programa: 'Programa Prueba SCD2',
        periodo_academico: '2026-2',
        fecha_inicio: '2026-10-01',
        fecha_cierre: '2026-11-30',
        estado_programa: estadoPrograma,
        codigo_intervencion: 'P-01',
        nombre_intervencion: 'Atención plena a la respiración',
      },
    ],
    cat_practicas: [
      { id_practica: idPrac, codigo_practica: 'P-01', nombre_practica: 'Atención plena a la respiración' },
    ],
    programa_practicas: [{ id_programa: idProg, id_practica: idPrac }],
    cat_instrumentos: [
      {
        id_instrumento: idInst,
        codigo_instrumento: 'PCL-5',
        version_instrumento: '2026-v1',
        nombre_instrumento: 'PCL-5',
        puntaje_minimo: 0,
        puntaje_maximo: 80,
        requiere_evento_indice: 1,
      },
    ],
    cat_categorias_evento_indice: [
      { id_categoria_evento: idCat, codigo_categoria: 'ACC', nombre_categoria: 'Accidente' },
    ],
    eventos_indice: [
      {
        id_evento_indice: idEvt,
        codigo_evento_local: 'EVT-990001',
        id_categoria_evento: idCat,
        anio_ocurrencia_aprox: anioEvento,
      },
    ],
    asignaciones: [
      {
        id_asignacion: idAsig,
        id_estudiante: idEst,
        id_programa: idProg,
        fecha_inscripcion: '2026-10-01',
        fecha_retiro: null,
      },
    ],
    historial_estados_asignacion: [
      {
        id_historial_asignacion: 990001,
        id_asignacion: idAsig,
        estado_anterior: null,
        estado_nuevo: 'ACTIVO',
        fecha_efectiva: '2026-10-01',
        motivo_codigo: 'INSCRIPCION',
        estado_registro: 'VIGENTE',
      },
    ],
    sesiones: [
      { id_sesion: 990001, id_programa: idProg, fecha_sesion: '2026-10-02', estado_sesion: 'REALIZADA', numero_sesion: 1 },
      { id_sesion: 990002, id_programa: idProg, fecha_sesion: '2026-10-05', estado_sesion: 'REALIZADA', numero_sesion: 2 },
      { id_sesion: 990003, id_programa: idProg, fecha_sesion: '2026-10-09', estado_sesion: 'REALIZADA', numero_sesion: 3 },
    ],
    asistencias: [
      { id_asignacion: idAsig, id_sesion: 990001, estado_asistencia: 'ASISTIO', minutos_asistidos: 45 },
      { id_asignacion: idAsig, id_sesion: 990002, estado_asistencia: 'ASISTIO', minutos_asistidos: 45 },
      { id_asignacion: idAsig, id_sesion: 990003, estado_asistencia: 'ASISTIO', minutos_asistidos: 45 },
    ],
    oportunidades_evaluacion: [
      {
        id_oportunidad: 990001,
        id_asignacion: idAsig,
        id_estudiante: idEst,
        id_programa: idProg,
        id_instrumento: idInst,
        codigo_instrumento: 'PCL-5',
        id_version_instrumento: 1,
        id_evento_indice: idEvt,
        momento: 'INICIAL',
        aplicable: 1,
        fecha_ventana_inicio: '2026-10-01',
        fecha_ventana_fin: '2026-10-20',
        fecha_prevista: '2026-10-05',
      },
    ],
    resultados_evaluacion: [
      {
        id_resultado: 990001,
        id_oportunidad: 990001,
        puntaje_total: 42,
        numero_version: 1,
        fecha_realizacion: '2026-10-10',
        en_ventana: 1,
        es_vigente: 0,
        estado_validez: 'REEMPLAZADO',
        vigente_desde: '2026-10-10T10:00:00-05:00',
        vigente_hasta: '2026-11-10T10:00:00-05:00',
      },
      {
        id_resultado: 990002,
        id_oportunidad: 990001,
        puntaje_total: 35,
        numero_version: 2,
        fecha_realizacion: '2026-10-10',
        en_ventana: 1,
        es_vigente: 1,
        estado_validez: 'VALIDO',
        vigente_desde: '2026-11-10T10:00:00-05:00',
        vigente_hasta: null,
      },
    ],
  };
}

test('A08/A09: snapshot incluye vigencia/historiales y analytics filtra dimensiones por corte o es_actual', () => {
  assert.ok(ETL_SOURCE_COLUMNS.resultados_evaluacion.includes('vigente_desde'));
  assert.ok(ETL_SOURCE_COLUMNS.resultados_evaluacion.includes('vigente_hasta'));
  assert.ok(ETL_SOURCE_COLUMNS.historial_estados_asignacion.includes('anulado_en'));
  assert.ok(ETL_SOURCE_COLUMNS.historial_estados_sesion.includes('fecha_cambio'));
  assert.ok(ETL_SOURCE_COLUMNS.historial_asistencias.includes('tipo_operacion'));
  assert.ok(ETL_SOURCE_COLUMNS.instrumento_versiones.includes('numero_version'));

  const analyticsSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/analytics/analytics.service.ts'),
    'utf8',
  );
  assert.ok(analyticsSrc.includes('@fechaCorte::date BETWEEN p.fecha_vigencia_desde AND COALESCE(p.fecha_vigencia_hasta'));
  assert.ok(analyticsSrc.includes("to_date(@skCorte::text,'YYYYMMDD') BETWEEN fecha_vigencia_desde"));
  assert.ok(ETL_SOURCE_COLUMNS.historial_estados_asignacion.includes('fecha_registro'));
});

async function dropEtlTempTables(client) {
  await client.query(`
    DROP TABLE IF EXISTS
      pg_temp.src_estudiantes,
      pg_temp.src_programas,
      pg_temp.src_cat_practicas,
      pg_temp.src_programa_practicas,
      pg_temp.src_cat_instrumentos,
      pg_temp.src_instrumento_versiones,
      pg_temp.src_cat_categorias_evento_indice,
      pg_temp.src_eventos_indice,
      pg_temp.src_asignaciones,
      pg_temp.src_historial_estados_asignacion,
      pg_temp.src_sesiones,
      pg_temp.src_historial_estados_sesion,
      pg_temp.src_asistencias,
      pg_temp.src_historial_asistencias,
      pg_temp.src_oportunidades_evaluacion,
      pg_temp.src_resultados_evaluacion,
      pg_temp.tmp_src_estudiantes,
      pg_temp.tmp_prog_practicas_agg,
      pg_temp.tmp_dim_prog_practicas_agg,
      pg_temp.tmp_src_eventos_indice,
      pg_temp.tmp_historial_asig_al_corte,
      pg_temp.tmp_sesiones_al_corte,
      pg_temp.tmp_asistencias_al_corte,
      pg_temp.tmp_resultados_al_corte;
  `);
}

test('A08/A09: dm.ejecutar_etl versiona dimensiones SCD2 y reconstruye resultados vigentes al corte', {skip: process.env.RUN_TEMPORAL_INTEGRATION !== '1'}, async () => {
  assert.match(process.env.DM_PG_DATABASE || '', /test/i, 'Usar una base de prueba');
  const dm = pool('DM');
  const client = await dm.connect();
  try {
    await client.query('BEGIN');
    await client.query("UPDATE dm.etl_log_ejecuciones SET estado = 'ERROR' WHERE estado = 'EXITOSO'");

    const snapOct = buildSnapshot({
      edadAnios: 19,
      cicloAcademico: 3,
      facultad: 'Ingeniería',
      estadoPrograma: 'ACTIVO',
      anioEvento: 2023,
    });
    snapOct.cat_practicas.push({
      id_practica: 2,
      codigo_practica: 'P-02',
      nombre_practica: 'Escaneo corporal',
    });
    snapOct.sesiones = [
      { id_sesion: 990001, id_programa: 990001, fecha_sesion: '2026-10-02', estado_sesion: 'CANCELADA', numero_sesion: 1 },
      { id_sesion: 990002, id_programa: 990001, fecha_sesion: '2026-10-05', estado_sesion: 'REALIZADA', numero_sesion: 2 },
      { id_sesion: 990003, id_programa: 990001, fecha_sesion: '2026-10-09', estado_sesion: 'REALIZADA', numero_sesion: 3 },
    ];
    snapOct.historial_estados_sesion = [
      { id_historial_sesion: 990001, id_sesion: 990001, estado_anterior: 'REALIZADA', estado_nuevo: 'CANCELADA', fecha_cambio: '2026-11-10T10:00:00-05:00' },
    ];
    snapOct.asistencias = [
      { id_asignacion: 990001, id_sesion: 990001, estado_asistencia: 'ASISTIO', minutos_asistidos: 45 },
      { id_asignacion: 990001, id_sesion: 990002, estado_asistencia: 'INASISTENCIA', minutos_asistidos: 0 },
      { id_asignacion: 990001, id_sesion: 990003, estado_asistencia: 'ASISTIO', minutos_asistidos: 45 },
    ];
    snapOct.historial_asistencias = [
      {
        id_historial_asistencia: 990001,
        id_asignacion: 990001,
        id_sesion: 990002,
        tipo_operacion: 'UPDATE',
        estado_anterior: 'ASISTIO',
        estado_nuevo: 'INASISTENCIA',
        minutos_anteriores: 45,
        minutos_nuevos: 0,
        fecha_registro_original: '2026-10-05T10:00:00-05:00',
        fecha_cambio: '2026-11-10T10:00:00-05:00',
      },
    ];
    snapOct.oportunidades_evaluacion.push({
      id_oportunidad: 990002,
      id_asignacion: 990001,
      id_estudiante: 990001,
      id_programa: 990001,
      id_instrumento: 2,
      codigo_instrumento: 'PCL-5',
      id_version_instrumento: 1,
      id_evento_indice: 990001,
      momento: 'FINAL',
      aplicable: 1,
      fecha_ventana_inicio: '2026-10-01',
      fecha_ventana_fin: '2026-10-15',
      fecha_prevista: '2026-10-10',
    });
    const r1 = await client.query('SELECT dm.ejecutar_etl($1::date, $2::jsonb) AS id', [
      '2026-10-15',
      JSON.stringify(snapOct),
    ]);
    const log1 = await client.query(
      'SELECT estado, mensaje FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl = $1',
      [r1.rows[0].id],
    );
    assert.equal(log1.rows[0].estado, 'EXITOSO', log1.rows[0].mensaje);
    await dropEtlTempTables(client);

    const snapNov = buildSnapshot({
      edadAnios: 21,
      cicloAcademico: 5,
      facultad: 'Psicología',
      estadoPrograma: 'FINALIZADO',
      anioEvento: 2024,
    });
    snapNov.cat_practicas = snapOct.cat_practicas;
    snapNov.programa_practicas = [{ id_programa: 990001, id_practica: 2 }];
    snapNov.sesiones = snapOct.sesiones;
    snapNov.historial_estados_sesion = snapOct.historial_estados_sesion;
    snapNov.asistencias = snapOct.asistencias;
    snapNov.historial_asistencias = snapOct.historial_asistencias;
    snapNov.oportunidades_evaluacion = snapOct.oportunidades_evaluacion;
    const r2 = await client.query('SELECT dm.ejecutar_etl($1::date, $2::jsonb) AS id', [
      '2026-11-15',
      JSON.stringify(snapNov),
    ]);
    const log2 = await client.query(
      'SELECT estado, mensaje FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl = $1',
      [r2.rows[0].id],
    );
    assert.equal(log2.rows[0].estado, 'EXITOSO', log2.rows[0].mensaje);
    await dropEtlTempTables(client);

    // Recargar corte pasado (octubre) después de existir cambios en noviembre
    const r3 = await client.query('SELECT dm.ejecutar_etl($1::date, $2::jsonb) AS id', [
      '2026-10-15',
      JSON.stringify(snapNov),
    ]);
    const log3 = await client.query(
      'SELECT estado, mensaje FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl = $1',
      [r3.rows[0].id],
    );
    assert.equal(log3.rows[0].estado, 'EXITOSO', log3.rows[0].mensaje);

    const estVersions = await client.query(
      `SELECT edad_anios, grupo_etario, facultad_o_area, ciclo_academico,
              to_char(fecha_vigencia_desde, 'YYYY-MM-DD') AS desde,
              to_char(fecha_vigencia_hasta, 'YYYY-MM-DD') AS hasta,
              es_actual
         FROM dm.DimEstudiante
        WHERE id_estudiante = 990001
        ORDER BY fecha_vigencia_desde`,
    );
    assert.equal(estVersions.rows.length, 2);
    assert.deepEqual(estVersions.rows[0], {
      edad_anios: 19,
      grupo_etario: '18-20',
      facultad_o_area: 'Ingeniería',
      ciclo_academico: 3,
      desde: '2026-10-15',
      hasta: '2026-11-14',
      es_actual: 0,
    });
    assert.deepEqual(estVersions.rows[1], {
      edad_anios: 21,
      grupo_etario: '21-24',
      facultad_o_area: 'Psicología',
      ciclo_academico: 5,
      desde: '2026-11-15',
      hasta: null,
      es_actual: 1,
    });

    const hechosCont = await client.query(
      `SELECT hc.sk_tiempo_corte, de.ciclo_academico, de.grupo_etario, dp.estado_programa,
              hc.Asistencias, hc.SesionesExigibles,
              (SELECT STRING_AGG(t.codigo_practica, ',')
                 FROM dm.PuenteProgramaPractica ppp
                 JOIN dm.DimPractica t ON t.sk_practica = ppp.sk_practica
                WHERE ppp.sk_programa = dp.sk_programa) AS practicas_version
         FROM dm.HechoContinuidad hc
         JOIN dm.DimEstudiante de ON de.sk_estudiante = hc.sk_estudiante
         JOIN dm.DimPrograma dp ON dp.sk_programa = hc.sk_programa
        WHERE hc.id_asignacion = 990001
        ORDER BY hc.sk_tiempo_corte`,
    );
    assert.equal(hechosCont.rows.length, 2);
    assert.deepEqual(hechosCont.rows[0], {
      sk_tiempo_corte: 20261015,
      ciclo_academico: 3,
      grupo_etario: '18-20',
      estado_programa: 'ACTIVO',
      asistencias: 3,
      sesionesexigibles: 3,
      practicas_version: 'P-01',
    });
    assert.deepEqual(hechosCont.rows[1], {
      sk_tiempo_corte: 20261115,
      ciclo_academico: 5,
      grupo_etario: '21-24',
      estado_programa: 'FINALIZADO',
      asistencias: 1,
      sesionesexigibles: 1,
      practicas_version: 'P-02',
    });

    const hechosEval = await client.query(
      `SELECT h.sk_tiempo_corte, h.id_resultado_vigente, h.PuntajeObtenido, evt.anio_ocurrencia_aprox
         FROM dm.HechoCumplimientoEvaluaciones h
         JOIN dm.DimEventoIndice evt ON evt.sk_evento_indice = h.sk_evento_indice
        WHERE h.id_oportunidad = 990001
        ORDER BY h.sk_tiempo_corte`,
    );
    assert.equal(hechosEval.rows.length, 2);
    assert.equal(Number(hechosEval.rows[0].sk_tiempo_corte), 20261015);
    assert.equal(Number(hechosEval.rows[0].id_resultado_vigente), 990001);
    assert.equal(Number(hechosEval.rows[0].puntajeobtenido), 42);
    assert.equal(Number(hechosEval.rows[0].anio_ocurrencia_aprox), 2023);

    assert.equal(Number(hechosEval.rows[1].sk_tiempo_corte), 20261115);
    assert.equal(Number(hechosEval.rows[1].id_resultado_vigente), 990002);
    assert.equal(Number(hechosEval.rows[1].puntajeobtenido), 35);
    assert.equal(Number(hechosEval.rows[1].anio_ocurrencia_aprox), 2024);

    const resumenSes = await client.query(
      `SELECT sk_tiempo_corte, sesiones_realizadas
         FROM dm.ResumenSesionesCorte
        WHERE sk_tiempo_corte IN (20261015, 20261115)
        ORDER BY sk_tiempo_corte`,
    );
    assert.deepEqual(resumenSes.rows, [
      { sk_tiempo_corte: 20261015, sesiones_realizadas: 3 },
      { sk_tiempo_corte: 20261115, sesiones_realizadas: 2 },
    ]);

    const estadoVentana = await client.query(
      `SELECT h.sk_tiempo_corte, de.codigo_estado
         FROM dm.HechoCumplimientoEvaluaciones h
         JOIN dm.DimEstadoEvaluacion de ON de.sk_estado_evaluacion = h.sk_estado_evaluacion
        WHERE h.id_oportunidad = 990002
        ORDER BY h.sk_tiempo_corte`,
    );
    assert.deepEqual(estadoVentana.rows, [
      { sk_tiempo_corte: 20261015, codigo_estado: 'PENDIENTE_EN_VENTANA' },
      { sk_tiempo_corte: 20261115, codigo_estado: 'VENCIDA' },
    ]);
    // Nuevos casos que fallaban en las revisiones: primera alta posterior, V1 posterior y recarga del mismo corte.
    await dropEtlTempTables(client);
    const lateSnapshot = structuredClone(snapNov);
    lateSnapshot.historial_asistencias.push({id_historial_asistencia:990002,id_asignacion:990001,id_sesion:990003,
      tipo_operacion:'INSERT',estado_anterior:null,estado_nuevo:'ASISTIO',minutos_anteriores:null,minutos_nuevos:45,
      fecha_registro_original:'2026-11-10T10:00:00-05:00',fecha_cambio:'2026-11-10T10:00:00-05:00'});
    await client.query('SELECT dm.ejecutar_etl($1::date,$2::jsonb)', ['2026-10-15',JSON.stringify(lateSnapshot)]);
    assert.equal((await client.query('SELECT Asistencias FROM dm.HechoContinuidad WHERE id_asignacion=990001 AND sk_tiempo_corte=20261015')).rows[0].asistencias,2);
    await dropEtlTempTables(client);
    lateSnapshot.resultados_evaluacion[0].vigente_desde='2026-11-01T10:00:00-05:00';
    await client.query('SELECT dm.ejecutar_etl($1::date,$2::jsonb)', ['2026-10-15',JSON.stringify(lateSnapshot)]);
    assert.equal((await client.query('SELECT id_resultado_vigente FROM dm.HechoCumplimientoEvaluaciones WHERE id_oportunidad=990001 AND sk_tiempo_corte=20261015')).rows[0].id_resultado_vigente,null);
    await dropEtlTempTables(client);
    lateSnapshot.estudiantes[0].facultad_o_area='Cambio posterior al cierre';
    await client.query('SELECT dm.ejecutar_etl($1::date,$2::jsonb)', ['2026-11-15',JSON.stringify(lateSnapshot)]);
    assert.equal((await client.query('SELECT facultad_o_area FROM dm.DimEstudiante WHERE id_estudiante=990001 AND es_actual=1')).rows[0].facultad_o_area,'Psicología');
    await dropEtlTempTables(client);
    const multi = structuredClone(snapNov);
    multi.instrumento_versiones.push({id_version_instrumento:99902,id_instrumento:2,numero_version:'PCL-TEST-V2',idioma:'ES',estado_contenido:'PUBLICADO'});
    multi.oportunidades_evaluacion = [1,99902].flatMap((version,index) => ['INICIAL','FINAL'].map((momento,j) => ({
      ...snapNov.oportunidades_evaluacion[0],id_oportunidad:991000+index*2+j,id_version_instrumento:version,momento,
      fecha_ventana_inicio:'2026-10-01',fecha_ventana_fin:'2026-11-15',fecha_prevista:'2026-10-10'})));
    multi.resultados_evaluacion = multi.oportunidades_evaluacion.map((o,index) => ({
      id_resultado:991000+index,id_oportunidad:o.id_oportunidad,puntaje_total:index%2===0?40:30,
      numero_version:1,fecha_realizacion:index%2===0?'2026-10-10':'2026-11-10',en_ventana:1,
      es_vigente:1,estado_validez:'VALIDO',vigente_desde:index%2===0?'2026-10-10T10:00:00-05:00':'2026-11-10T10:00:00-05:00',vigente_hasta:null}));
    const loaded = await client.query('SELECT dm.ejecutar_etl($1::date,$2::jsonb) id',['2026-11-15',JSON.stringify(multi)]);
    assert.equal((await client.query('SELECT estado FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1',[loaded.rows[0].id])).rows[0].estado,'EXITOSO');
    const pairs = await client.query('SELECT id_version_instrumento FROM dm.HechoResultadosEvaluacion WHERE sk_tiempo_corte=20261115 AND id_asignacion=990001 ORDER BY id_version_instrumento');
    assert.deepEqual(pairs.rows.map(r=>Number(r.id_version_instrumento)),[1,99902]);
    const {bindParameters}=require('../dist/database/database.service');
    const {AnalyticsService}=require('../dist/analytics/analytics.service');
    let queryQueue = Promise.resolve();
    const analytics = new AnalyticsService({queryDm(sql,params={}){const q=bindParameters(sql,params);const task=queryQueue.then(()=>client.query(q.text,q.values));queryQueue=task.then(()=>undefined,()=>undefined);return task.then(r=>r.rows);}});
    const summary = await analytics.getResumen({corte:'2026-11-15'});
    assert.equal(summary.kpi02_por_version.length,2);
    assert.equal(summary.kpi02_pcl5.seleccion_requerida,true);
    const impact = await analytics.getImpactoIntervenciones({corte:'2026-11-15',instrumento:'PCL-5'});
    assert.equal(impact.kpi05_por_version.length,2);
    assert.equal(impact.kpi05_meta_intervenciones.seleccion_requerida,true);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await dm.end();
  }
});
