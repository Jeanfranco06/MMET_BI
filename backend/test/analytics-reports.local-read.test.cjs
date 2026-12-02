const path = require('node:path');
try { process.loadEnvFile(path.resolve(__dirname, '../.env')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { ConfigService } = require('@nestjs/config');
const { DatabaseService } = require('../dist/database/database.service');
const { AnalyticsService } = require('../dist/analytics/analytics.service');

test('RO-01/RO-02 lecturas locales: páginas completas, filtro de momento y orden servidor', {
  skip: process.env.RUN_REPORT_READ_INTEGRATION !== '1',
}, async () => {
  const db = new DatabaseService(new ConfigService());
  await db.onModuleInit();
  try {
    const analytics = new AnalyticsService(db);

    const firstContinuityPage = await analytics.getContinuidad({ corte: '2026-11-23', page: 1, pageSize: 100 });
    assert.ok(firstContinuityPage.paginacion.totalRegistros > 100);
    assert.ok(firstContinuityPage.paginacion.totalPaginas > 1);
    const allContinuityIds = [];
    for (let page = 1; page <= firstContinuityPage.paginacion.totalPaginas; page += 1) {
      const response = await analytics.getContinuidad({ corte: '2026-11-23', page, pageSize: 100 });
      allContinuityIds.push(...response.estudiantes.map((row) => row.id_asignacion));
    }
    assert.equal(allContinuityIds.length, firstContinuityPage.paginacion.totalRegistros);
    assert.equal(new Set(allContinuityIds).size, firstContinuityPage.paginacion.totalRegistros);

    const mixedPrograms = await analytics.getContinuidad({ corte: '2026-11-23', buscar: 'MIXTO', page: 1, pageSize: 50 });
    assert.ok(mixedPrograms.paginacion.totalRegistros > 0);
    assert.equal(mixedPrograms.resumen_total.total_registros, firstContinuityPage.resumen_total.total_registros);
    assert.ok(mixedPrograms.paginacion.totalRegistros < mixedPrograms.resumen_total.total_registros);
    assert.ok(mixedPrograms.estudiantes.every((row) => row.codigo_programa.includes('MIXTO')));

    const descending = await analytics.getContinuidad({ corte: '2026-11-23', page: 1, pageSize: 50, sortBy: 'asistencia_pct', sortDirection: 'desc' });
    const pctValues = descending.estudiantes.map((row) => row.asistencia_pct).filter((value) => value != null);
    assert.ok(pctValues.every((value, index) => index === 0 || pctValues[index - 1] >= value));

    const allCompliance = await analytics.getCumplimiento({ corte: '2026-11-23', page: 1, pageSize: 50 });
    const finalOnly = await analytics.getCumplimiento({ corte: '2026-11-23', momento: 'FINAL', page: 1, pageSize: 50 });
    assert.ok(finalOnly.paginacion.totalRegistros > 0);
    assert.ok(finalOnly.paginacion.totalRegistros < allCompliance.paginacion.totalRegistros);
    assert.ok(finalOnly.oportunidades.every((row) => row.momento === 'FINAL'));
    assert.equal(finalOnly.resumen_total.umbrales_semaforo.regular_desde, 70);

    const programSearch = await analytics.getCumplimiento({
      corte: '2026-11-23', buscar: allCompliance.oportunidades[0].codigo_programa, page: 1, pageSize: 50,
    });
    assert.ok(programSearch.paginacion.totalRegistros > 0);
    assert.ok(programSearch.oportunidades.every((row) => row.codigo_programa.includes(allCompliance.oportunidades[0].codigo_programa)));
    assert.equal(programSearch.resumen_total.total_registros, allCompliance.resumen_total.total_registros);
    assert.equal(programSearch.resumen_total.elegibles, allCompliance.resumen_total.elegibles);
    assert.ok(programSearch.paginacion.totalRegistros < programSearch.resumen_total.total_registros);

    const allComplianceIds = [];
    for (let page = 1; page <= allCompliance.paginacion.totalPaginas; page += 1) {
      const response = await analytics.getCumplimiento({ corte: '2026-11-23', page, pageSize: 100 });
      allComplianceIds.push(...response.oportunidades.map((row) => row.id_oportunidad));
    }
    assert.equal(allComplianceIds.length, allCompliance.paginacion.totalRegistros);
    assert.equal(new Set(allComplianceIds).size, allCompliance.paginacion.totalRegistros);
  } finally {
    await db.onModuleDestroy();
  }
});
