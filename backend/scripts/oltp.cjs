const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool } = require('./connection.cjs');

const oltpRoot = path.resolve(__dirname, '../../db/oltp');

function readSqlNormalized(filePath) {
  return fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
}

function listSql(subDir) {
  const dir = path.join(oltpRoot, subDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

async function applyFile(oltp, subDir, fileName) {
  const fullPath = path.join(oltpRoot, subDir, fileName);
  const sql = readSqlNormalized(fullPath);
  const hash = crypto.createHash('sha256').update(sql).digest('hex');

  const client = await oltp.connect();
  try {
    await client.query(
      'CREATE TABLE IF NOT EXISTS public.mmet_schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const existing = (
      await client.query('SELECT checksum FROM public.mmet_schema_migrations WHERE name = $1', [fileName])
    ).rows[0];

    if (existing) {
      if (existing.checksum !== hash) {
        throw new Error(`${fileName} cambió después de aplicarse. Cree una nueva migración correlativa.`);
      }
      return { fileName, status: 'ya_aplicada' };
    }

    await client.query('BEGIN');
    await client.query(sql.replace(/^\s*BEGIN;/, '').replace(/COMMIT;\s*$/, ''));
    await client.query('INSERT INTO public.mmet_schema_migrations(name, checksum) VALUES($1, $2)', [
      fileName,
      hash,
    ]);
    await client.query('COMMIT');
    return { fileName, status: 'aplicada' };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

(async () => {
  const mode = process.argv[2];
  const oltp = pool('OLTP');
  try {
    if (mode === 'init') {
      const results = [];
      for (const f of listSql('01_schema')) results.push(await applyFile(oltp, '01_schema', f));
      for (const f of listSql('02_migrations')) results.push(await applyFile(oltp, '02_migrations', f));
      for (const f of listSql('03_seed')) results.push(await applyFile(oltp, '03_seed', f));
      console.log('OLTP init OK:', JSON.stringify(results));
    } else if (mode === 'migrate') {
      const results = [];
      for (const f of listSql('02_migrations')) results.push(await applyFile(oltp, '02_migrations', f));
      console.log('OLTP migrate OK:', JSON.stringify(results));
    } else if (mode === 'verify') {
      for (const f of listSql('05_verify')) {
        await oltp.query(readSqlNormalized(path.join(oltpRoot, '05_verify', f)));
      }
      console.log('Integridad OLTP (db/oltp/05_verify): OK');
    } else {
      throw new Error('Uso: node scripts/oltp.cjs init | migrate | verify');
    }
  } finally {
    await oltp.end();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
