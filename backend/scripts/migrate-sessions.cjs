const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pool } = require('./connection.cjs');
const { backup } = require('./migrate-programs.cjs');
async function migrateSessions({ backupDir, testOnly = false } = {}) {
  const db = pool('OLTP');
  const c = await db.connect();
  try {
    const name = '17_estados_sesion.sql';
    const sql = fs.readFileSync(path.resolve(__dirname, '../../sql_postgres', name), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    await c.query('SELECT pg_advisory_lock(17012026)');
    const old = (await c.query('SELECT checksum FROM public.mmet_schema_migrations WHERE name=$1', [name])).rows[0];
    if (old) {
      if (old.checksum !== checksum) throw Error('Checksum distinto: ' + name);
      console.log('Estados de sesión ya migrados.'); return;
    }
    if (!(await c.query("SELECT to_regclass('dbo.programa_practicas') t")).rows[0].t) throw Error('Aplique primero db:migrate-programs.');
    if (testOnly) {
      if (!/test/i.test(db.options.database)) throw Error('Omitir respaldo solo se admite en bases test.');
    } else {
      if (!backupDir) throw Error('Indique --backup-dir con un directorio nuevo. Detenga API y ETL antes de migrar.');
      await backup(db, 'OLTP', backupDir);
    }
    await c.query('BEGIN');
    await c.query('LOCK TABLE dbo.programas,dbo.sesiones,dbo.asistencias,dbo.historial_estados_sesion IN SHARE ROW EXCLUSIVE MODE');
    const fingerprint = async () => (await c.query(`SELECT md5(COALESCE(jsonb_agg(to_jsonb(s) ORDER BY id_sesion)::text,'[]')) h FROM dbo.sesiones s`)).rows[0].h;
    const before = await fingerprint();
    const history = (await c.query('SELECT count(*) n FROM dbo.historial_estados_sesion')).rows[0].n;
    await c.query(sql.replace(/^BEGIN;\s*$/gm, '').replace(/^COMMIT;\s*$/gm, ''));
    if (before !== await fingerprint() || history !== (await c.query('SELECT count(*) n FROM dbo.historial_estados_sesion')).rows[0].n) throw Error('La migración alteró registros históricos.');
    await c.query('INSERT INTO public.mmet_schema_migrations(name,checksum) VALUES($1,$2)', [name,checksum]);
    await c.query('COMMIT');
    console.log('Aplicada y verificada:', name);
  } catch (e) { await c.query('ROLLBACK'); throw e; }
  finally { await c.query('SELECT pg_advisory_unlock(17012026)'); c.release(); await db.end(); }
}
module.exports = { migrateSessions };
if (require.main === module) {
  const i = process.argv.indexOf('--backup-dir');
  migrateSessions({ backupDir: i >= 0 ? path.resolve(process.argv[i+1]) : undefined, testOnly: process.argv.includes('--test-only-no-backup') }).catch(e => { console.error(e.message); process.exitCode=1; });
}
