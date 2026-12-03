const test=require('node:test');
const assert=require('node:assert/strict');
const {pool}=require('../scripts/connection.cjs');
const {verify}=require('../scripts/db-install.cjs');

test('datos de demostración: credenciales y roles documentados', {skip:process.env.RUN_DB_CANONICAL_TEST!=='1'},async()=>{
  assert.match(process.env.OLTP_PG_DATABASE||'',/_test_/, 'Se exige una base de prueba');
  const {scryptSync,timingSafeEqual}=require('node:crypto');
  const db=pool('OLTP');
  try {
    for(const [username,password,role] of [
      ['admin-local','CambiarPorClaveDeAlMenos14Caracteres!','ADMIN'],
      ['coordinacion-test','Coordinacion2026*!','COORDINACION'],
      ['estudiante-test','Estudiante2026*!','ESTUDIANTE'],
    ]) {
      const user=(await db.query('SELECT * FROM dbo.usuarios_sistema WHERE nombre_usuario=$1 AND activo=1',[username])).rows[0];
      assert.ok(user,username);assert.equal(user.rol,role);
      assert.ok(timingSafeEqual(scryptSync(password,user.sal_credencial,64),user.hash_credencial),username);
    }
  } finally {await db.end();}
});

function snapshot() {
  const estudiantes=[1,2,3,4].map(id=>({id_estudiante:990000+id,codigo_estudiante:'QA-'+id,edad_anios:19,sexo_codificado:'F',facultad:'ANTES',carrera:'QA',ciclo_academico:1}));
  return {
    _captured_at:'2026-10-15T18:00:00-05:00',estudiantes,
    programas:[{id_programa:990001,codigo_programa:'QA-PROG',nombre_programa:'QA',periodo_academico:'2026-II',fecha_inicio:'2026-10-01',fecha_cierre:'2026-10-30',estado_programa:'ACTIVO',codigo_intervencion:'P-01',nombre_intervencion:'Respiración'}],
    cat_practicas:[{id_practica:1,codigo_practica:'P-01',nombre_practica:'Respiración'}],programa_practicas:[{id_programa:990001,id_practica:1}],
    cat_instrumentos:[{id_instrumento:1,codigo_instrumento:'PSS-10',version_instrumento:'BASE',nombre_instrumento:'PSS',puntaje_minimo:0,puntaje_maximo:40,requiere_evento_indice:0}],
    instrumento_versiones:[1,2].map(id=>({id_version_instrumento:id,id_instrumento:1,numero_version:'QA-V'+id,idioma:'es',estado_contenido:'PUBLICADO'})),
    cat_categorias_evento_indice:[],eventos_indice:[],
    asignaciones:estudiantes.map((e,i)=>({id_asignacion:e.id_estudiante,id_estudiante:e.id_estudiante,id_programa:990001,fecha_inscripcion:'2026-10-01',fecha_retiro:i===0?'2026-10-14':null})),
    historial_estados_asignacion:[{id_historial_asignacion:1,id_asignacion:990003,estado_nuevo:'RETIRADO',fecha_efectiva:'2026-10-03',estado_registro:'VIGENTE'},{id_historial_asignacion:2,id_asignacion:990003,estado_nuevo:'ACTIVO',fecha_efectiva:'2026-10-10',estado_registro:'VIGENTE'}],
    sesiones:['01','05','09','12','20'].map((d,i)=>({id_sesion:i+1,id_programa:990001,numero_sesion:i+1,fecha_sesion:'2026-10-'+d,estado_sesion:'REALIZADA'})),
    historial_estados_sesion:[],historial_asistencias:[],
    asistencias:[{id_asignacion:990002,id_sesion:4,estado_asistencia:'ASISTIO',minutos_asistidos:45}],
    oportunidades_evaluacion:['INICIAL','FINAL'].map((momento,i)=>({id_oportunidad:i+1,id_asignacion:990002,id_estudiante:990002,id_programa:990001,id_instrumento:1,codigo_instrumento:'PSS-10',id_version_instrumento:1,id_evento_indice:null,momento,aplicable:1,fecha_ventana_inicio:i?'2026-10-10':'2026-10-01',fecha_ventana_fin:i?'2026-10-15':'2026-10-05',fecha_prevista:i?'2026-10-10':'2026-10-05'})),
    resultados_evaluacion:[{id_resultado:1,id_oportunidad:1,puntaje_total:20,numero_version:1,fecha_realizacion:'2026-10-01',en_ventana:1,es_vigente:1,estado_validez:'VALIDO',vigente_desde:'2026-10-01T10:00:00-05:00'}, {id_resultado:2,id_oportunidad:2,puntaje_total:14,numero_version:1,fecha_realizacion:'2026-10-12',en_ventana:1,es_vigente:1,estado_validez:'VALIDO',vigente_desde:'2026-10-12T10:00:00-05:00'}],
  };
}
test('db canónico: exigibles, retiros, pares, SCD2, recarga, roles y fallo atómico', {skip:process.env.RUN_DB_CANONICAL_TEST!=='1'},async()=>{
  for(const prefix of ['OLTP','DM']) assert.match(process.env[prefix+'_PG_DATABASE']||'',/_test_/, 'Se exigen bases de prueba');
  const dm=pool('DM');
  const run=async(s,cut='2026-10-15')=>{
    const c=await dm.connect();
    try {
      await c.query('BEGIN');await c.query('SET LOCAL ROLE mmet_dm_app');
      const id=(await c.query('SELECT dm.ejecutar_etl($1::date,$2::jsonb) id',[cut,JSON.stringify(s)])).rows[0].id;
      const log=(await c.query('SELECT * FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1',[id])).rows[0];
      await c.query('COMMIT');return log;
    } catch(e) {await c.query('ROLLBACK');throw e;}finally{c.release();}
  };
  const pairs=async(cut='2026-10-15')=>(await dm.query('SELECT count(*)::INT n FROM dm.hechoresultadosevaluacion WHERE sk_tiempo_corte=to_char($1::date,\'YYYYMMDD\')::INT',[cut])).rows[0].n;
  try {
    const s=snapshot();let log=await run(s);assert.equal(log.estado,'EXITOSO',log.mensaje);
    const rows=(await dm.query('SELECT id_asignacion,sesionesexigibles,h.esevaluable,continua,codigo_estado FROM dm.hechocontinuidad h JOIN dm.dimestadocontinuidad e USING(sk_estado_continuidad) WHERE sk_tiempo_corte=20261015 ORDER BY id_asignacion')).rows;
    assert.equal(rows.length,4);assert.equal(rows[0].codigo_estado,'RETIRADO');assert.equal(rows[0].esevaluable,1);assert.equal(rows[0].continua,0);
    assert.equal(rows[1].sesionesexigibles,4,'Incluye faltas anteriores a primera asistencia');
    assert.equal(rows[2].sesionesexigibles,2,'Excluye sesiones del intervalo retirado');assert.equal(rows[2].esevaluable,0);
    assert.equal(rows[3].codigo_estado,'ABANDONO','Sin primera asistencia también es evaluable');assert.equal(rows[3].esevaluable,1);
    assert.equal(await pairs(),1);
    log=await run(s);assert.equal(log.estado,'EXITOSO',log.mensaje);assert.equal(await pairs(),1);
    const mismatch=structuredClone(s);mismatch.oportunidades_evaluacion[1].id_version_instrumento=2;
    assert.equal((await run(mismatch)).estado,'EXITOSO');assert.equal(await pairs(),0,'Versión incompatible retira par obsoleto');
    const late=structuredClone(s);late.resultados_evaluacion[1].en_ventana=0;
    assert.equal((await run(late)).estado,'EXITOSO');assert.equal(await pairs(),0,'Tardía no forma par');
    const invalid=structuredClone(s);invalid.resultados_evaluacion[1].es_vigente=0;invalid.resultados_evaluacion[1].estado_validez='ANULADO';invalid.resultados_evaluacion[1].vigente_hasta='2026-10-15T10:00:00-05:00';
    assert.equal((await run(invalid)).estado,'EXITOSO');assert.equal(await pairs(),0,'Resultado invalidado elimina su par del corte');
    await run(s);assert.equal(await pairs(),1);
    const before=(await dm.query('SELECT count(*)::INT n FROM dm.hechocontinuidad')).rows[0].n;
    const bad=structuredClone(s);delete bad.sesiones;
    log=await run(bad);assert.equal(log.estado,'ERROR');assert.equal((await dm.query('SELECT count(*)::INT n FROM dm.hechocontinuidad')).rows[0].n,before);
    const changed=structuredClone(s);changed._captured_at='2026-10-20T18:00:00-05:00';changed.estudiantes.forEach(e=>{e.facultad='DESPUES';e.ciclo_academico=2;});
    log=await run(changed,'2026-10-20');assert.equal(log.estado,'EXITOSO',log.mensaje);
    assert.equal((await dm.query("SELECT count(*)::INT n FROM dm.dimestudiante WHERE id_estudiante=990002")).rows[0].n,2);
    assert.equal((await dm.query('SELECT e.facultad FROM dm.hechocontinuidad h JOIN dm.dimestudiante e USING(sk_estudiante) WHERE h.id_asignacion=990002 AND h.sk_tiempo_corte=20261015')).rows[0].facultad,'ANTES');
    log=await run(changed,'2026-10-15');assert.equal(log.estado,'EXITOSO',log.mensaje);
    assert.equal((await dm.query('SELECT e.facultad FROM dm.hechocontinuidad h JOIN dm.dimestudiante e USING(sk_estudiante) WHERE h.id_asignacion=990002 AND h.sk_tiempo_corte=20261015')).rows[0].facultad,'ANTES');
    await verify('OLTP');await verify('DM');
  }finally{await dm.end();}
});
module.exports={snapshot};

test('rol OLTP: la BD impide inscripciones superpuestas incluso sin pasar por el backend', {skip:process.env.RUN_DB_CANONICAL_TEST!=='1'},async()=>{
  assert.match(process.env.OLTP_PG_DATABASE||'',/_test_/);
  const db=pool('OLTP');const clients=[];
  try {
    const tag='QA-ROLE-'+Date.now();
    const student=(await db.query("INSERT INTO dbo.estudiantes(codigo_estudiante,nombres,apellidos,correo_institucional,edad_anios,sexo_codificado,facultad,carrera,ciclo_academico) VALUES($1,'Prueba','Rol',$2,20,'F','Prueba','Prueba',1) RETURNING id_estudiante",[tag,tag+'@example.invalid'])).rows[0].id_estudiante;
    const programs=[];
    for(let i=0;i<2;i++) {
      const c=await db.connect();
      try {
        await c.query('BEGIN');await c.query('SET LOCAL ROLE mmet_oltp_app');
        const id=(await c.query("INSERT INTO dbo.programas(codigo_programa,nombre_programa,periodo_academico,fecha_inicio,fecha_cierre,ventana_inicial_inicio,ventana_inicial_fin,ventana_final_inicio,ventana_final_fin) VALUES($1,'Prueba rol','2031-I','2031-01-01','2031-02-01','2031-01-01','2031-01-10','2031-01-20','2031-02-01') RETURNING id_programa",['QA-ROL-'+Date.now()+'-'+i])).rows[0].id_programa;
        await c.query('INSERT INTO dbo.programa_practicas VALUES($1,1)',[id]);await c.query('COMMIT');programs.push(id);
      }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    }
    for(const id of programs) {
      const c=await db.connect();clients.push(c);await c.query('BEGIN');await c.query('SET LOCAL ROLE mmet_oltp_app');
      await c.query("INSERT INTO dbo.asignaciones(id_estudiante,id_programa,fecha_inscripcion) VALUES($1,$2,'2031-01-01')",[student,id]);
    }
    const result=await Promise.allSettled(clients.map(c=>c.query('COMMIT')));
    assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(result.filter(r=>r.status==='rejected'&&r.reason.code==='23514').length,1);
  }finally{for(const c of clients){await c.query('ROLLBACK').catch(()=>{});c.release();}await db.end();}
});
