const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pool } = require('./connection.cjs');
const root = path.resolve(__dirname, '../../db');

async function applyFiles(db, files) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE TABLE IF NOT EXISTS public.mmet_schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    for (const file of files) {
      const sql = fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '');
      const hash = crypto.createHash('sha256').update(sql).digest('hex');
      const previous = (await client.query('SELECT checksum FROM public.mmet_schema_migrations WHERE name=$1', [file])).rows[0];
      if (previous) {
        if (previous.checksum !== hash) throw Error('Script aplicado con contenido distinto: ' + file + '. Use una actualización explícita.');
        continue;
      }
      await client.query(sql.replace(/^\s*(BEGIN|COMMIT);\s*$/gm, ''));
      await client.query('INSERT INTO public.mmet_schema_migrations(name,checksum) VALUES($1,$2)', [file,hash]);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

function list(directory) {
  const absolute = path.join(root,directory);
  return fs.existsSync(absolute) ? fs.readdirSync(absolute).filter(f=>f.endsWith('.sql')).sort().map(f=>directory+'/'+f) : [];
}
async function install(prefix, {seed=false}={}) {
  const db=pool(prefix);
  try {
    const schema=prefix==='OLTP'?'oltp':'dm';
    await applyFiles(db, list(schema+'/01_schema'));
    await applyFiles(db, list(schema+'/02_migrations'));
    if(prefix==='DM') await applyFiles(db,list('dm/02_etl').filter(f=>!f.endsWith('00_conexion_oltp_fdw.sql')));
    if(prefix==='OLTP' && seed) await applyFiles(db,list('oltp/03_seed'));
    await applyFiles(db,list(schema+'/04_security'));
  } finally {await db.end();}
}
async function verify(prefix) {
  const db=pool(prefix);
  try {for(const f of list((prefix==='OLTP'?'oltp/05_verify':'dm/03_verify'))) await db.query(fs.readFileSync(path.join(root,f),'utf8'));}
  finally {await db.end();}
}
module.exports={install,verify,applyFiles,list};
if(require.main===module) (async()=>{
  const mode=process.argv[2];
  if(mode==='init') {await install('OLTP',{seed:process.argv.includes('--demo')});await install('DM');}
  else if(mode==='oltp') await install('OLTP',{seed:process.argv.includes('--demo')});
  else if(mode==='verify') {await verify('OLTP');await verify('DM');}
  else throw Error('Uso: db-install.cjs init [--demo] | oltp [--demo] | verify');
  console.log('db: '+mode+' completado');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
