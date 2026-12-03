// Actualización explícita: respaldo previo y auditoría de checksums sustituidos.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pool}=require('./connection.cjs');
const {backup}=require('./db-backup.cjs');
async function upgrade(){
 const db=pool('DM');
 try {
  const directory=path.resolve(__dirname,'../../.local/etl-upgrade-'+Date.now());
  await backup(db,'DM',directory);
  const c=await db.connect();
  try {
   await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(726384)');
   await c.query('CREATE TABLE IF NOT EXISTS public.mmet_script_updates(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,name text NOT NULL,old_checksum text,new_checksum text NOT NULL,updated_at timestamptz DEFAULT now())');
   for(const name of ['01_vistas_extraccion.sql','02_cargar_dimensiones.sql','03_cargar_hechos.sql','04_funcion_ejecutar_etl_fdw.sql']){
    const file='dm/02_etl/'+name,sql=fs.readFileSync(path.resolve(__dirname,'../../db',file),'utf8').replace(/^\uFEFF/,'');
    const hash=crypto.createHash('sha256').update(sql).digest('hex');
    const old=(await c.query('SELECT checksum FROM public.mmet_schema_migrations WHERE name=$1',[file])).rows[0];
    if(old?.checksum===hash)continue;
    await c.query(sql.replace(/^\s*(BEGIN|COMMIT);\s*$/gm,''));
    await c.query('INSERT INTO public.mmet_script_updates(name,old_checksum,new_checksum) VALUES($1,$2,$3)',[file,old?.checksum||null,hash]);
    await c.query('INSERT INTO public.mmet_schema_migrations(name,checksum) VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET checksum=excluded.checksum,applied_at=now()',[file,hash]);
   }
   await c.query('COMMIT');console.log('ETL actualizado. Respaldo:',directory);
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }finally{await db.end();}
}
module.exports={upgrade};
if(require.main===module)upgrade().catch(e=>{console.error(e.message);process.exitCode=1;});
