const test=require('node:test'); const assert=require('node:assert/strict');
require('../scripts/connection.cjs'); require('reflect-metadata');
const {ConfigService}=require('@nestjs/config');
const {DatabaseService,bindParameters}=require('../dist/database/database.service');
const {AnalyticsService}=require('../dist/analytics/analytics.service');

test('Programa/Práctica: catálogo por corte y equivalencia de consultas', {skip:process.env.RUN_POSTGRES_INTEGRATION!=='1'}, async t=>{
 for(const key of ['OLTP_PG_DATABASE','DM_PG_DATABASE'])assert.match(process.env[key]||'',/test/i);
 const db=new DatabaseService(new ConfigService()); await db.onModuleInit();
 try {
  const service=new AnalyticsService(db);
  await t.test('catálogo único por programa y corte resuelto igual que los reportes',async()=>{
   for(const cut of ['2026-11-23','2026-11-24']){
    const f=await service.getFiltros(cut);
    assert.equal(f.corte_aplicado,(await service.getContinuidad({corte:cut})).corte);
    assert.equal(f.programas.length,new Set(f.programas.map(p=>p.id_programa)).size);
   }
  });
  await t.test('el filtro redundante compatible no cambia RO-01 ni RG-01; incompatible no amplía datos',async()=>{
   const f=await service.getFiltros('2026-11-23');
   const p=f.programas.find(p=>p.codigo_intervencion);
   const wrong=f.intervenciones.find(x=>x.codigo_intervencion!==p.codigo_intervencion);
   for(const method of ['getContinuidad','getEvolucion']){
    const base={corte:'2026-11-23',idPrograma:p.id_programa};
    assert.deepEqual(await service[method](base),await service[method]({...base,grupoIntervencion:p.codigo_intervencion}));
    const bad=await service[method]({...base,grupoIntervencion:wrong.codigo_intervencion});
    assert.equal(bad.paginacion.totalRegistros,0);
   }
   const summary=await service.getResumen({corte:'2026-11-23',semestre:'2099-I'});
   assert.equal(summary.kpi01_pss10.pares_validos,0);
   assert.equal(summary.kpi03_continuidad.evaluables,0);
   const impact=await service.getImpactoIntervenciones({corte:'2026-11-23',instrumento:'PSS-10'});
   const mixed=impact.por_programa.find(p=>p.codigo_intervencion==='MIXTO');
   assert(mixed);assert.equal(mixed.nombre_intervencion,'Combinación de técnicas');
  });
  await t.test('la composición se consulta desde el programa sin multiplicar el catálogo por sus técnicas',async()=>{
   const f=await service.getFiltros('2026-11-23');assert.equal(f.practicas.length,4);assert.equal(f.intervenciones.length,5);
   assert.equal(f.programas.length,new Set(f.programas.map(p=>p.id_programa)).size);
   for(const p of f.programas){assert(p.practicas.length);assert.equal(p.codigo_intervencion,p.practicas.length===1?p.practicas[0].codigo_practica:'MIXTO');}
   await assert.rejects(()=>service.getContinuidad({corte:'2026-11-23',grupoIntervencion:'P-99'}));
  });
 }finally{await db.onModuleDestroy();}
});
