const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { pool } = require('../scripts/connection.cjs');
require('reflect-metadata');
const { ConfigService } = require('@nestjs/config');
const { DatabaseService } = require('../dist/database/database.service');
const { CuestionariosService } = require('../dist/cuestionarios/cuestionarios.service');
const { AuthService } = require('../dist/auth/auth.service');
const { EtlService } = require('../dist/database/etl.service');
const { OperacionService } = require('../dist/operacion/operacion.service');

test('contenido 20261130: migración, portal, correcciones y pares del DM', {
  skip: process.env.RUN_FORM_MIGRATION_INTEGRATION !== '1',
}, async t => {
  for (const key of ['OLTP_PG_DATABASE', 'DM_PG_DATABASE']) assert.match(process.env[key] || '', /test/i);
  const raw = pool('OLTP');
  const db = new DatabaseService(new ConfigService());
  await db.onModuleInit();
  try {
    const forms = new CuestionariosService(db);
    const etl = new EtlService(db);
    const auth = new AuthService(db, new ConfigService());
    await auth.onModuleInit();
    const actor = (await raw.query('SELECT id_usuario FROM dbo.usuarios_sistema LIMIT 1')).rows[0].id_usuario;
    const student = (await raw.query('SELECT id_estudiante FROM dbo.estudiantes ORDER BY id_estudiante LIMIT 1')).rows[0].id_estudiante;
    const suffix = randomBytes(5).toString('hex');
    let index = 0;
    const old = Object.fromEntries((await raw.query(`SELECT i.codigo_instrumento,v.id_version_instrumento,i.id_instrumento
      FROM dbo.instrumento_versiones v JOIN dbo.cat_instrumentos i USING(id_instrumento)
      WHERE v.numero_version IN ('PSS10-ES-2026','VA-2023-08-29')`)).rows.map(r => [r.codigo_instrumento,r]));
    async function pair(code, shared, event) {
      let base = shared;
      if (!base) {
        const {ProgramasService}=require('../dist/operacion/programas.service');
        const program=(await new ProgramasService(db).save({codigo_programa:'FORM-'+suffix+'-'+(++index),nombre_programa:'Prueba contenido',periodo_academico:'2026-II',fecha_inicio:'2026-08-01',fecha_cierre:'2026-11-23',ventana_inicial_inicio:'2026-08-01',ventana_inicial_fin:'2026-08-15',ventana_final_inicio:'2026-11-01',ventana_final_fin:'2026-11-23',practicas:[1]})).id_programa;
        const assignment = (await raw.query(`INSERT INTO dbo.asignaciones(id_estudiante,id_programa,fecha_inscripcion)
          VALUES($1,$2,'2026-08-01') RETURNING id_asignacion`, [student,program])).rows[0].id_asignacion;
        base = { program, assignment };
      }
      if (code === 'PCL-5' && !event) event = (await raw.query(`INSERT INTO dbo.eventos_indice(id_estudiante,id_categoria_evento,codigo_evento_local)
        VALUES($1,1,$2) RETURNING id_evento_indice`, [student,'FORM-'+suffix+'-'+(++index)])).rows[0].id_evento_indice;
      const opportunities = (await raw.query(`INSERT INTO dbo.oportunidades_evaluacion(id_asignacion,id_estudiante,id_programa,id_instrumento,
        codigo_instrumento,id_evento_indice,momento,fecha_ventana_inicio,fecha_ventana_fin,fecha_prevista,id_version_instrumento)
        SELECT $1,$2,$3,$4,$5,$6,momento,inicio,fin,inicio,$7 FROM
        (VALUES('INICIAL',DATE '2026-08-01',DATE '2026-08-15'),('FINAL',DATE '2026-11-01',DATE '2026-11-23')) d(momento,inicio,fin)
        RETURNING id_oportunidad,momento`, [base.assignment,student,base.program,old[code].id_instrumento,code,event || null,old[code].id_version_instrumento])).rows;
      return { ...base, event, code, initial: opportunities.find(o=>o.momento==='INICIAL').id_oportunidad,
        final: opportunities.find(o=>o.momento==='FINAL').id_oportunidad };
    }
    async function send(p, final=false, value=2) {
      const id = final ? p.final : p.initial;
      const form = await forms.get(student,id);
      return forms.submit(student,actor,id,{ respuestas:form.items.map(i=>({numero_item:i.numero_item,valor:value})),
        fecha_realizacion: final ? '2026-11-10' : '2026-08-10' });
    }
    const clean = await pair('PSS-10');
    const draft = await pair('PSS-10');
    const started = await pair('PSS-10');
    const legacy = await pair('PSS-10');
    const pclStarted = await pair('PCL-5');
    const pclClean = await pair('PCL-5',pclStarted);
    await forms.saveDraft(student,draft.initial,[{numero_item:1,valor:3}]);
    await send(started);
    // Simula una importación histórica anterior a la validación inicial → final.
    await raw.query(`INSERT INTO dbo.resultados_evaluacion(id_oportunidad,codigo_instrumento,numero_version,puntaje_total,fecha_realizacion,en_ventana,id_usuario_registro)
      VALUES($1,'PSS-10',1,20,'2026-11-10',1,$2)`,[legacy.final,actor]);
    await raw.query('UPDATE dbo.oportunidades_evaluacion SET id_version_instrumento=NULL WHERE id_oportunidad=$1',[legacy.final]);
    await send(pclStarted);
    const sql = fs.readFileSync(path.resolve(__dirname,'../../sql_postgres/09_cuestionarios_textos_20261130.sql'),'utf8');
    const legacySql = fs.readFileSync(path.resolve(__dirname,'../../sql_postgres/10_cuestionarios_pendientes_legado.sql'),'utf8');
    const snapshot = async () => (await raw.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id_resultado) FROM dbo.resultados_evaluacion r) resultados,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id_resultado,id_item) FROM dbo.respuestas_evaluacion r) respuestas,
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY id_oportunidad) FROM dbo.respuestas_borrador b) borradores,
      (SELECT jsonb_agg(to_jsonb(i) ORDER BY id_item) FROM dbo.instrumento_items i WHERE id_version_instrumento IN ($1,$2)) contenido_anterior`,
      [old['PSS-10'].id_version_instrumento,old['PCL-5'].id_version_instrumento])).rows;
    const totals = async () => db.queryDm(`SELECT id_version_instrumento,sum(ParesValidos) n,sum(SumaInicial) inicial,sum(SumaFinal) final
      FROM dm.HechoResultadosEvaluacion WHERE sk_tiempo_corte=20261123 GROUP BY id_version_instrumento ORDER BY id_version_instrumento`);
    await etl.run('2026-11-23');
    const before = await snapshot(), dmBefore = await totals();
    await t.test('publica sin reescribir históricos, borradores ni pares existentes; reejecución idempotente', async()=>{
      await raw.query(sql);
      await raw.query(legacySql);
      assert.deepEqual(await snapshot(),before);
      const versions = (await raw.query(`SELECT id_version_instrumento FROM dbo.instrumento_versiones WHERE numero_version='MMET-ES-2026-11-30' ORDER BY id_version_instrumento`)).rows;
      assert.equal(versions.length,2);
      await raw.query(sql);
      await raw.query(legacySql);
      assert.deepEqual((await raw.query(`SELECT id_version_instrumento FROM dbo.instrumento_versiones WHERE numero_version='MMET-ES-2026-11-30' ORDER BY id_version_instrumento`)).rows,versions);
      await etl.run('2026-11-23');
      assert.deepEqual(await totals(),dmBefore);
    });
    await t.test('migra el par entero; conserva parejas iniciadas y separa eventos PCL-5', async()=>{
      const listed = await forms.list(student);
      for (const p of [clean,pclClean]) for (const id of [p.initial,p.final])
        assert.equal(listed.find(o=>o.id_oportunidad===Number(id)).numero_version,'MMET-ES-2026-11-30');
      for (const p of [draft,started,pclStarted])
        assert.equal(listed.find(o=>o.id_oportunidad===Number(p.final)).id_version_instrumento,Number(old[p.code].id_version_instrumento));
      await assert.rejects(()=>forms.get(student,draft.final), /Completa y envía/);
      assert.deepEqual((await forms.get(student,draft.initial)).respuestas,[{numero_item:1,valor:3}]);
      assert.equal((await forms.get(student,legacy.initial)).oportunidad.numero_version,'MMET-ES-2026-11-30');
      assert.equal((await raw.query('SELECT id_version_instrumento FROM dbo.oportunidades_evaluacion WHERE id_oportunidad=$1',[legacy.final])).rows[0].id_version_instrumento,null);
    });
    await t.test('portal sirve preguntas/opciones y puntuación de ambos instrumentos; corrige conservando la versión', async()=>{
      const pss = await forms.get(student,clean.initial), pcl = await forms.get(student,pclClean.initial);
      assert.equal(pss.items.length,10); assert.equal(pcl.items.length,20);
      assert.equal(pss.items[7].texto_item,'En el último mes, ¿con qué frecuencia ha sentido al control de todo?');
      assert.equal(pcl.items[19].texto_item,'Problemas para quedarse o permanecer dormido');
      assert.deepEqual(pss.opciones.map(o=>o.etiqueta),['Nunca','Casi nunca','De vez en cuando','A menudo','Muy a menudo']);
      assert.deepEqual(pcl.opciones.map(o=>o.etiqueta),['En absoluto','Un poco','Moderadamente','Bastante','Extremadamente']);
      assert.match(pcl.oportunidad.instrucciones,/mismo evento/);
      await assert.rejects(()=>forms.submit(student,actor,clean.initial,{respuestas:[{numero_item:1,valor:0}],fecha_realizacion:'2026-08-10'}));
      const low = pss.items.map(i=>({numero_item:i.numero_item,valor:[4,5,7,8].includes(i.numero_item)?4:0}));
      assert.equal((await forms.submit(student,actor,clean.initial,{respuestas:low,fecha_realizacion:'2026-08-10'})).puntaje_total,0);
      assert.equal((await forms.correct(actor,clean.initial,{respuestas:low.map(a=>({...a,valor:4-a.valor})),fecha_realizacion:'2026-08-10',motivo_correccion:'Prueba extremo de escala'})).puntaje_total,40);
      await send(clean,true,2);
      assert.equal((await send(pclClean,false,4)).puntaje_total,80);
      assert.equal((await send(pclClean,true,0)).puntaje_total,0);
      await etl.run('2026-11-23');
      const pairs = await db.queryDm(`SELECT id_asignacion,id_version_instrumento,SumaInicial,SumaFinal FROM dm.HechoResultadosEvaluacion
        WHERE sk_tiempo_corte=20261123 AND id_asignacion IN (@pss,@pcl)`,{pss:Number(clean.assignment),pcl:Number(pclClean.assignment)});
      assert.equal(pairs.length,2);
      assert(pairs.some(p=>p.sumainicial===40 && p.sumafinal===20));
      assert(pairs.some(p=>p.sumainicial===80 && p.sumafinal===0));
      // Una versión incompatible no debe producir un par, aunque ambos resultados sean válidos.
      await raw.query('UPDATE dbo.oportunidades_evaluacion SET id_version_instrumento=$1 WHERE id_oportunidad=$2',[old['PSS-10'].id_version_instrumento,clean.final]);
      await etl.run('2026-11-23');
      assert.equal((await db.queryDm('SELECT count(*) n FROM dm.HechoResultadosEvaluacion WHERE sk_tiempo_corte=20261123 AND id_asignacion=@id',{id:Number(clean.assignment)}))[0].n,0);
    });
    await t.test('nuevas inscripciones seleccionan el contenido nuevo y las versiones siguen siendo inmutables', async()=>{
      const ops = new OperacionService(db,etl);
      await raw.query("UPDATE dbo.programas SET estado_programa='ACTIVO' WHERE id_programa=$1",[clean.program]);
      const s = (await ops.crearEstudiante({codigo_estudiante:'FORM-'+suffix,nombres:'Prueba',apellidos:'Contenido',correo_institucional:suffix+'@example.invalid',edad_anios:20,sexo_codificado:'F',facultad_o_area:'Prueba',carrera:'Prueba',ciclo_academico:1})).estudiante;
      await ops.crearAsignacion({id_estudiante:s.id_estudiante,id_programa:Number(clean.program),fecha_inscripcion:'2026-08-01'});
      const list = await forms.list(s.id_estudiante);
      assert.equal(list.length,2); assert(list.every(o=>o.numero_version==='MMET-ES-2026-11-30'));
      const current = await forms.get(s.id_estudiante,list[0].id_oportunidad);
      await assert.rejects(()=>raw.query(`UPDATE dbo.instrumento_items SET texto_item='cambio' WHERE id_version_instrumento=$1`,[current.oportunidad.id_version_instrumento]),/inmutable/);
    });
  } finally { await Promise.all([raw.end(),db.onModuleDestroy()]); }
});
