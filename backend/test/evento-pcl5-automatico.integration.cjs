const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
require('reflect-metadata');
const { pool } = require('../scripts/connection.cjs');
const { bindParameters } = require('../dist/database/database.service');
const { OperacionService } = require('../dist/operacion/operacion.service');

test('PostgreSQL: inscripción genera PSS-10; evento genera PCL-5 atómico, sin datos residuales', {
  skip: process.env.RUN_EVENT_PCL5_INTEGRATION !== '1',
}, async () => {
  const raw = pool('OLTP'), client = await raw.connect();
  const code = 'EVQA-' + randomUUID().slice(0, 22);
  try {
    await client.query('BEGIN');
    let pending = Promise.resolve(), savepoint = 0;
    const query = (sql, params) => {
      const run = pending.then(() => client.query(bindParameters(sql, params)));
      pending = run.catch(() => {});
      return run.then(r => r.rows);
    };
    const db = { query, async beginTransaction() {
      const name = 'event_test_' + (++savepoint);
      await client.query('SAVEPOINT ' + name);
      return { client, request() {
        const params = {};
        return { input(k, v) { params[k] = v; }, async query(sql) {
          const r = await client.query(bindParameters(sql, params));
          return { recordset: r.rows, rowsAffected: [r.rowCount] };
        } };
      }, async commit() { await client.query('RELEASE SAVEPOINT ' + name); },
      async rollback() { await client.query('ROLLBACK TO SAVEPOINT ' + name); await client.query('RELEASE SAVEPOINT ' + name); } };
    } };
    const ops = new OperacionService(db, {});
    const student = (await client.query(`INSERT INTO dbo.estudiantes(codigo_estudiante,nombres,apellidos,correo_institucional,
      edad_anios,sexo_codificado,facultad,carrera,ciclo_academico)
      VALUES($1,'Prueba','Automática',$2,20,'F','Prueba','Prueba',1) RETURNING id_estudiante`, [code, code + '@example.test'])).rows[0].id_estudiante;
    const program = (await client.query(`INSERT INTO dbo.programas(codigo_programa,nombre_programa,periodo_academico,
      fecha_inicio,fecha_cierre,ventana_inicial_inicio,ventana_inicial_fin,ventana_final_inicio,ventana_final_fin)
      VALUES($1,'Prueba evento automático','2026-II','2026-11-01','2026-12-31',
        '2026-11-01','2026-11-15','2026-12-01','2026-12-31') RETURNING id_programa`, [code])).rows[0].id_programa;
    await client.query('INSERT INTO dbo.programa_practicas(id_programa,id_practica) VALUES($1,1)', [program]);
    await assert.rejects(() => ops.crearEventoIndice({ id_estudiante: student, id_categoria_evento: 1 }), /Primero inscriba/);
    assert.equal((await client.query('SELECT count(*)::int n FROM dbo.eventos_indice WHERE id_estudiante=$1', [student])).rows[0].n, 0);
    const enrolled = await ops.crearAsignacion({ id_estudiante: student, id_programa: program, fecha_inscripcion: '2026-11-01' });
    const assignment = enrolled.asignacion.id_asignacion;
    assert.equal(enrolled.oportunidades_generadas, 2);
    const makeProgram = async (suffix, inicio, fin) => {
      const id = (await client.query(`INSERT INTO dbo.programas(codigo_programa,nombre_programa,periodo_academico,
        fecha_inicio,fecha_cierre,ventana_inicial_inicio,ventana_inicial_fin,ventana_final_inicio,ventana_final_fin)
        VALUES($1,'Prueba exclusividad','2026-II',$2,$3,$2,$2,$3,$3) RETURNING id_programa`, [code + suffix, inicio, fin])).rows[0].id_programa;
      await client.query('INSERT INTO dbo.programa_practicas(id_programa,id_practica) VALUES($1,1)', [id]);
      return id;
    };
    const overlap = await makeProgram('-O', '2026-12-31', '2027-01-15');
    await assert.rejects(() => ops.crearAsignacion({ id_estudiante: student, id_programa: overlap, fecha_inscripcion: '2026-12-31' }), err => err.getStatus() === 409 && /un programa a la vez/.test(err.message));
    assert.equal((await client.query('SELECT count(*)::int n FROM dbo.asignaciones WHERE id_estudiante=$1', [student])).rows[0].n, 1);
    // Dos programas planificados pueden reservarse si sus períodos no se cruzan.
    const next = await makeProgram('-N', '2027-01-01', '2027-01-15');
    assert.equal((await ops.crearAsignacion({ id_estudiante: student, id_programa: next, fecha_inscripcion: '2027-01-01' })).oportunidades_generadas, 2);
    assert.deepEqual((await client.query('SELECT codigo_instrumento,momento FROM dbo.oportunidades_evaluacion WHERE id_asignacion=$1 ORDER BY momento', [assignment])).rows,
      [{ codigo_instrumento: 'PSS-10', momento: 'FINAL' }, { codigo_instrumento: 'PSS-10', momento: 'INICIAL' }]);
    const dto = { id_estudiante: student, id_asignacion: assignment, id_categoria_evento: 1, anio_ocurrencia_aprox: 2025 };
    await assert.rejects(() => ops.crearEventoIndice({ ...dto, id_estudiante: Number(student) + 99999 }), /no pertenece/);
    const first = await ops.crearEventoIndice(dto);
    assert.equal(first.oportunidades_generadas, 2);
    assert.equal(first.evento.codigo_evento_local, 'EVT-01');
    const opportunities = (await client.query(`SELECT id_programa,id_estudiante,id_evento_indice,momento,id_version_instrumento,
      to_char(fecha_ventana_inicio,'YYYY-MM-DD') AS inicio FROM dbo.oportunidades_evaluacion WHERE id_evento_indice=$1 ORDER BY momento`, [first.evento.id_evento_indice])).rows;
    assert.equal(opportunities.length, 2);
    assert(opportunities.every(op => op.id_programa === program && op.id_estudiante === student && op.id_version_instrumento != null));
    assert.equal(opportunities[0].id_version_instrumento, opportunities[1].id_version_instrumento);
    assert.equal(opportunities[0].inicio, '2026-12-01');
    assert.equal(opportunities[1].inicio, '2026-11-01');
    await assert.rejects(() => ops.asignarOportunidadesPcl5({ id_asignacion: assignment, id_evento_indice: first.evento.id_evento_indice }), /Ya existen/);
    const second = await ops.crearEventoIndice(dto);
    assert.equal(second.evento.codigo_evento_local, 'EVT-02');
    // El esquema permite ventanas contiguas; la regla PCL-5 las rechaza después de insertar el evento.
    const badProgram = (await client.query(`INSERT INTO dbo.programas(codigo_programa,nombre_programa,periodo_academico,
      fecha_inicio,fecha_cierre,ventana_inicial_inicio,ventana_inicial_fin,ventana_final_inicio,ventana_final_fin)
      VALUES($1,'Ventanas contiguas','2027-I','2027-02-01','2027-03-31',
        '2027-02-01','2027-03-01','2027-03-01','2027-03-31') RETURNING id_programa`, [code + '-B'])).rows[0].id_programa;
    await client.query('INSERT INTO dbo.programa_practicas(id_programa,id_practica) VALUES($1,1)', [badProgram]);
    const badAssignment = (await ops.crearAsignacion({ id_estudiante: student, id_programa: badProgram, fecha_inscripcion: '2027-02-01' })).asignacion.id_asignacion;
    await assert.rejects(() => ops.crearEventoIndice({ ...dto, id_asignacion: badAssignment }), /debe finalizar antes/);
    assert.equal((await client.query('SELECT count(*)::int n FROM dbo.eventos_indice WHERE id_estudiante=$1', [student])).rows[0].n, 2);
    assert.equal((await client.query('SELECT count(*)::int n FROM dbo.oportunidades_evaluacion WHERE id_asignacion=$1', [assignment])).rows[0].n, 6);
    await client.query("UPDATE dbo.asignaciones SET estado_asignacion='RETIRADO',fecha_retiro='2026-11-20' WHERE id_asignacion=$1", [assignment]);
    // El historial de inscripción tiene prioridad; verifica también el retiro efectivo usado por el servicio.
    await client.query(`INSERT INTO dbo.historial_estados_asignacion(id_asignacion,estado_anterior,estado_nuevo,fecha_efectiva,motivo_codigo)
      VALUES($1,'INSCRITO','RETIRADO','2026-11-20','PRUEBA')`, [assignment]);
    await assert.rejects(() => ops.crearEventoIndice(dto), /retirada/);
    // El retiro libera desde su fecha efectiva; una reincorporación futura también reserva cupo.
    const replacement = await makeProgram('-R', '2026-11-20', '2026-12-31');
    const repl = (await ops.crearAsignacion({ id_estudiante: student, id_programa: replacement, fecha_inscripcion: '2026-11-20' })).asignacion.id_asignacion;
    await assert.rejects(() => ops.reincorporarAsignacion(assignment, { fecha_reincorporacion: '2026-12-10', motivo: 'Prueba de conflicto' }), err => err.getStatus() === 409);
    await client.query("UPDATE dbo.asignaciones SET estado_asignacion='RETIRADO',fecha_retiro='2026-12-05' WHERE id_asignacion=$1", [repl]);
    await client.query(`INSERT INTO dbo.historial_estados_asignacion(id_asignacion,estado_anterior,estado_nuevo,fecha_efectiva,motivo_codigo)
      VALUES($1,'INSCRITO','RETIRADO','2026-12-05','PRUEBA')`, [repl]);
    assert.equal((await ops.reincorporarAsignacion(assignment, { fecha_reincorporacion: '2026-12-10', motivo: 'Prueba sin conflicto' })).programada, true);
    const reserved = await makeProgram('-F', '2026-12-06', '2026-12-20');
    await assert.rejects(() => ops.crearAsignacion({ id_estudiante: student, id_programa: reserved, fecha_inscripcion: '2026-12-06' }), /un programa a la vez/);
    await client.query('ROLLBACK');
    assert.equal((await client.query('SELECT count(*)::int n FROM dbo.estudiantes WHERE codigo_estudiante=$1', [code])).rows[0].n, 0);
  } finally {
    await client.query('ROLLBACK'); client.release(); await raw.end();
  }
});
