const test=require('node:test'),assert=require('node:assert/strict');
const {pool}=require('../scripts/connection.cjs');
const {ETL_SOURCE_COLUMNS}=require('../dist/database/etl-snapshot');
const {compactEtlSnapshot}=require('../dist/database/etl-payload');

const empty=()=>({_captured_at:'2026-10-15T18:00:00-05:00',
 ...Object.fromEntries(Object.keys(ETL_SOURCE_COLUMNS).map(t=>[t,[]]))});

test('DimMomento: origen OLTP, vacío, repetición, recarga parcial, claves y medidas',{
 skip:process.env.RUN_DIM_MOMENTO_INTEGRATION!=='1',
},async()=>{
 assert.match(process.env.DM_PG_DATABASE||'',/^mmet_test_dm_momento_/,'Solo base nueva de prueba');
 const db=pool('DM'),c=await db.connect();
 try{
  assert.equal(Number((await c.query('SELECT count(*) n FROM dm.dimmomento')).rows[0].n),0);
  const dimensions=async(s,compact=false)=>{
   await c.query('BEGIN');
   try{
    await c.query('SELECT dm.preparar_fuentes($1::jsonb)',[JSON.stringify(compact?compactEtlSnapshot(s):s)]);
    await c.query("SELECT dm.cargar_dimensiones('2026-10-15','2026-10-15')");
    await c.query('COMMIT');
   }catch(e){await c.query('ROLLBACK');throw e;}
  };
  const moments=async()=>(await c.query('SELECT sk_momento,codigo_momento,nombre_momento FROM dm.dimmomento ORDER BY codigo_momento')).rows;
  await dimensions(empty());assert.deepEqual(await moments(),[],'No inventar filas sin origen');
  const s=empty();s.oportunidades_evaluacion=[{momento:'INICIAL'},{momento:'INICIAL'}];
  await dimensions(s);
  assert.deepEqual((await moments()).map(r=>[r.codigo_momento,r.nombre_momento]),[['INICIAL','Inicial']]);
  const initialKey=(await moments())[0].sk_momento;
  s.oportunidades_evaluacion.push({momento:'FINAL'});await dimensions(s,true);
  const both=await moments();assert.equal(both.length,2);
  assert.equal(both.find(r=>r.codigo_momento==='INICIAL').sk_momento,initialKey);
  assert.equal(both.find(r=>r.codigo_momento==='FINAL').nombre_momento,'Final');
  await dimensions(s);assert.deepEqual(await moments(),both,'Idempotencia');
  await c.query("UPDATE dm.dimmomento SET nombre_momento='Etiqueta corregible' WHERE codigo_momento='FINAL'");
  await dimensions(s);assert.deepEqual(await moments(),both,'Actualizar etiqueta sin cambiar clave');
  await dimensions(empty(),true);assert.deepEqual(await moments(),both,'Conservar filas ante snapshot vacío');
  s.oportunidades_evaluacion=[{momento:'INICIAL'}];await dimensions(s);
  assert.deepEqual(await moments(),both,'Conservar FINAL ausente en un snapshot parcial');

  // Caso completo: PSS-10 inicial 20, final 14; tres sesiones asistidas.
  const full=empty();
  full.estudiantes=[{id_estudiante:1,codigo_estudiante:'QA-MOMENTO',edad_anios:19,sexo_codificado:'F',facultad:'QA',carrera:'QA',ciclo_academico:1}];
  full.programas=[{id_programa:1,codigo_programa:'QA-MOMENTO',nombre_programa:'QA',periodo_academico:'2026-II',fecha_inicio:'2026-10-01',fecha_cierre:'2026-10-15',estado_programa:'ACTIVO',codigo_intervencion:'P-01',nombre_intervencion:'Respiración'}];
  full.cat_practicas=[{id_practica:1,codigo_practica:'P-01',nombre_practica:'Respiración'}];
  full.programa_practicas=[{id_programa:1,id_practica:1}];
  full.cat_instrumentos=[{id_instrumento:1,codigo_instrumento:'PSS-10',version_instrumento:'QA',nombre_instrumento:'PSS-10',puntaje_minimo:0,puntaje_maximo:40,requiere_evento_indice:0}];
  full.instrumento_versiones=[{id_version_instrumento:1,id_instrumento:1,numero_version:'QA',idioma:'es',estado_contenido:'PUBLICADO'}];
  full.asignaciones=[{id_asignacion:1,id_estudiante:1,id_programa:1,fecha_inscripcion:'2026-10-01',fecha_retiro:null}];
  full.sesiones=[2,5,9].map((day,i)=>({id_sesion:i+1,id_programa:1,fecha_sesion:'2026-10-'+String(day).padStart(2,'0'),estado_sesion:'REALIZADA',numero_sesion:i+1}));
  full.asistencias=full.sesiones.map(s=>({id_asignacion:1,id_sesion:s.id_sesion,estado_asistencia:'ASISTIO',minutos_asistidos:45}));
  full.oportunidades_evaluacion=['INICIAL','FINAL'].map((momento,i)=>({id_oportunidad:i+1,id_asignacion:1,id_estudiante:1,id_programa:1,id_instrumento:1,codigo_instrumento:'PSS-10',id_version_instrumento:1,id_evento_indice:null,momento,aplicable:1,fecha_ventana_inicio:i?'2026-10-09':'2026-10-01',fecha_ventana_fin:i?'2026-10-15':'2026-10-05',fecha_prevista:i?'2026-10-10':'2026-10-01'}));
  full.resultados_evaluacion=[20,14].map((puntaje_total,i)=>({id_resultado:i+1,id_oportunidad:i+1,puntaje_total,numero_version:1,fecha_realizacion:i?'2026-10-12':'2026-10-02',en_ventana:1,es_vigente:1,estado_validez:'VALIDO',vigente_desde:i?'2026-10-12T10:00:00-05:00':'2026-10-02T10:00:00-05:00',vigente_hasta:null}));
  const run=async compact=>{
   const id=(await c.query("SELECT dm.ejecutar_etl('2026-10-15',$1::jsonb) id",[JSON.stringify(compact?compactEtlSnapshot(full):full)])).rows[0].id;
   const log=(await c.query('SELECT estado,mensaje FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1',[id])).rows[0];assert.equal(log.estado,'EXITOSO',log.mensaje);
  };
  await run(true);
  assert.deepEqual((await c.query('SELECT sumainicial,sumafinal,paresvalidos,puntosreduccion FROM dm.hechoresultadosevaluacion')).rows,[{sumainicial:20,sumafinal:14,paresvalidos:1,puntosreduccion:6}]);
  assert.deepEqual((await c.query('SELECT esevaluable,continua,sesionesexigibles FROM dm.hechocontinuidad')).rows,[{esevaluable:1,continua:1,sesionesexigibles:3}]);
  const compliance=(await c.query('SELECT m.codigo_momento,h.eselegible,h.escompletadaelegible FROM dm.hechocumplimientoevaluaciones h JOIN dm.dimmomento m USING(sk_momento) ORDER BY m.codigo_momento')).rows;
  assert.deepEqual(compliance,[{codigo_momento:'FINAL',eselegible:1,escompletadaelegible:1},{codigo_momento:'INICIAL',eselegible:1,escompletadaelegible:1}]);
  await run(false);assert.deepEqual(await moments(),both);
  assert.equal(Number((await c.query('SELECT count(*) n FROM dm.hechocumplimientoevaluaciones')).rows[0].n),2,'No duplicar hechos al recargar');
 }finally{c.release();await db.end();}
});
