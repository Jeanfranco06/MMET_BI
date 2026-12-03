const fs=require('node:fs');
const path=require('node:path');
const {Pool}=require('pg');
const {pool}=require('./connection.cjs');
const {backup}=require('./db-backup.cjs');
const {install,verify}=require('./db-install.cjs');
const {demoCuts}=require('./demo-cuts.cjs');

async function main(){
  const names={OLTP:'mmet_bi_oltp_demo_v6',DM:'mmet_bi_dm_demo_v6'};
  const old={OLTP:pool('OLTP'),DM:pool('DM')};
  const root=path.resolve(__dirname,'../..');
  const directory=path.join(root,'.local','demo-refresh-'+Date.now());
  const envFile=path.join(root,'backend','.env');
  try {
    for(const prefix of ['OLTP','DM']){
      const c=old[prefix].options;
      if(c.host!=='127.0.0.1'||c.ssl) throw Error('Solo bases PostgreSQL locales');
      const admin=new Pool({...c,password:c.password,database:'postgres'});
      try {if((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[names[prefix]])).rowCount) throw Error('Ya existe '+names[prefix]);}
      finally{await admin.end();}
    }
    fs.mkdirSync(directory,{recursive:true});
    fs.copyFileSync(envFile,path.join(directory,'backend.env.before'));
    for(const prefix of ['OLTP','DM']) await backup(old[prefix],prefix,directory);
    for(const prefix of ['OLTP','DM']){
      const c=old[prefix].options;
      const admin=new Pool({...c,password:c.password,database:'postgres'});
      try{await admin.query(`CREATE DATABASE "${names[prefix]}"`);}finally{await admin.end();}
      process.env[prefix+'_PG_DATABASE']=names[prefix];
    }
    await install('OLTP',{seed:true});await install('DM');await demoCuts();
    await verify('OLTP');await verify('DM');
    const dm=pool('DM');
    try{
      const rows=(await dm.query(`SELECT sk_tiempo_corte,
        (SELECT COUNT(*) FROM dm.hechocontinuidad h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.esevaluable=1) evaluables,
        (SELECT COUNT(*) FROM dm.hechocontinuidad h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.continua=1) continuan,
        (SELECT COUNT(*) FROM dm.hechoresultadosevaluacion h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.esreduccion=1) reducciones,
        (SELECT COUNT(*) FROM dm.hechoresultadosevaluacion h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.esincremento=1) incrementos
        FROM (SELECT MAX(sk_tiempo_corte) sk_tiempo_corte FROM dm.hechocontinuidad) t`)).rows[0];
      if(Number(rows.evaluables)<5||Number(rows.reducciones)<10||Number(rows.incrementos)<10) throw Error('Distribución sintética insuficientemente variada: '+JSON.stringify(rows));
      console.log('Distribución verificada:',rows);
    }finally{await dm.end();}
    let content=fs.readFileSync(envFile,'utf8');
    for(const prefix of ['OLTP','DM']) content=content.replace(new RegExp('^'+prefix+'_PG_DATABASE=.*$','m'),prefix+'_PG_DATABASE='+names[prefix]);
    fs.writeFileSync(envFile+'.refresh',content);fs.renameSync(envFile+'.refresh',envFile);
    console.log('Bases nuevas activadas. Bases anteriores conservadas. Respaldos:',directory);
  }finally{await Promise.all(Object.values(old).map(p=>p.end()));}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
