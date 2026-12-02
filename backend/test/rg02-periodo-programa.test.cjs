const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../scripts/connection.cjs');

test('A21: vw_HechoEfectividadIntervencion usa p.periodo_academico (DimPrograma) y no t.semestre_academico', async () => {
  const dm = pool('DM');
  try {
    const r = await dm.query(`
      SELECT pg_get_viewdef('dm.vw_HechoEfectividadIntervencion'::regclass, true) AS viewdef
    `);
    const def = r.rows[0].viewdef;
    assert.ok(def.includes('p.periodo_academico'));
    assert.ok(!def.includes('t.semestre_academico'));
  } finally {
    await dm.end();
  }
});
