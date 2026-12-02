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

test('A08/A09: snapshot incluye vigencia y analytics filtra es_actual = 1', () => {
  assert.ok(ETL_SOURCE_COLUMNS.resultados_evaluacion.includes('vigente_desde'));
  assert.ok(ETL_SOURCE_COLUMNS.resultados_evaluacion.includes('vigente_hasta'));

  const analyticsSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/analytics/analytics.service.ts'),
    'utf8',
  );
  assert.ok(analyticsSrc.includes('FROM dm.DimPrograma p WHERE p.es_actual = 1'));
  assert.ok(analyticsSrc.includes('SELECT COUNT(*) FROM dm.DimEstudiante WHERE es_actual = 1'));
  assert.ok(analyticsSrc.includes('SELECT COUNT(*) FROM dm.DimPrograma WHERE es_actual = 1'));
});

async function dropEtlTempTables(client) {
  await client.query(`
    DROP TABLE IF EXISTS
      pg_temp.src_estudiantes,
      pg_temp.src_programas,
      pg_temp.src_cat_practicas,
      pg_temp.src_programa_practicas,
      pg_temp.src_cat_instrumentos,
      pg_temp.src_cat_categorias_evento_indice,
      pg_temp.src_eventos_indice,
      pg_temp.src_asignaciones,
      pg_temp.src_historial_estados_asignacion,
      pg_temp.src_sesiones,
      pg_temp.src_asistencias,
      pg_temp.src_oportunidades_evaluacion,
      pg_temp.src_resultados_evaluacion,
      pg_temp.tmp_src_estudiantes,
      pg_temp.tmp_src_eventos_indice,
      pg_temp.tmp_resultados_al_corte;
  `);
}

test('A08/A09: dm.ejecutar_etl versiona dimensiones SCD2 y reconstruye resultados vigentes al corte', async () => {
  const dm = pool('DM');
  const client = await dm.connect();
  try {
    await client.query('BEGIN');

    const snapOct = buildSnapshot({
      edadAnios: 19,
      cicloAcademico: 3,
      facultad: 'Ingeniería',
      estadoPrograma: 'ACTIVO',
      anioEvento: 2023,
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
      desde: '1900-01-01',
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
      `SELECT hc.sk_tiempo_corte, de.ciclo_academico, de.grupo_etario, dp.estado_programa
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
    });
    assert.deepEqual(hechosCont.rows[1], {
      sk_tiempo_corte: 20261115,
      ciclo_academico: 5,
      grupo_etario: '21-24',
      estado_programa: 'FINALIZADO',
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
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await dm.end();
  }
});
