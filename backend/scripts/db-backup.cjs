const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
function binary(name) {
  if(process.env[name==='pg_dump'?'PG_DUMP_PATH':'PG_RESTORE_PATH']) return process.env[name==='pg_dump'?'PG_DUMP_PATH':'PG_RESTORE_PATH'];
  const profile=path.resolve(__dirname,'../../.local/postgres-local.json');
  return fs.existsSync(profile)?path.resolve(__dirname,'../../',JSON.parse(fs.readFileSync(profile,'utf8')).bin,name+'.exe'):name;
}
function environment(db) {
  const c=db.options;
  return {...process.env,PGHOST:c.host,PGPORT:String(c.port),PGUSER:c.user,PGPASSWORD:c.password,PGDATABASE:c.database,PGSSLMODE:c.ssl?'require':'disable'};
}
async function backup(db,prefix,directory) {
  fs.mkdirSync(directory,{recursive:true});
  const file=path.join(directory,prefix.toLowerCase()+'.dump');
  if(fs.existsSync(file)) throw Error('El respaldo ya existe: '+file);
  const r=spawnSync(binary('pg_dump'),['--format=custom','--file',file],{env:environment(db),encoding:'utf8'});
  if(r.status!==0) throw Error('No se pudo respaldar '+prefix+': '+(r.error?.message||r.stderr));
  const check=spawnSync(binary('pg_restore'),['--list',file],{encoding:'utf8'});
  if(check.status!==0 || fs.statSync(file).size===0) throw Error('Respaldo inválido: '+prefix);
  return file;
}
module.exports={backup,binary,environment};
