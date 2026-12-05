// Ejecutar con el perfil operativo OCI. Usa un corte ya publicado.
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { parseEnv } = require('node:util');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { pool } = require('./connection.cjs');
const { EtlService } = require('../dist/database/etl.service');

const datasets = [
  ['hechocontinuidad', 'id_hecho_continuidad'],
  ['hechocumplimientoevaluaciones', 'id_hecho_cumplimiento'],
  ['hechoresultadosevaluacion', 'id_hecho_resultado'],
  ['resumensesionescorte', null],
  ['vw_hechoefectividadintervencion', null],
];

async function fingerprints(client, cut) {
  const result = {};
  for (const [table, id] of datasets) {
    result[table] = (await client.query(`
      SELECT count(*)::int AS filas,
             md5(string_agg(fila, '' ORDER BY fila COLLATE "C")) AS huella
      FROM (
        SELECT (to_jsonb(h) - ARRAY['id_ejecucion_etl', $2]::text[])::text AS fila
        FROM dm.${table} h
        JOIN dm.dimtiempo t ON t.sk_tiempo = h.sk_tiempo_corte
        WHERE t.fecha = $1::date
      ) datos
    `, [cut, id || 'id_ejecucion_etl'])).rows[0];
  }
  return result;
}

async function validate(cut, env) {
  assert.match(cut || '', /^\d{4}-\d{2}-\d{2}$/, 'Indique un corte publicado AAAA-MM-DD.');
  const source = pool('OLTP', env);
  const target = pool('DM', env);
  async function transaction(db, onCommit) {
    const client = await db.connect();
    let released = false;
    try {
      await client.query('BEGIN');
      const finish = async action => {
        if (released) return;
        try {
          await action();
        } finally {
          try { await client.query('ROLLBACK'); } finally {
            released = true;
            client.release();
          }
        }
      };
      return {client, commit: () => finish(() => onCommit?.(client)), rollback: () => finish(() => {})};
    } catch (error) {
      client.release(error);
      throw error;
    }
  }
  async function sample(transport) {
    let elapsed;
    let signature;
    process.env.ETL_TRANSPORT = transport;
    process.env.ETL_FDW_SOLO_ACTIVOS = 'false';
    const service = new EtlService({
      beginTransaction: () => transaction(source),
      beginDmTransaction: () => transaction(target, async client => {
        elapsed = performance.now() - started;
        signature = await fingerprints(client, cut);
      }),
    });
    const started = performance.now();
    const result = await service.run(cut, {soloActivos: true});
    const incidents = result.incidencias.map(({id_incidencia, id_ejecucion_etl, registrado_en, ...incident}) =>
      JSON.stringify(incident)).sort();
    assert.ok(signature.resumensesionescorte.filas, 'El ETL no produjo resumen para el corte.');
    return {ms: Math.round(elapsed), signature, incidents};
  }

  try {
    const {mapped} = (await target.query(
      "SELECT EXISTS (SELECT 1 FROM information_schema.foreign_tables WHERE foreign_table_schema='stg_oltp') AS mapped")).rows[0];
    assert.ok(mapped, 'El perfil operativo todavía no puede consultar las tablas FDW.');
    const published = await fingerprints(target, cut);
    assert.equal(published.resumensesionescorte.filas, 1, 'El corte debe estar publicado antes de medir.');
    const snapshot = await sample('snapshot');
    const times = [];
    for (let run = 0; run < 3; run++) {
      const fdw = await sample('fdw');
      assert.deepEqual(fdw.signature, snapshot.signature, 'Difieren los hechos, el resumen o la vista de efectividad.');
      assert.deepEqual(fdw.incidents, snapshot.incidents, 'Difieren las incidencias.');
      times.push(fdw.ms);
    }
    const median = times.slice().sort((a, b) => a - b)[1];
    console.log(JSON.stringify({cut, snapshotMs: snapshot.ms, fdwMs: times, fdwMedianMs: median,
      meetsTargetBeforeCommit: median <= 15000, parity: true}, null, 2));
  } finally {
    await Promise.all([source.end(), target.end()]);
  }
}

async function main() {
  const env = parseEnv(readFileSync(resolve(__dirname, '../.env.oci.local'), 'utf8'));
  for (const prefix of ['OLTP', 'DM']) {
    assert.equal(env[prefix + '_PG_HOST'], '127.0.0.1');
    assert.equal(env[prefix + '_PG_SSL'], 'true');
    assert.ok(env[prefix + '_PG_PORT'] && env[prefix + '_PG_DATABASE'] && env[prefix + '_PG_USER']);
  }
  await validate(process.argv[2], env);
}

module.exports = {validate};
if (require.main === module) {
  main().catch(error => {
    console.error(error.code && typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code)
      ? `Validación interrumpida (SQLSTATE ${error.code}).`
      : error.message);
    process.exitCode = 1;
  });
}
