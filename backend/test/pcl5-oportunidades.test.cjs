const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');

const { OperacionService } = require('../dist/operacion/operacion.service');

function createPcl5MockDb({ asig, ev, existingCount = 0 }) {
  const inserted = [];
  return {
    inserted,
    async query(sql) {
      if (sql.includes('FROM dbo.asignaciones a')) return asig ? [{ ...asig }] : [];
      if (sql.includes('FROM dbo.eventos_indice')) return ev ? [{ ...ev }] : [];
      return [];
    },
    async beginTransaction() {
      return {
        client: {
          async query(sql, params = []) {
            if (sql.includes('FROM dbo.asignaciones a')) return { rows: asig ? [{ ...asig }] : [] };
            if (sql.includes('FROM dbo.eventos_indice')) return { rows: ev ? [{ ...ev }] : [] };
            if (sql.includes("codigo_instrumento = 'PCL-5'")) {
              return { rows: [{ id_instrumento: 2, id_version_instrumento: 4 }] };
            }
            if (sql.includes('INSERT INTO dbo.oportunidades_evaluacion')) {
              if (existingCount >= 2) return { rows: [] };
              const rows = [
                {
                  id_oportunidad: 901,
                  codigo_instrumento: 'PCL-5',
                  momento: 'INICIAL',
                  fecha_ventana_inicio: params[6],
                  fecha_ventana_fin: params[7],
                },
                {
                  id_oportunidad: 902,
                  codigo_instrumento: 'PCL-5',
                  momento: 'FINAL',
                  fecha_ventana_inicio: params[8],
                  fecha_ventana_fin: params[9],
                },
              ];
              inserted.push(...rows);
              return { rows };
            }
            return { rows: [] };
          },
        },
        async commit() {},
        async rollback() {},
      };
    },
  };
}

test('A04: asigna explícitamente INICIAL y FINAL de PCL-5 vinculados a evento índice', async () => {
  const db = createPcl5MockDb({
    asig: {
      id_asignacion: 10,
      id_estudiante: 1001,
      id_programa: 12,
      estado_asignacion: 'INSCRITO',
      codigo_programa: 'UNT-MIND-2026',
      ventana_inicial_inicio: '2026-11-25',
      ventana_inicial_fin: '2026-12-09',
      ventana_final_inicio: '2026-12-10',
      ventana_final_fin: '2026-12-24',
    },
    ev: { id_evento_indice: 55, id_estudiante: 1001, codigo_evento_local: 'EVT-01', vigente: 1 },
  });
  const service = new OperacionService(db, {});
  const res = await service.asignarOportunidadesPcl5({ id_asignacion: 10, id_evento_indice: 55 });
  assert.equal(res.ok, true);
  assert.equal(res.oportunidades_generadas, 2);
  assert.equal(db.inserted[0].momento, 'INICIAL');
  assert.equal(db.inserted[1].momento, 'FINAL');
});

test('A04: rechaza evento índice de otro estudiante o inscripción retirada', async () => {
  const serviceMismatch = new OperacionService(
    createPcl5MockDb({
      asig: { id_asignacion: 10, id_estudiante: 1001, id_programa: 12, estado_asignacion: 'ACTIVO' },
      ev: { id_evento_indice: 56, id_estudiante: 9999, codigo_evento_local: 'EVT-01', vigente: 1 },
    }),
    {},
  );
  await assert.rejects(
    () => serviceMismatch.asignarOportunidadesPcl5({ id_asignacion: 10, id_evento_indice: 56 }),
    /no pertenece al estudiante/i,
  );

  const serviceRet = new OperacionService(
    createPcl5MockDb({
      asig: { id_asignacion: 10, id_estudiante: 1001, id_programa: 12, estado_asignacion: 'RETIRADO', estado_hoy: 'RETIRADO' },
      ev: { id_evento_indice: 55, id_estudiante: 1001, codigo_evento_local: 'EVT-01', vigente: 1 },
    }),
    {},
  );
  await assert.rejects(
    () => serviceRet.asignarOportunidadesPcl5({ id_asignacion: 10, id_evento_indice: 55 }),
    /inscripción retirada/i,
  );

  // Si estado_asignacion aún dice RETIRADO pero estado_hoy (por reincorporación programada ya alcanzada) es ACTIVO, sí permite asignar PCL-5
  const serviceReinc = new OperacionService(
    createPcl5MockDb({
      asig: {
        id_asignacion: 10,
        id_estudiante: 1001,
        id_programa: 12,
        estado_asignacion: 'RETIRADO',
        estado_hoy: 'ACTIVO',
        codigo_programa: 'UNT-MIND-2026',
        programa_fecha_inicio: '2026-11-01',
        programa_fecha_cierre: '2026-12-31',
        ventana_inicial_inicio: '2026-11-25',
        ventana_inicial_fin: '2026-12-09',
        ventana_final_inicio: '2026-12-10',
        ventana_final_fin: '2026-12-24',
      },
      ev: { id_evento_indice: 55, id_estudiante: 1001, codigo_evento_local: 'EVT-01', vigente: 1 },
    }),
    {},
  );
  const okReinc = await serviceReinc.asignarOportunidadesPcl5({ id_asignacion: 10, id_evento_indice: 55 });
  assert.equal(okReinc.oportunidades_generadas, 2);

  // Ventana FINAL anterior o traslapada con INICIAL se rechaza
  await assert.rejects(
    () =>
      serviceReinc.asignarOportunidadesPcl5({
        id_asignacion: 10,
        id_evento_indice: 55,
        ventana_inicial_inicio: '2026-12-10',
        ventana_inicial_fin: '2026-12-15',
        ventana_final_inicio: '2026-12-01',
        ventana_final_fin: '2026-12-05',
      }),
    /debe finalizar antes/i,
  );
});

test('A07: getOportunidadesAbiertas pagina y filtra en servidor sin tope fijo de 50', async () => {
  const queries = [];
  const db = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('COUNT(*)::int AS total')) return [{ total: 120 }];
      return [{ id_oportunidad: 75, codigo_estudiante: '1053300623', codigo_instrumento: 'PCL-5' }];
    },
  };
  const service = new OperacionService(db, {});
  const res = await service.getOportunidadesAbiertas({
    buscar: '1053300623',
    instrumento: 'PCL-5',
    estado: 'PENDIENTE',
    page: 3,
    pageSize: 25,
  });

  assert.equal(res.paginacion.totalRegistros, 120);
  assert.equal(res.paginacion.totalPaginas, 5);
  assert.equal(res.paginacion.page, 3);
  assert.equal(res.rows[0].id_oportunidad, 75);
  assert.equal(queries[1].params.offset, 50);
  assert.equal(queries[1].params.pageSize, 25);
  assert.equal(queries[1].sql.includes('LIMIT 50'), false);
});
