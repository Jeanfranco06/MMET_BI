const fs=require('node:fs');
const path=require('node:path');
const {Pool}=require('pg');
const {spawnSync}=require('node:child_process');
const {pool}=require('./connection.cjs');
const {backup,binary,environment}=require('./db-backup.cjs');
const {install,verify}=require('./db-install.cjs');
const {demoCuts}=require('./demo-cuts.cjs');
async function fingerprints(db,schema) {
  const values={};
  for(const {tablename} of (await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename',[schema])).rows) {
    const table='"'+schema+'"."'+tablename.replace(/"/g,'""')+'"';
    values[tablename]=(await db.query(`SELECT count(*) AS n, md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t))::TEXT,'[]')) AS hash FROM ${table} t`)).rows[0];
  }
  return values;
}
async function transition() {
  const root=path.resolve(__dirname,'../..');
  const source={OLTP:pool('OLTP'),DM:pool('DM')};
  const targets={OLTP:'mmet_bi_oltp_db',DM:'mmet_bi_dm_db'};
  if(Object.values(source).some(p=>p.options.host!=='127.0.0.1' || p.options.ssl)) throw Error('Este comando solo permite PostgreSQL local sin túnel SSL. OCI requiere su procedimiento de despliegue.');
  const directory=path.join(root,'.local','transition-'+Date.now());
  const evidence={sources:{},targets,backups:{},restored:{}};
  try {
    // Preflight: nunca sobrescribir una base destino existente.
    for(const prefix of ['OLTP','DM']) {
      const admin=new Pool({...source[prefix].options,password:source[prefix].options.password,database:'postgres'});
      try {
        if((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[targets[prefix]])).rowCount) throw Error('Destino ya existe: '+targets[prefix]+'. No se sobrescribe.');
      }finally{await admin.end();}
      evidence.sources[prefix]=source[prefix].options.database;
    }
    fs.mkdirSync(directory,{recursive:true});
    const envPath=path.join(root,'backend','.env');
    fs.copyFileSync(envPath,path.join(directory,'backend.env.before'));
    for(const prefix of ['OLTP','DM']) {
      const schema=prefix==='OLTP'?'dbo':'dm';
      const before=await fingerprints(source[prefix],schema);
      const dump=await backup(source[prefix],prefix,directory);evidence.backups[prefix]=dump;
      const admin=new Pool({...source[prefix].options,password:source[prefix].options.password,database:'postgres'});
      const restored='mmet_test_restore_'+prefix.toLowerCase()+'_'+Date.now();
      try {
        await admin.query(`CREATE DATABASE "${restored}"`);
        const env={...environment(source[prefix]),PGDATABASE:restored};
        const r=spawnSync(binary('pg_restore'),['--no-owner','--no-acl','--exit-on-error','--dbname',restored,dump],{env,encoding:'utf8'});
        if(r.status!==0) throw Error('Falló ensayo de restauración '+prefix+': '+r.stderr);
        const restoredPool=new Pool({...source[prefix].options,password:source[prefix].options.password,database:restored});
        try {
          const after=await fingerprints(restoredPool,schema);
          if(JSON.stringify(before)!==JSON.stringify(after)) throw Error('El respaldo restaurado difiere del origen: '+prefix);
          evidence.restored[prefix]={database:restored,tables:after,verified:true};
        }finally{await restoredPool.end();}
        await admin.query(`CREATE DATABASE "${targets[prefix]}"`);
      }finally{await admin.end();}
    }
    // La decisión del usuario es poblar la nueva instalación con demostración coherente.
    for(const prefix of ['OLTP','DM']) process.env[prefix+'_PG_DATABASE']=targets[prefix];
    await install('OLTP',{seed:true});await install('DM');
    await demoCuts();await verify('OLTP');await verify('DM');
    // Cambio de conexión solo después de instalar, cargar y verificar ambos destinos.
    let content=fs.readFileSync(envPath,'utf8');
    for(const prefix of ['OLTP','DM']) {
      const key=prefix+'_PG_DATABASE';const line=key+'='+targets[prefix];
      content=new RegExp('^'+key+'=.*$','m').test(content)?content.replace(new RegExp('^'+key+'=.*$','m'),line):content+'\n'+line+'\n';
    }
    fs.writeFileSync(envPath+'.transition',content);fs.renameSync(envPath+'.transition',envPath);
    evidence.connection_switched=true;
    fs.writeFileSync(path.join(directory,'verification.json'),JSON.stringify(evidence,null,2));
    console.log('Transición local completada. Bases anteriores conservadas. Evidencia:',directory);
  }catch(e){fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,'failure.json'),JSON.stringify({...evidence,error:e.message},null,2));throw e;}
  finally{await Promise.all(Object.values(source).map(p=>p.end()));}
}
if(require.main===module) transition().catch(e=>{console.error(e.message);process.exitCode=1;});
