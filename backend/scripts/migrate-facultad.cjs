const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pool } = require('./connection.cjs');
const { backup } = require('./migrate-programs.cjs');

const filename = '33_renombrar_facultad.sql';
const sql = fs.readFileSync(path.resolve(__dirname, '../../sql_postgres', filename), 'utf8');
const checksum = crypto.createHash('sha256').update(sql).digest('hex');

// Normaliza solo la clave renombrada para comparar todos los valores antes y después.
async function fingerprints(client, schema) {
  const tables = (await client.query(
    'SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename', [schema],
  )).rows;
  const result = {};
  for (const { tablename } of tables) {
    const table = `"${schema}"."${tablename.replace(/"/g, '""')}"`;
    result[tablename] = (await client.query(`
      SELECT count(*) AS n, md5(COALESCE(jsonb_agg(row ORDER BY row)::text,'[]')) AS hash
      FROM (SELECT CASE WHEN to_jsonb(t) ? 'facultad_o_area'
        THEN (to_jsonb(t) - 'facultad_o_area') || jsonb_build_object('facultad',to_jsonb(t)->'facultad_o_area')
        ELSE to_jsonb(t) END AS row FROM ${table} t) normalized
    `)).rows[0];
  }
  return result;
}

async function migrate() {
  const index = process.argv.indexOf('--backup-dir');
  if (index < 0 || !process.argv[index + 1]) throw Error('Indique --backup-dir con un directorio nuevo.');
  const directory = path.resolve(process.argv[index + 1]);
  if (fs.existsSync(directory)) throw Error('El directorio de respaldo ya existe. Use uno nuevo.');
  const pools = { OLTP: pool('OLTP'), DM: pool('DM') };
  const clients = {};
  const evidence = {};
  try {
    for (const prefix of ['OLTP', 'DM']) await backup(pools[prefix], prefix, directory);
    for (const prefix of ['OLTP', 'DM']) {
      const client = clients[prefix] = await pools[prefix].connect();
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '10s'");
      await client.query(`LOCK TABLE ${prefix === 'OLTP' ? 'dbo.estudiantes' : 'dm.dimestudiante'} IN ACCESS EXCLUSIVE MODE`);
      const previous = (await client.query(
        'SELECT checksum FROM public.mmet_schema_migrations WHERE name=$1', [filename],
      )).rows[0];
      if (previous && previous.checksum !== checksum) throw Error('Checksum distinto: ' + filename);
      const schema = prefix === 'OLTP' ? 'dbo' : 'dm';
      const before = await fingerprints(client, schema);
      // Ensayo reversible, incluida una segunda aplicación para comprobar idempotencia.
      await client.query('SAVEPOINT rehearsal');
      await client.query(sql);
      await client.query(sql);
      const rehearsal = await fingerprints(client, schema);
      if (JSON.stringify(before) !== JSON.stringify(rehearsal)) throw Error('Cambian datos durante el ensayo: ' + prefix);
      await client.query('ROLLBACK TO SAVEPOINT rehearsal');
      await client.query('RELEASE SAVEPOINT rehearsal');
      await client.query(sql);
      const after = await fingerprints(client, schema);
      if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Cambian datos: ' + prefix);
      if (!previous) await client.query(
        'INSERT INTO public.mmet_schema_migrations(name,checksum) VALUES($1,$2)', [filename, checksum],
      );
      evidence[prefix] = { database: pools[prefix].options.database, before, after };
    }
    fs.writeFileSync(path.join(directory, 'verificacion.json'), JSON.stringify(evidence, null, 2));
    // PostgreSQL confirma cada base por separado; ambos respaldos permiten recuperar un fallo parcial.
    for (const prefix of ['OLTP', 'DM']) await clients[prefix].query('COMMIT');
    console.log('Migración facultad completada en OLTP y DM; datos y hechos conservados.');
    console.log('Respaldos y verificación:', directory);
  } catch (error) {
    for (const client of Object.values(clients)) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    for (const client of Object.values(clients)) client.release();
    await Promise.all(Object.values(pools).map(db => db.end()));
  }
}

migrate().catch(error => { console.error(error.message); process.exitCode = 1; });
