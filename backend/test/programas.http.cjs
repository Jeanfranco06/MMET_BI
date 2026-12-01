const test=require('node:test'),assert=require('node:assert/strict');
const base=process.env.TEST_API_BASE||'http://localhost:4101/api';
async function login(username){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:process.env.TEST_API_PASSWORD})});assert.equal(r.status,201);
 const values=r.headers.getSetCookie().map(v=>v.split(';')[0]);const csrf=values.find(v=>v.startsWith('mmet_csrf=')).slice('mmet_csrf='.length);
 return {Cookie:values.join('; '),'x-csrf-token':decodeURIComponent(csrf),'Content-Type':'application/json'};}
test('HTTP programas: contrato, roles, CSRF y validaciones',{skip:process.env.RUN_PROGRAMS_HTTP!=='1'},async t=>{
 assert.match(base,/^http:\/\/(localhost|127\.0\.0\.1):4101\/api$/,'Solo servidor de validación local');
 let admin,readonly,student;const code='HTTP-'+Date.now();let program;
 const body={codigo_programa:code,nombre_programa:'Programa validación HTTP',periodo_academico:'2027-I',fecha_inicio:'2027-01-01',fecha_cierre:'2027-02-01',ventana_inicial_inicio:'2026-12-20',ventana_inicial_fin:'2027-01-01',ventana_final_inicio:'2027-02-01',ventana_final_fin:'2027-02-15',practicas:[1,2]};
 await t.test('acceso sin sesión 401, catálogo con cuatro técnicas reales',async()=>{
  assert.equal((await fetch(base+'/operacion/programas')).status,401);admin=await login(process.env.TEST_ADMIN_USER);readonly=await login(process.env.TEST_EVAL_USER);student=await login(process.env.TEST_STUDENT_USER);
  const r=await fetch(base+'/operacion/programas/catalogo',{headers:admin});assert.equal(r.status,200);const c=await r.json();assert.equal(c.practicas.length,4);assert(c.practicas.every(t=>t.codigo_practica!=='MIXTO'&&!('es_mixto'in t)));
 });
 await t.test('lectura de evaluación permitida, escritura denegada; estudiante sin acceso operativo',async()=>{
  assert.equal((await fetch(base+'/operacion/programas',{headers:readonly})).status,200);
  assert.equal((await fetch(base+'/operacion/programas',{method:'POST',headers:readonly,body:JSON.stringify(body)})).status,403);
  assert.equal((await fetch(base+'/operacion/programas',{headers:student})).status,403);
 });
 await t.test('sin CSRF 403; composición vacía o duplicada 400; creación y edición planificada correctas',async()=>{
  assert.equal((await fetch(base+'/operacion/programas',{method:'POST',headers:{Cookie:admin.Cookie,'Content-Type':'application/json'},body:JSON.stringify(body)})).status,403);
  for(const practicas of [[],[1,1],[999]])assert.equal((await fetch(base+'/operacion/programas',{method:'POST',headers:admin,body:JSON.stringify({...body,practicas})})).status,400);
  const r=await fetch(base+'/operacion/programas',{method:'POST',headers:admin,body:JSON.stringify(body)});assert.equal(r.status,201);program=await r.json();assert.equal(program.codigo_intervencion,'MIXTO');assert.equal(program.practicas.length,2);
  assert.equal((await fetch(base+'/operacion/programas',{method:'POST',headers:admin,body:JSON.stringify(body)})).status,409);
  const u=await fetch(base+'/operacion/programas/'+program.id_programa,{method:'PATCH',headers:admin,body:JSON.stringify({...body,practicas:[1,3]})});assert.equal(u.status,200);assert.deepEqual((await u.json()).practicas.map(p=>p.codigo_practica),['P-01','P-03']);
 });
 await t.test('activar bloquea composición y ventanas; contrato analítico rechaza parámetro obsoleto',async()=>{
  assert.equal((await fetch(base+`/operacion/programas/${program.id_programa}/estado`,{method:'POST',headers:admin,body:JSON.stringify({estado:'ACTIVO'})})).status,201);
  assert.equal((await fetch(base+`/operacion/programas/${program.id_programa}`,{method:'PATCH',headers:admin,body:JSON.stringify({...body,practicas:[1]})})).status,409);
  assert.equal((await fetch(base+'/analytics/continuidad?id_practica=1',{headers:admin})).status,400);
  const r=await fetch(base+'/analytics/filtros',{headers:admin});assert.equal(r.status,200);const c=await r.json();assert.equal(c.intervenciones.length,5);assert.equal(c.practicas.length,4);
 });
});
