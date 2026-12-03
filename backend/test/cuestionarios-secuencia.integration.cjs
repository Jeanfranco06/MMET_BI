const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
require('reflect-metadata');
const { pool } = require('../scripts/connection.cjs');
const { bindParameters } = require('../dist/database/database.service');
const { CuestionariosService } = require('../dist/cuestionarios/cuestionarios.service');

test('PostgreSQL: secuencia real por inscripción/instrumento/evento; todo se revierte', {
  skip: process.env.RUN_SEQUENCE_INTEGRATION !== '1',
}, async () => {
  assert.match(process.env.OLTP_PG_DATABASE||'', /_test_/, 'Requiere base de prueba explícita');
  const raw = pool('OLTP');
  const client = await raw.connect();
  const code = `SEQ-${randomUUID()}`;
  try {
    await client.query('BEGIN');
    let pending = Promise.resolve();
    const query = (sql, params) => {
      const result = pending.then(() => client.query(bindParameters(sql, params)));
      pending = result.catch(() => {});
      return result.then(r => r.rows);
    };
    // Cada envío usa un savepoint: ningún COMMIT del servicio puede publicar los datos de prueba.
    const db = { query, async beginTransaction() {
      await client.query('SAVEPOINT sequence_submit');
      return { client, request() {
        const params = {};
        return { input(k, v) { params[k] = v; return this; }, async query(sql) {
          const r = await client.query(bindParameters(sql, params));
          return { recordset: r.rows, rowsAffected: [r.rowCount] };
        } };
      }, async commit() { await client.query('RELEASE SAVEPOINT sequence_submit'); },
      async rollback() { await client.query('ROLLBACK TO SAVEPOINT sequence_submit'); } };
    } };
    const service = new CuestionariosService(db);
    const actor = (await client.query('SELECT id_usuario FROM dbo.usuarios_sistema LIMIT 1')).rows[0].id_usuario;
    const student = (await client.query(`INSERT INTO dbo.estudiantes(codigo_estudiante,nombres,apellidos,correo_institucional,
      edad_anios,sexo_codificado,facultad,carrera,ciclo_academico)
      VALUES($1,'Prueba','Secuencia',$2,20,'NO_ESPECIFICA','Prueba','Prueba',1) RETURNING id_estudiante`,
      [code, `${code}@example.test`])).rows[0].id_estudiante;
    const programs = [];
    for (const n of [1, 2]) programs.push((await client.query(`INSERT INTO dbo.programas(codigo_programa,nombre_programa,
      periodo_academico,fecha_inicio,fecha_cierre,ventana_inicial_inicio,ventana_inicial_fin,ventana_final_inicio,ventana_final_fin)
      SELECT $1,'Prueba secuencia',periodo_academico,fecha_inicio,fecha_cierre,
        ventana_inicial_inicio,ventana_inicial_fin,ventana_final_inicio,ventana_final_fin
      FROM dbo.programas WHERE ventana_final_inicio<=CURRENT_DATE ORDER BY id_programa LIMIT 1 RETURNING *`,
      [code.slice(0, 35) + '-' + n])).rows[0]);
    for (const p of programs) await client.query('INSERT INTO dbo.programa_practicas(id_programa,id_practica) VALUES($1,1)', [p.id_programa]);
    const versions = Object.fromEntries((await client.query(`SELECT DISTINCT ON(i.codigo_instrumento)
      i.codigo_instrumento,i.id_instrumento,v.id_version_instrumento FROM dbo.instrumento_versiones v
      JOIN dbo.cat_instrumentos i USING(id_instrumento) WHERE v.estado_contenido='PUBLICADO'
      ORDER BY i.codigo_instrumento,v.id_version_instrumento DESC`)).rows.map(r => [r.codigo_instrumento, r]));
    const assignments = [];
    for (const p of programs) assignments.push((await client.query(`INSERT INTO dbo.asignaciones(id_estudiante,id_programa,fecha_inscripcion)
      VALUES($1,$2,$3) RETURNING id_asignacion`, [student, p.id_programa, p.fecha_inicio])).rows[0].id_asignacion);
    async function event(n) {
      return (await client.query(`INSERT INTO dbo.eventos_indice(id_estudiante,id_categoria_evento,codigo_evento_local)
        VALUES($1,1,$2) RETURNING id_evento_indice`, [student, `SEQ-${n}`])).rows[0].id_evento_indice;
    }
    async function pair(index, instrument, eventId = null, legacy = false, missing = false) {
      const p = programs[index], v = versions[instrument], result = {};
      for (const moment of missing ? ['FINAL'] : ['INICIAL', 'FINAL']) {
        const prefix = moment === 'INICIAL' ? 'inicial' : 'final';
        result[moment] = (await client.query(`INSERT INTO dbo.oportunidades_evaluacion(id_asignacion,id_estudiante,id_programa,
          id_instrumento,codigo_instrumento,id_evento_indice,momento,fecha_ventana_inicio,fecha_ventana_fin,fecha_prevista,id_version_instrumento)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$8,$10) RETURNING id_oportunidad`,
          [assignments[index], student, p.id_programa, v.id_instrumento, instrument, eventId, moment,
            p[`ventana_${prefix}_inicio`], p[`ventana_${prefix}_fin`], legacy && moment === 'INICIAL' ? null : v.id_version_instrumento])).rows[0].id_oportunidad;
      }
      return result;
    }
    const a = await pair(0, 'PSS-10'), b = await pair(1, 'PSS-10');
    const pclA = await pair(0, 'PCL-5', await event(1));
    const pclB = await pair(0, 'PCL-5', await event(2));
    const legacy = await pair(0, 'PCL-5', await event(3), true);
    const missing = await pair(0, 'PCL-5', await event(4), false, true);
    const send = async id => {
      const f = await service.get(student, id);
      return service.submit(student, actor, id, { respuestas: f.items.map(i => ({ numero_item: i.numero_item, valor: 2 })) });
    };
    const blocked = id => assert.rejects(() => service.get(student, id), /inicial/);
    await blocked(a.FINAL);
    await service.saveDraft(student, a.INICIAL, [{ numero_item: 1, valor: 2 }]);
    await blocked(a.FINAL);
    await assert.rejects(() => service.saveDraft(student, a.FINAL, []), /inicial/);
    await assert.rejects(() => service.submit(student, actor, a.FINAL, { respuestas: [] }), /inicial/);
    await send(b.INICIAL);
    await blocked(a.FINAL); // Otra inscripción no sirve.
    await send(a.INICIAL);
    await blocked(pclA.FINAL); // Otro instrumento no sirve.
    await send(pclA.INICIAL);
    await blocked(pclB.FINAL); // Otro evento no sirve.
    await blocked(missing.FINAL);
    await send(a.FINAL);
    await send(pclA.FINAL);
    const legacyOp = (await client.query('SELECT * FROM dbo.oportunidades_evaluacion WHERE id_oportunidad=$1', [legacy.INICIAL])).rows[0];
    await client.query(`INSERT INTO dbo.resultados_evaluacion(id_oportunidad,codigo_instrumento,numero_version,puntaje_total,
      fecha_realizacion,en_ventana,id_usuario_registro) VALUES($1,'PCL-5',1,20,CURRENT_DATE,
      CASE WHEN CURRENT_DATE BETWEEN $2::date AND $3::date THEN 1 ELSE 0 END,$4)`,
      [legacy.INICIAL, legacyOp.fecha_ventana_inicio, legacyOp.fecha_ventana_fin, actor]);
    assert.equal((await service.get(student, legacy.FINAL)).oportunidad.inicial_historica, true);
    const list = await service.list(student);
    assert.equal(list.length, 11);
    assert.equal(list.find(o => o.id_oportunidad === legacy.INICIAL).estado, 'COMPLETADA');
    assert.equal(list.find(o => o.id_oportunidad === legacy.INICIAL).numero_version, null);
    assert.equal(list.find(o => o.id_oportunidad === a.FINAL).estado, 'COMPLETADA');
    await client.query('ROLLBACK');
    assert.equal((await client.query('SELECT count(*)::int n FROM dbo.estudiantes WHERE codigo_estudiante=$1', [code])).rows[0].n, 0);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await raw.end();
  }
});
