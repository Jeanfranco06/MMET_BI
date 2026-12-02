const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');

const { AnalyticsService } = require('../dist/analytics/analytics.service');

test('A22: getContinuidad suprime conteos derivados cuando evaluables < 5', async () => {
  const db = {
    async queryDm(sql) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      if (norm.includes('AND t.sk_tiempo <= @targetSk')) {
        return [{ sk_tiempo: 20261123, fecha: '2026-11-23' }];
      }
      if (norm.includes('AS filas_filtradas') && norm.includes('AS evaluables')) {
        return [{
          total_registros: 4,
          filas_filtradas: 4,
          evaluables: 3,
          continuan: 2,
          sesiones_exigibles: 12,
          asistencias: 9,
          inasistencias: 3,
          activos: 2,
          en_riesgo: 0,
          abandono: 1,
          retirados: 0,
          no_evaluables: 1,
        }];
      }
      if (norm.includes('GROUP BY id_programa')) {
        return [{
          id_programa: 1,
          codigo_programa: 'P1',
          nombre_programa: 'Prog 1',
          codigo_intervencion: 'P-01',
          nombre_intervencion: 'Resp',
          evaluables: 3,
          continuan: 2,
          activos: 2,
          en_riesgo: 0,
          abandono: 1,
          retirados: 0,
          no_evaluables: 1,
        }];
      }
      return [];
    },
  };

  const svc = new AnalyticsService(db);
  const res = await svc.getContinuidad({ corte: '2026-11-23' });

  assert.equal(res.resumen_total.suprimido, true);
  assert.equal(res.resumen_total.tasa_continuidad, null);
  assert.equal(res.resumen_total.continuan, null);
  assert.equal(res.resumen_total.activos, null);
  assert.equal(res.resumen_total.en_riesgo, null);
  assert.equal(res.resumen_total.abandono, null);
  assert.equal(res.resumen_total.retirados, null);

  assert.equal(res.por_programa[0].suprimido, true);
  assert.equal(res.por_programa[0].tasa_continuidad, null);
  assert.equal(res.por_programa[0].continuan, null);
  assert.equal(res.por_programa[0].activos, null);
});

test('A22: getCumplimiento suprime conteos derivados cuando elegibles < 5', async () => {
  const db = {
    async queryDm(sql) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      if (norm.includes('AND t.sk_tiempo <= @targetSk')) {
        return [{ sk_tiempo: 20261123, fecha: '2026-11-23' }];
      }
      if (norm.includes('AS elegibles_completadas')) {
        return [{
          total_registros: 4,
          filas_filtradas: 4,
          elegibles: 4,
          elegibles_completadas: 3,
          completadas_en_ventana: 2,
          completadas_tardias: 1,
          pendientes_en_ventana: 0,
          vencidas: 1,
          en_par_valido: 2,
        }];
      }
      return [];
    },
  };

  const svc = new AnalyticsService(db);
  const res = await svc.getCumplimiento({ corte: '2026-11-23' });

  assert.equal(res.resumen_total.suprimido, true);
  assert.equal(res.resumen_total.tasa_cumplimiento, null);
  assert.equal(res.resumen_total.elegibles_completadas, null);
  assert.equal(res.resumen_total.completadas_en_ventana, null);
  assert.equal(res.resumen_total.completadas_tardias, null);
  assert.equal(res.resumen_total.total_completadas, null);
  assert.equal(res.resumen_total.pendientes_en_ventana, null);
  assert.equal(res.resumen_total.vencidas, null);
  assert.equal(res.resumen_total.en_par_valido, null);
});
