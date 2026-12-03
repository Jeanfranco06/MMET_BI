// Ejecutar con un administrador del DM; credenciales del origen solo por entorno.
const {pool}=require('./connection.cjs');
const quote=v=>"'"+String(v).replace(/'/g,"''")+"'";
const ident=v=>'"'+String(v).replace(/"/g,'""')+'"';
async function configure(){
 const source=pool('OLTP'),target=pool('DM');
 try {
  const user=process.env.FDW_OLTP_USER,password=process.env.FDW_OLTP_PASSWORD;
  if(!user||!password)throw Error('Defina FDW_OLTP_USER y FDW_OLTP_PASSWORD para un usuario de lectura del OLTP.');
  const {ETL_SOURCE_COLUMNS}=require('../dist/database/etl-snapshot');
  const c=await target.connect();
  try {
   await c.query('BEGIN');
   await c.query('CREATE EXTENSION IF NOT EXISTS postgres_fdw');
   if((await c.query("SELECT 1 FROM pg_foreign_server WHERE srvname='srv_mmet_bi_oltp'")).rowCount)throw Error('El servidor FDW ya existe. Revise su configuración; no se elimina automáticamente.');
   const cfg=source.options;
   const sslmode=!cfg.ssl?'disable':cfg.ssl.rejectUnauthorized?'verify-full':'require';
   const options=[['host',cfg.host],['port',cfg.port],['dbname',cfg.database],['fetch_size','5000'],['sslmode',sslmode]];
   if(cfg.ssl&&process.env.OLTP_PG_CA_FILE)options.push(['sslrootcert',process.env.OLTP_PG_CA_FILE]);
   await c.query('CREATE SERVER srv_mmet_bi_oltp FOREIGN DATA WRAPPER postgres_fdw OPTIONS('+options.map(([k,v])=>k+' '+quote(v)).join(',')+')');
   const login=process.env.FDW_DM_LOGIN||target.options.user;
   await c.query('CREATE USER MAPPING FOR '+ident(login)+' SERVER srv_mmet_bi_oltp OPTIONS(user '+quote(user)+',password '+quote(password)+')');
   // El administrador necesita su propio mapeo para importar el catálogo del origen.
   const current=(await c.query('SELECT current_user u')).rows[0].u;
   if(current!==login)await c.query('CREATE USER MAPPING FOR CURRENT_USER SERVER srv_mmet_bi_oltp OPTIONS(user '+quote(user)+',password '+quote(password)+')');
   await c.query('CREATE SCHEMA IF NOT EXISTS stg_oltp');
   await c.query('IMPORT FOREIGN SCHEMA dbo LIMIT TO ('+Object.keys(ETL_SOURCE_COLUMNS).map(ident).join(',')+') FROM SERVER srv_mmet_bi_oltp INTO stg_oltp');
   await c.query('GRANT USAGE ON FOREIGN SERVER srv_mmet_bi_oltp TO '+ident(login));
   await c.query('GRANT USAGE ON SCHEMA stg_oltp TO mmet_dm_app,'+ident(login));
   await c.query('GRANT SELECT ON ALL TABLES IN SCHEMA stg_oltp TO mmet_dm_app,'+ident(login));
   await c.query('COMMIT');console.log('FDW configurado. Active ETL_TRANSPORT=fdw después de verificar equivalencia.');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }finally{await source.end();await target.end();}
}
module.exports={configure};
if(require.main===module)configure().catch(()=>{console.error('No se pudo configurar FDW. Revise usuario, permisos, conectividad y configuración existente.');process.exitCode=1;});
