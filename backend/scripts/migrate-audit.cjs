const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pool } = require('./connection.cjs');
const { backup } = require('./migrate-programs.cjs');
const root = path.resolve(__dirname, '../../sql_postgres');
const files = fs.readdirSync(root).filter(f => /^(18|19|20|21|22|23|24|25|26|27|28|29|30|31|32)_.*\.sql$/.test(f)).sort();
const origin = f => /^(18|20|21|23|32)_/.test(f) ? 'OLTP' : 'DM';
async function fingerprints(c, prefix) {
  const tables = prefix === 'OLTP'
    ? ['estudiantes','programas','sesiones','asignaciones','asistencias','eventos_indice','oportunidades_evaluacion','resultados_evaluacion','respuestas_evaluacion','respuestas_borrador']
    : ['HechoContinuidad','HechoCumplimientoEvaluaciones','HechoResultadosEvaluacion'];
  const result = {};
  for (const table of tables) result[table] = (await c.query(`SELECT count(*) n,md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::text,'[]')) hash FROM ${prefix === 'OLTP' ? 'dbo' : 'dm'}.${table} t`)).rows[0];
  return result;
}
async function migrateAudit({ backupDir, testOnly = false } = {}) {
  const pools = { OLTP: pool('OLTP'), DM: pool('DM') };
  const clients = {};
  try {
    if (testOnly && !Object.values(pools).every(p => /test/i.test(p.options.database))) throw Error('Sin respaldo solo se permiten bases test.');
    for (const prefix of ['OLTP','DM']) {
      clients[prefix] = await pools[prefix].connect();
      await clients[prefix].query('SELECT pg_advisory_lock(31022026)');
    }
    const pending = { OLTP: [], DM: [] };
    for (const file of files) {
      const prefix = origin(file), sql = fs.readFileSync(path.join(root,file),'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      const old = (await clients[prefix].query('SELECT checksum FROM public.mmet_schema_migrations WHERE name=$1',[file])).rows[0];
      if (old && old.checksum !== checksum) throw Error('Checksum distinto: '+file);
      if (!old) pending[prefix].push({ file, checksum, sql });
    }
    if (!pending.OLTP.length && !pending.DM.length) { console.log('Auditoría: migraciones verificadas y actualizadas.'); return; }
    if (!testOnly) {
      if (!backupDir || fs.existsSync(backupDir)) throw Error('Indique --backup-dir con un directorio NUEVO. Detenga backend y ETL antes de migrar.');
      await backup(pools.OLTP,'OLTP',backupDir);
      await backup(pools.DM,'DM',backupDir);
    }
    const evidence = {};
    for (const prefix of ['OLTP','DM']) {
      const c = clients[prefix];
      await c.query('BEGIN');
      await c.query(`LOCK TABLE ${prefix === 'OLTP' ? 'dbo.asignaciones,dbo.asistencias,dbo.sesiones,dbo.oportunidades_evaluacion,dbo.resultados_evaluacion,dbo.historial_estados_asignacion' : 'dm.HechoContinuidad,dm.HechoCumplimientoEvaluaciones,dm.HechoResultadosEvaluacion'} IN SHARE ROW EXCLUSIVE MODE`);
      const before = await fingerprints(c,prefix);
      for (const {file,sql,checksum} of pending[prefix]) {
        await c.query(sql.replace(/^\s*BEGIN;\s*$/gm,'').replace(/^\s*COMMIT;\s*$/gm,''));
        await c.query('INSERT INTO public.mmet_schema_migrations(name,checksum) VALUES($1,$2)',[file,checksum]);
        console.log('Preparada:',prefix,file);
      }
      const after = await fingerprints(c,prefix);
      if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Se alteraron datos operativos o hechos existentes en '+prefix);
      evidence[prefix] = { before, after, applied: pending[prefix].map(x => x.file) };
    }
    // Both databases have passed validation before either commit. Backups cover a commit/connection failure.
    await clients.OLTP.query('COMMIT');
    await clients.DM.query('COMMIT');
    if (backupDir) fs.writeFileSync(path.join(backupDir,'verificacion.json'),JSON.stringify(evidence,null,2));
    console.log('Migración verificada. No se repoblaron datos ni se recalcularon cortes.');
  } catch (e) {
    for (const c of Object.values(clients)) await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    for (const c of Object.values(clients)) { await c.query('SELECT pg_advisory_unlock(31022026)').catch(() => {}); c.release(); }
    await Promise.all(Object.values(pools).map(p => p.end()));
  }
}
module.exports = { migrateAudit };
if (require.main === module) {
  const i = process.argv.indexOf('--backup-dir');
  migrateAudit({ backupDir: i >= 0 ? path.resolve(process.argv[i+1]) : undefined, testOnly: process.argv.includes('--test-only-no-backup') })
    .catch(e => { console.error(e.message); process.exitCode=1; });
}
