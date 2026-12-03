const test=require('node:test'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
require('../scripts/connection.cjs');require('reflect-metadata');
const {ConfigService}=require('@nestjs/config');const {DatabaseService}=require('../dist/database/database.service');
const {ProgramasService}=require('../dist/operacion/programas.service');const {OperacionService}=require('../dist/operacion/operacion.service');
const {EtlService}=require('../dist/database/etl.service');const {CuestionariosService}=require('../dist/cuestionarios/cuestionarios.service');
const {AnalyticsService}=require('../dist/analytics/analytics.service');
test('Programas: composición, sesiones, concurrencia, evaluaciones y ETL',{skip:process.env.RUN_PROGRAMS_INTEGRATION!=='1'},async t=>{
 for(const key of ['OLTP_PG_DATABASE','DM_PG_DATABASE'])assert.match(process.env[key]||'',/test/i);
 const db=new DatabaseService(new ConfigService());await db.onModuleInit();
 try{const programs=new ProgramasService(db),etl=new EtlService(db),ops=new OperacionService(db,etl),forms=new CuestionariosService(db),analytics=new AnalyticsService(db);
 const suffix=randomBytes(5).toString('hex');let counter=0;
 const input=practicas=>({codigo_programa:'REL-'+suffix+'-'+(++counter),nombre_programa:'Prueba relaciones',periodo_academico:'2026-II',fecha_inicio:'2026-08-01',fecha_cierre:'2026-11-23',ventana_inicial_inicio:'2026-08-01',ventana_inicial_fin:'2026-08-15',ventana_final_inicio:'2026-11-01',ventana_final_fin:'2026-11-23',practicas});
 const techniques=await db.query('SELECT id_practica FROM dbo.cat_practicas ORDER BY id_practica');assert.equal(techniques.length,4);
 const ids=techniques.map(t=>t.id_practica);let single,mixed,student,assignment;
 await t.test('altas atómicas con una/dos/cuatro técnicas; no admite vacío, duplicados o códigos repetidos',async()=>{
  single=await programs.save(input([ids[0]]));mixed=await programs.save(input(ids.slice(0,2)));const four=await programs.save(input(ids));
  assert.equal(single.codigo_intervencion,'P-01');assert.equal(mixed.codigo_intervencion,'MIXTO');assert.equal(four.practicas.length,4);
  await assert.rejects(()=>programs.save(input([])));await assert.rejects(()=>programs.save(input([ids[0],ids[0]])));
  await assert.rejects(()=>programs.save({...input(ids),codigo_programa:single.codigo_programa}));
  const empty=await db.beginTransaction();try{const p=await empty.client.query(`INSERT INTO dbo.programas(codigo_programa,nombre_programa,periodo_academico,fecha_inicio,fecha_cierre,ventana_inicial_inicio,ventana_inicial_fin,ventana_final_inicio,ventana_final_fin) VALUES($1,'Sin técnicas','2026-II','2026-08-01','2026-11-23','2026-08-01','2026-08-15','2026-11-01','2026-11-23') RETURNING id_programa`,['EMPTY-'+suffix]);await assert.rejects(()=>empty.commit(),/al menos una técnica/);}finally{await empty.rollback();}
 });
 await t.test('sesión de una técnica autorizada; BD rechaza una ajena, duplicado y fecha fuera de programa',async()=>{
  const body={id_programa:mixed.id_programa,numero_sesion:1,id_practica_tecnica:ids[0],modalidad:'PRESENCIAL',duracion_programada_min:60,fecha_sesion:'2026-09-01',estado_sesion:'PROGRAMADA'};
  await ops.crearSesion(body);await assert.rejects(()=>ops.crearSesion(body));await assert.rejects(()=>ops.crearSesion({...body,numero_sesion:2,id_practica_tecnica:ids[2]}));
  await assert.rejects(()=>db.query(`INSERT INTO dbo.sesiones(id_programa,numero_sesion,id_practica_tecnica,modalidad,duracion_programada_min,fecha_sesion,fecha_hora_inicio) VALUES(@id,88,@tec,'PRESENCIAL',60,'2026-09-01','2026-09-01T09:00:00-05:00')`,{id:mixed.id_programa,tec:ids[2]}));
  await assert.rejects(()=>ops.crearSesion({...body,numero_sesion:3,fecha_sesion:'2027-01-01'}));
  const dto=input(ids.slice(0,2));dto.codigo_programa=single.codigo_programa;await programs.save(dto,single.id_programa);assert.equal((await programs.list()).find(p=>p.id_programa===single.id_programa).codigo_intervencion,'MIXTO');
 });
 await t.test('inscripción y sesiones fijan composición; no cambian ventanas ni clasifican por asistencia',async()=>{
  student=(await ops.crearEstudiante({codigo_estudiante:'REL-'+suffix,nombres:'Prueba',apellidos:'Relaciones',correo_institucional:suffix+'@example.invalid',edad_anios:20,sexo_codificado:'F',facultad:'Prueba',carrera:'Prueba',ciclo_academico:1})).estudiante;
  assignment=(await ops.crearAsignacion({id_estudiante:student.id_estudiante,id_programa:mixed.id_programa,fecha_inscripcion:'2026-08-01'})).asignacion;
  assert.equal((await forms.list(student.id_estudiante)).length,2);
  await assert.rejects(()=>programs.save({...input([ids[0]]),codigo_programa:mixed.codigo_programa},mixed.id_programa));
  await assert.rejects(()=>db.query("UPDATE dbo.programas SET ventana_final_fin='2026-11-22' WHERE id_programa=@id",{id:mixed.id_programa}));
  await assert.rejects(()=>db.query('DELETE FROM dbo.programa_practicas WHERE id_programa=@id',{id:mixed.id_programa}));
  await programs.state(mixed.id_programa,'ACTIVO');await assert.rejects(()=>programs.state(mixed.id_programa,'PLANIFICADO'));
  const other=await programs.save(input([ids[0]]));const session=(await ops.crearSesion({id_programa:other.id_programa,numero_sesion:1,id_practica_tecnica:ids[0],modalidad:'PRESENCIAL',duracion_programada_min:60,fecha_sesion:'2026-09-01',estado_sesion:'REALIZADA'})).sesion;
  await assert.rejects(()=>db.query("INSERT INTO dbo.asistencias(id_programa,id_asignacion,id_sesion,estado_asistencia) VALUES(@p,@a,@s,'ASISTIO')",{p:mixed.id_programa,a:assignment.id_asignacion,s:session.id_sesion}));
 });
 await t.test('la inscripción concurrente gana el bloqueo y la composición no puede cambiar después',async()=>{
  const concurrentStudent=(await ops.crearEstudiante({codigo_estudiante:'RACE-'+suffix,nombres:'Prueba',apellidos:'Concurrencia',correo_institucional:'race-'+suffix+'@example.invalid',edad_anios:20,sexo_codificado:'F',facultad:'Prueba',carrera:'Prueba',ciclo_academico:1})).estudiante;
  const p=await programs.save(input([ids[0]])),first=await db.beginTransaction(),second=await db.beginTransaction();
  try{await first.client.query("INSERT INTO dbo.asignaciones(id_programa,id_estudiante,fecha_inscripcion) VALUES($1,$2,'2026-08-01')",[p.id_programa,concurrentStudent.id_estudiante]);
   const waiting=second.client.query('INSERT INTO dbo.programa_practicas VALUES($1,$2)',[p.id_programa,ids[1]]);const rejection=assert.rejects(()=>waiting,/bloqueada/);
   await first.commit();await rejection;
  }finally{await first.rollback();await second.rollback();}
 });
 await t.test('un par mixto aporta exactamente una fila al DM; cuestionarios y corrección mantienen puntajes',async()=>{
  const actor=(await db.query('SELECT id_usuario FROM dbo.usuarios_sistema LIMIT 1'))[0].id_usuario;
  const list=await forms.list(student.id_estudiante);for(const op of list){const f=await forms.get(student.id_estudiante,op.id_oportunidad);const answers=f.items.map(i=>({numero_item:i.numero_item,valor:2}));await forms.saveDraft(student.id_estudiante,op.id_oportunidad,answers.slice(0,3));const r=await forms.submit(student.id_estudiante,actor,op.id_oportunidad,{respuestas:answers,fecha_realizacion:op.momento==='INICIAL'?'2026-08-10':'2026-11-10'});assert.equal(r.puntaje_total,20);await forms.correct(actor,op.id_oportunidad,{respuestas:answers,fecha_realizacion:op.momento==='INICIAL'?'2026-08-10':'2026-11-10',motivo_correccion:'Fecha histórica autorizada para el escenario de prueba'});}
  await etl.run(new Date().toLocaleDateString('en-CA',{timeZone:'America/Lima'}));const rows=await db.queryDm("SELECT count(*) n,sum(ParesValidos) pares FROM dm.HechoResultadosEvaluacion WHERE id_asignacion=@id AND sk_tiempo_corte=to_char((CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima')::date,'YYYYMMDD')::INT",{id:assignment.id_asignacion});assert.equal(rows[0].n,1);assert.equal(rows[0].pares,1);
  const impacts=await analytics.getImpactoIntervenciones({corte:'2026-11-23',instrumento:'PSS-10'});assert.equal(impacts.por_intervencion.length,5);
  for(const program of (await analytics.getFiltros('2026-11-23')).programas)assert(program.codigo_intervencion);
  assert.equal((await db.queryDm("SELECT count(*) n FROM information_schema.columns WHERE table_schema='dm' AND column_name IN ('tipo_practica','es_mixto')"))[0].n,0);
 });
 }finally{await db.onModuleDestroy();}
});
