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
   const p=f.programas.find(p=>p.id_practica_principal!=null);
   const wrong=f.practicas.find(x=>x.id_practica!==p.id_practica_principal);
   for(const method of ['getContinuidad','getEvolucion']){
    const base={corte:'2026-11-23',idPrograma:p.id_programa};
    assert.deepEqual(await service[method](base),await service[method]({...base,idPractica:p.id_practica_principal}));
    const bad=await service[method]({...base,idPractica:wrong.id_practica});
    assert.equal(bad.paginacion.totalRegistros,0);
   }
   const summary=await service.getResumen({corte:'2026-11-23',semestre:'2099-I'});
   assert.equal(summary.kpi01_pss10.pares_validos,0);
   assert.equal(summary.kpi03_continuidad.evaluables,0);
   const impact=await service.getImpactoPracticas({corte:'2026-11-23',instrumento:'PSS-10'});
   const mixed=impact.por_programa.find(p=>p.codigo_practica==='MIXTO');
   assert(mixed);assert.equal(mixed.tipo_practica,'Mixto');assert.equal(mixed.es_mixto,true);
  });
  await t.test('cambios entre cortes no duplican programas; discrepancias del mismo corte se declaran ambiguas',async()=>{
   // Una conexión transaccional permite simular históricos sin persistir ningún cambio.
   const tx=await db.beginDmTransaction();
   let queue=Promise.resolve();
   const transactional=new AnalyticsService({queryDm:(sql,params={})=>{
    const next=queue.then(async()=>(await tx.client.query(bindParameters(sql,params))).rows);
    queue=next.catch(()=>{}); return next;
   }});
   try {
    const row=(await tx.client.query('SELECT sk_programa,MIN(sk_practica) practica,MIN(sk_tiempo_corte) primero,MAX(sk_tiempo_corte) ultimo FROM dm.HechoContinuidad GROUP BY sk_programa HAVING MIN(sk_tiempo_corte)<MAX(sk_tiempo_corte) LIMIT 1')).rows[0];
    assert(row,'Las pruebas requieren al menos dos cortes ETL');
    const other=(await tx.client.query('SELECT sk_practica,id_practica FROM dm.DimPractica WHERE sk_practica<>$1 LIMIT 1',[row.practica])).rows[0];
    const program=(await tx.client.query('SELECT id_programa FROM dm.DimPrograma WHERE sk_programa=$1',[row.sk_programa])).rows[0].id_programa;
    const date=String(row.primero); const cut=`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`;
    for(const table of ['HechoContinuidad','HechoCumplimientoEvaluaciones','HechoResultadosEvaluacion'])await tx.client.query(`UPDATE dm.${table} SET sk_practica=$1 WHERE sk_programa=$2 AND sk_tiempo_corte=$3`,[other.sk_practica,row.sk_programa,row.primero]);
    const historical=(await transactional.getFiltros(cut)).programas.filter(p=>p.id_programa===program);
    assert.equal(historical.length,1);assert.equal(historical[0].id_practica_principal,other.id_practica);
    const newest=(await transactional.getFiltros()).programas.filter(p=>p.id_programa===program);
    assert.equal(newest.length,1);assert.notEqual(newest[0].id_practica_principal,other.id_practica);
    const one=(await tx.client.query('SELECT id_hecho_continuidad FROM dm.HechoContinuidad WHERE sk_programa=$1 AND sk_tiempo_corte=$2 LIMIT 1',[row.sk_programa,row.primero])).rows[0];
    await tx.client.query('UPDATE dm.HechoContinuidad SET sk_practica=$1 WHERE id_hecho_continuidad=$2',[row.practica,one.id_hecho_continuidad]);
    const ambiguous=(await transactional.getFiltros(cut)).programas.find(p=>p.id_programa===program);
    assert.equal(ambiguous.relacion_practica,'AMBIGUA');assert.equal(ambiguous.id_practica_principal,null);
    for(const table of ['HechoContinuidad','HechoCumplimientoEvaluaciones','HechoResultadosEvaluacion'])await tx.client.query(`DELETE FROM dm.${table} WHERE sk_programa=$1 AND sk_tiempo_corte=$2`,[row.sk_programa,row.primero]);
    const noData=(await transactional.getFiltros(cut)).programas.find(p=>p.id_programa===program);
    assert.equal(noData.relacion_practica,'SIN_DATOS');assert.equal(noData.id_practica_principal,null);
   } finally {await tx.rollback();}
  });
 }finally{await db.onModuleDestroy();}
});
