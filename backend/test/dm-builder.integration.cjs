// Explicit local integration: node test/dm-builder.integration.cjs
require('reflect-metadata');
const assert=require('node:assert/strict');
const {pool}=require('../scripts/connection.cjs');
const {bindParameters}=require('../dist/database/database.service');
const {AnalyticsService}=require('../dist/analytics/analytics.service');
const {DmBuilderService}=require('../dist/analytics/dm-builder');
(async()=>{
 const pg=pool('DM');let statements=0;
 const db={queryDm:async(sql,params)=>{statements++;return (await pg.query(bindParameters(sql,params))).rows;}};
 const service=new DmBuilderService(db,new AnalyticsService(db));
 try{
  const cut=(await pg.query("SELECT MAX(h.sk_tiempo_corte) sk,to_char(MAX(t.fecha),'YYYY-MM-DD') fecha FROM dm.hechocontinuidad h JOIN dm.dimtiempo t ON t.sk_tiempo=h.sk_tiempo_corte")).rows[0];
  const base={model:'continuidad',dimensions:[],measures:['evaluables','continuan','asistencias','tasa_continuidad'],corte:cut.fecha};
  const total=await service.query(base);
  const raw=(await pg.query('SELECT SUM(esevaluable) evaluables,SUM(continua) continuan,SUM(asistencias) asistencias,ROUND(100.0*SUM(continua)/NULLIF(SUM(esevaluable),0),2) tasa_continuidad FROM dm.hechocontinuidad WHERE sk_tiempo_corte=$1',[cut.sk])).rows[0];
  for(const key of base.measures)assert.equal(total.rows[0].values[key],raw[key]);
  const grouped=await service.query({...base,dimensions:['facultad']});assert.equal(grouped.rows.reduce((n,r)=>n+(r.values.asistencias||0),0),raw.asistencias);assert.equal(grouped.overlapping,false);
  const practice=await service.query({...base,dimensions:['practica']});assert.equal(practice.overlapping,true);assert.ok(practice.warnings.some(w=>w.includes('superponen')));
  const historical=await service.query({...base,dimensions:['corte'],measures:['asistencias']});assert.equal(historical.history,true);const latest=historical.rows.find(r=>r.dimensions[0]===cut.fecha);assert.equal(latest.values.asistencias,raw.asistencias);
  const versions=(await pg.query('SELECT codigo_instrumento,MAX(sk_instrumento) sk FROM dm.diminstrumento GROUP BY codigo_instrumento')).rows;const version_pss=versions.find(v=>v.codigo_instrumento==='PSS-10')?.sk;const version_pcl=versions.find(v=>v.codigo_instrumento==='PCL-5')?.sk;
  const scores=await service.query({model:'resultados',dimensions:[],measures:['pares','inicial_promedio','final_promedio','reduccion_promedio'],corte:cut.fecha,instrumento:'PSS-10',version_pss,version_pcl});
  const scoreRaw=(await pg.query('SELECT SUM(paresvalidos) pares,ROUND(SUM(sumainicial)::numeric/NULLIF(SUM(paresvalidos),0),2) inicial_promedio,ROUND(SUM(sumafinal)::numeric/NULLIF(SUM(paresvalidos),0),2) final_promedio,ROUND(SUM(puntosreduccion)::numeric/NULLIF(SUM(paresvalidos),0),2) reduccion_promedio FROM dm.hechoresultadosevaluacion WHERE sk_tiempo_corte=$1 AND sk_instrumento=$2',[cut.sk,version_pss])).rows[0];for(const key of Object.keys(scoreRaw))assert.equal(scores.rows[0].values[key],scoreRaw[key]);
  const compliance=await service.query({model:'evaluaciones',dimensions:[],measures:['elegibles','completadas','tasa_cumplimiento'],corte:cut.fecha,version_pss,version_pcl});assert.equal(compliance.rows.length,1);assert.ok(compliance.rows[0].values.elegibles>0);
  const sessions=await service.query({model:'sesiones',dimensions:[],measures:['sesiones_realizadas'],corte:cut.fecha});const expectedSessions=(await pg.query('SELECT sesiones_realizadas FROM dm.resumensesionescorte WHERE sk_tiempo_corte=$1',[cut.sk])).rows[0];assert.equal(sessions.rows[0].values.sesiones_realizadas,expectedSessions.sesiones_realizadas);
  const before=statements;await assert.rejects(()=>service.query({...base,dimensions:['facultad; DROP TABLE dm.hechocontinuidad']}));assert.equal(statements,before);await assert.rejects(()=>service.query({...base,measures:['puntaje_obtenido']}));await assert.rejects(()=>service.query({model:'sesiones',dimensions:['facultad'],measures:['sesiones_realizadas'],corte:cut.fecha}));await assert.rejects(()=>service.query({model:'resultados',dimensions:[],measures:['reduccion_promedio'],corte:cut.fecha}));
  const empty=await service.query({...base,filters:[{dimension:'facultad',value:'FACULTAD_INEXISTENTE'}]});assert.equal(empty.rows[0].values.evaluables,0);assert.equal(empty.rows[0].values.tasa_continuidad,null);
  const small=new DmBuilderService({queryDm:async()=>[{m0:123,participants:3,denominator:7}]},{resolveCorteDm:async()=>({skCorte:cut.sk,fechaAplicada:cut.fecha,fechaSolicitada:cut.fecha,sinCorteDisponible:false})});const hidden=await small.query({...base,measures:['asistencias']});assert.equal(hidden.rows[0].suppressed,true);assert.equal(hidden.rows[0].values.asistencias,null);
  const tables=new Set(service.catalog().models.flatMap(m=>m.dimensions.map(d=>d.table)));assert.equal(tables.size,9);
  console.log('OK: 4 fuentes, 9 dimensiones, totales independientes, promedios ponderados, cortes históricos, puente M:N, filtros, compatibilidad, supresión y rechazo de SQL no autorizado.');
 }finally{await pg.end();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
