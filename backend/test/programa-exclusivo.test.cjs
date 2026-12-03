const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { OperacionService } = require('../dist/operacion/operacion.service');

test('una inscripción incompatible devuelve 409, revierte y no genera inscripción ni PSS-10', async () => {
  const calls = [];
  let rollback = false;
  const db = {
    async query(sql) {
      if (sql.includes('FROM dbo.estudiantes')) return [{ codigo_estudiante: 'QA' }];
      if (sql.includes('FROM dbo.programas')) return [{ codigo_programa: 'NUEVO', estado_programa: 'PLANIFICADO' }];
      return [];
    },
    async beginTransaction() {
      return {
        client: { async query(sql) {
          if (sql.includes('pg_advisory_xact_lock')) { calls.push('lock'); return { rows: [] }; }
          if (sql.includes('SELECT * FROM dbo.programas')) { calls.push('programa'); return { rows: [{ estado_programa: 'PLANIFICADO' }] }; }
          calls.push('conflicto'); return { rows: [{ codigo_programa: 'ANTERIOR', fecha_conflicto: '2026-12-10' }] };
        } },
        request() { assert.fail('No debe insertar inscripción ni oportunidades'); },
        async commit() { assert.fail('No debe confirmar'); },
        async rollback() { rollback = true; },
      };
    },
  };
  await assert.rejects(() => new OperacionService(db, {}).crearAsignacion({ id_estudiante: 1, id_programa: 2, fecha_inscripcion: '2026-12-10' }),
    err => err.getStatus() === 409 && err.message.includes('ANTERIOR'));
  assert.deepEqual(calls, ['lock', 'programa', 'conflicto']);
  assert.equal(rollback, true);
});
