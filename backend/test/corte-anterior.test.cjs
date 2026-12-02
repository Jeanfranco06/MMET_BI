const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');

const { AnalyticsService } = require('../dist/analytics/analytics.service');

function createMockDb({ cuts = ['2026-10-15', '2026-11-23'] } = {}) {
  const cutRows = cuts
    .map((fecha) => ({ sk_tiempo: Number(fecha.replace(/-/g, '')), fecha }))
    .sort((a, b) => a.sk_tiempo - b.sk_tiempo);

  const queries = [];
  return {
    queries,
    async queryDm(sql, params = {}) {
      queries.push({ sql, params });
      const norm = sql.replace(/\s+/g, ' ').trim();

      if (norm.includes('AND t.sk_tiempo <= @targetSk')) {
        const match = [...cutRows]
          .filter((r) => r.sk_tiempo <= params.targetSk)
          .sort((a, b) => b.sk_tiempo - a.sk_tiempo);
        return match.slice(0, 1);
      }

      if (norm.includes('ORDER BY t.sk_tiempo ASC LIMIT 1')) {
        return cutRows.slice(0, 1);
      }

      if (norm.includes('FROM dm.HechoResultadosEvaluacion')) {
        return [];
      }

      if (norm.includes('AS evaluables') && norm.includes('FROM dm.HechoContinuidad')) {
        const hasCut = cutRows.some((r) => r.sk_tiempo === params.skCorte);
        return hasCut ? [{ evaluables: 10, continuan: 9 }] : [{ evaluables: 0, continuan: 0 }];
      }

      if (norm.includes('AS elegibles') && norm.includes('FROM dm.HechoCumplimientoEvaluaciones')) {
        const hasCut = cutRows.some((r) => r.sk_tiempo === params.skCorte);
        return hasCut ? [{ elegibles: 10, completadas: 9 }] : [{ elegibles: 0, completadas: 0 }];
      }

      if (norm.includes('AS total_estudiantes') && norm.includes('FROM dm.DimEstudiante')) {
        const hasCut = cutRows.some((r) => r.sk_tiempo === params.skCorte);
        return [
          {
            total_estudiantes: 500,
            total_programas: 10,
            sesiones_realizadas: hasCut ? 120 : 0,
            total_asistencias: hasCut ? 110 : 0,
          },
        ];
      }

      return [];
    },
  };
}

test('A10: consultar fecha anterior al primer corte no devuelve el último corte y reporta sin_corte_disponible', async () => {
  const db = createMockDb({ cuts: ['2026-10-15', '2026-11-23'] });
  const svc = new AnalyticsService(db);

  const res = await svc.getResumen({ corte: '2026-01-01' });

  assert.equal(res.corte, null);
  assert.equal(res.corte_solicitado, '2026-01-01');
  assert.equal(res.sin_corte_disponible, true);
  assert.equal(res.primer_corte_disponible, '2026-10-15');
  assert.deepEqual(res.totales, {
    total_estudiantes: 0,
    total_programas: 0,
    sesiones_realizadas: 0,
    total_asistencias: 0,
  });
  assert.equal(res.kpi03_continuidad.semaforo, 'SIN_DATOS');
});

test('A10: consultar fecha intermedia usa corte inmediato anterior e informa corte_solicitado', async () => {
  const db = createMockDb({ cuts: ['2026-10-15', '2026-11-23'] });
  const svc = new AnalyticsService(db);

  const res = await svc.getResumen({ corte: '2026-11-01' });

  assert.equal(res.corte, '2026-10-15');
  assert.equal(res.corte_solicitado, '2026-11-01');
  assert.equal(res.sin_corte_disponible, false);
  assert.equal(res.primer_corte_disponible, null);
  assert.equal(res.totales.sesiones_realizadas, 120);
});
