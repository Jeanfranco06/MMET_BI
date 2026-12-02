const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { AnalyticsService } = require('../dist/analytics/analytics.service');
const versions = [
 {sk_instrumento:1,codigo_instrumento:'PSS-10',version_instrumento:'V1',pares_validos:10,promedio_inicial:20,promedio_final:15,reduccion_promedio:5,codigo_intervencion:'P-01'},
 {sk_instrumento:2,codigo_instrumento:'PSS-10',version_instrumento:'V2',pares_validos:8,promedio_inicial:20,promedio_final:18,reduccion_promedio:2,codigo_intervencion:'P-01'},
];
function service(rows) {
 return new AnalyticsService({ async queryDm(sql) {
  if(sql.includes('AND t.sk_tiempo <= @targetSk')) return [{sk_tiempo:20261123,fecha:'2026-11-23'}];
  if(sql.includes('GROUP BY i.sk_instrumento') || sql.includes('FROM dm.vw_HechoEfectividadIntervencion')) return rows;
  return [];
 }});
}
test('Resumen conserva ambas versiones y exige selección en vez de ocultar la minoritaria', async () => {
 const r = await service(versions).getResumen({corte:'2026-11-23'});
 assert.deepEqual(r.kpi01_por_version.map(x=>x.pares_validos),[10,8]);
 assert.equal(r.kpi01_pss10.seleccion_requerida,true);
 assert.equal(r.kpi01_pss10.reduccion_promedio,null);
});
test('KPI-05 calcula el porcentaje por versión sin dar peso doble a una intervención', async () => {
 const r = await service(versions).getImpactoIntervenciones({corte:'2026-11-23',instrumento:'PSS-10'});
 assert.equal(r.kpi05_meta_intervenciones.seleccion_requerida,true);
 assert.equal(r.kpi05_meta_intervenciones.tasa_cumplimiento_meta,null);
 assert.deepEqual(r.kpi05_por_version.map(x=>[x.grupos_evaluables,x.tasa_cumplimiento_meta]),[[1,100],[1,0]]);
});
test('Una sola versión conserva el KPI y expone su identidad', async () => {
 const r = await service(versions.slice(0,1)).getResumen({corte:'2026-11-23'});
 assert.equal(r.kpi01_pss10.sk_instrumento,1);
 assert.equal(r.kpi01_pss10.version_instrumento,'V1');
 assert.equal(r.kpi01_pss10.pares_validos,10);
});
