const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { AnalyticsService } = require('../dist/analytics/analytics.service');
const { AnalyticsController } = require('../dist/analytics/analytics.controller');

function dmStub(overrides = {}) {
  const calls = [];
  return {
    calls,
    service: new AnalyticsService({
      async queryDm(sql, params) {
        calls.push({ sql, params });
        if (sql.includes('WHERE t.sk_tiempo IN (SELECT DISTINCT sk_tiempo_corte FROM dm.HechoContinuidad)') && sql.includes('<= @targetSk')) {
          return [{ sk_tiempo: 20261123, fecha: '2026-11-23' }];
        }
        if (overrides.query) return overrides.query(sql, params);
        if (sql.includes('COUNT(*) AS total_registros')) return [{
          total_registros: 10, elegibles: 10, elegibles_completadas: 7,
          completadas_en_ventana: 5, completadas_tardias: 2,
          pendientes_en_ventana: 1, vencidas: 2, en_par_valido: 3,
        }];
        return [];
      },
    }),
  };
}

test('KPI-04 usa los mismos umbrales del backend: 70% regular y 90% bueno', () => {
  const service = new AnalyticsService({});
  assert.equal(service.semaforoCumplimiento(10, 69.9), 'MALO');
  assert.equal(service.semaforoCumplimiento(10, 70), 'REGULAR');
  assert.equal(service.semaforoCumplimiento(10, 89.9), 'REGULAR');
  assert.equal(service.semaforoCumplimiento(10, 90), 'BUENO');
  assert.equal(service.semaforoCumplimiento(4, 100), 'SUPRIMIDO');
});

test('RO-02 momento se aplica en el CTE antes de calcular resumen y filas', async () => {
  const { service, calls } = dmStub();
  const result = await service.getCumplimiento({ corte: '2026-11-23', momento: 'FINAL', page: 1, pageSize: 50 });
  const filteredCalls = calls.filter((call) => call.sql.includes('WITH filtrado AS'));
  assert.equal(filteredCalls.length, 2);
  assert.ok(filteredCalls.every((call) => call.sql.includes('@momento IS NULL OR m.codigo_momento = @momento')));
  assert.ok(filteredCalls.every((call) => call.params.momento === 'FINAL'));
  assert.equal(result.resumen_total.tasa_cumplimiento, 70);
  assert.equal(result.resumen_total.semaforo, 'REGULAR');
  assert.deepEqual(result.resumen_total.umbrales_semaforo, { regular_desde: 70, bueno_desde: 90 });
});

test('El controlador RO-02 valida y reenvía momento al contrato de analytics', async () => {
  let received;
  const controller = new AnalyticsController({ getCumplimiento: async (filters) => { received = filters; return {}; } });
  await controller.getCumplimiento(undefined, undefined, undefined, undefined, undefined, undefined, undefined, 'FINAL');
  assert.equal(received.momento, 'FINAL');
  await controller.getCumplimiento(undefined, undefined, undefined, undefined, undefined, undefined, undefined, 'INVALIDO');
  assert.equal(received.momento, undefined);
});

test('RO-02 solo admite claves de orden conocidas y no interpola entrada arbitraria', async () => {
  const { service } = dmStub();
  await assert.rejects(
    () => service.getCumplimiento({ corte: '2026-11-23', sortBy: 'puntaje_total; DROP TABLE x' }),
    /Columna de orden RO-02 no válida/,
  );
});

test('RO-01 aplica orden servidor solicitado y conserva el desempate estable', async () => {
  const { service, calls } = dmStub({ query: (sql) => sql.includes('COUNT(*) AS total_registros') ? [{ total_registros: 0 }] : [] });
  await service.getContinuidad({ corte: '2026-11-23', sortBy: 'asistencia_pct', sortDirection: 'desc', page: 2, pageSize: 50 });
  const pageQuery = calls.find((call) => call.sql.includes('LIMIT @pageSize OFFSET @offset'));
  assert.ok(pageQuery.sql.includes('ORDER BY asistencia_pct DESC NULLS LAST, codigo_estudiante ASC, id_asignacion ASC'));
  assert.equal(pageQuery.params.offset, 50);
  assert.equal(pageQuery.params.pageSize, 50);
});
