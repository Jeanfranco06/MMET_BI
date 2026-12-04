// Run explicitly against the configured local DM: node test/compliance-summary.integration.cjs
require('reflect-metadata');
const assert = require('node:assert/strict');
const { pool } = require('../scripts/connection.cjs');
const { bindParameters } = require('../dist/database/database.service');
const { AnalyticsService } = require('../dist/analytics/analytics.service');
(async () => {
  const db = pool('DM');
  const service = new AnalyticsService({ queryDm: async (sql, params) => (await db.query(bindParameters(sql, params))).rows });
  try {
    for (const filters of [{}, { momento: 'INICIAL' }, { momento: 'FINAL', instrumento: 'PCL-5' }, { semestre: '2026-II' }, { semestre: 'NO_EXISTE' }]) {
      const args = { corte: '2026-12-03', ...filters };
      const start = performance.now();
      const summary = await service.getCumplimiento({ ...args, soloResumen: true });
      const ms = Math.round(performance.now() - start);
      const detail = await service.getCumplimiento(args);
      assert.deepEqual(summary.resumen_total, detail.resumen_total);
      assert.deepEqual(summary.paginacion, detail.paginacion);
      assert.equal(summary.oportunidades.length, 0);
      assert.equal(summary.distribucion_momentos.reduce((s, r) => s + r.cantidad, 0), summary.resumen_total.total_registros);
      const raw = await db.query(`SELECT m.codigo_momento momento, ee.codigo_estado estado_evaluacion, COUNT(*)::int cantidad
        FROM dm.HechoCumplimientoEvaluaciones h JOIN dm.DimMomento m USING(sk_momento)
        JOIN dm.DimPrograma p USING(sk_programa) JOIN dm.DimInstrumento i USING(sk_instrumento)
        JOIN dm.DimEstadoEvaluacion ee USING(sk_estado_evaluacion)
        WHERE h.sk_tiempo_corte = $1 AND ($2::text IS NULL OR m.codigo_momento=$2)
        AND ($3::text IS NULL OR i.codigo_instrumento=$3) AND ($4::text IS NULL OR p.periodo_academico=$4)
        GROUP BY 1,2`, [Number(summary.corte?.replaceAll('-', '') || 0), filters.momento || null, filters.instrumento || null, filters.semestre || null]);
      const sorted = rows => [...rows].sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      assert.deepEqual(sorted(summary.distribucion_momentos), sorted(raw.rows));
      console.log(JSON.stringify({ filters, rows: summary.resumen_total.total_registros, ms, bytes: Buffer.byteLength(JSON.stringify(summary)) }));
    }
  } finally { await db.end(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
