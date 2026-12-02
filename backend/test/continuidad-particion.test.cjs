const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { pool } = require('../scripts/connection.cjs');

test('A18: HechoContinuidad particiona exactamente sin solapar RETIRADO (EsEvaluable=0) y NO_EVALUABLE', async () => {
  const dm = pool('DM');
  try {
    const r = await dm.query(`
      SELECT
        COUNT(*)::int AS total_filas,
        SUM(CASE WHEN ec.codigo_estado = 'ACTIVO' THEN 1 ELSE 0 END)::int AS activos,
        SUM(CASE WHEN ec.codigo_estado = 'EN_RIESGO' THEN 1 ELSE 0 END)::int AS en_riesgo,
        SUM(CASE WHEN ec.codigo_estado = 'ABANDONO' THEN 1 ELSE 0 END)::int AS abandono,
        SUM(CASE WHEN ec.codigo_estado = 'RETIRADO' THEN 1 ELSE 0 END)::int AS retirados,
        SUM(CASE WHEN ec.codigo_estado = 'RETIRADO' AND h.EsEvaluable = 0 THEN 1 ELSE 0 END)::int AS retirados_no_eval,
        SUM(CASE WHEN ec.codigo_estado = 'NO_EVALUABLE' THEN 1 ELSE 0 END)::int AS no_evaluables
      FROM dm.HechoContinuidad h
      JOIN dm.DimEstadoContinuidad ec ON ec.sk_estado_continuidad = h.sk_estado_continuidad
      WHERE h.sk_tiempo_corte = 20261123
    `);
    const row = r.rows[0];
    const suma = row.activos + row.en_riesgo + row.abandono + row.retirados + row.no_evaluables;
    assert.equal(suma, row.total_filas);

    const analyticsSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/analytics/analytics.service.ts'),
      'utf8',
    );
    assert.ok(!analyticsSrc.includes('SUM(CASE WHEN h.EsEvaluable = 0 THEN 1 ELSE 0 END)'));
    assert.ok(!analyticsSrc.includes('SUM(CASE WHEN es_evaluable = 0 THEN 1 ELSE 0 END)'));

    const ro01Src = fs.readFileSync(
      path.resolve(__dirname, '../../frontend/src/components/ContinuidadReport.tsx'),
      'utf8',
    );
    assert.ok(!ro01Src.includes("row.original.es_evaluable ? row.original.estado_continuidad : 'NO_EVALUABLE'"));
    assert.ok(!ro01Src.includes("r.es_evaluable ? r.estado_continuidad : 'NO_EVALUABLE'"));
  } finally {
    await dm.end();
  }
});
