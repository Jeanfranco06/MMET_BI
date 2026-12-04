const {install,verify,applyFiles,list}=require('./db-install.cjs');
const {pool}=require('./connection.cjs');
(async()=>{
  const mode=process.argv[2];
  if(mode==='init') {await install('OLTP');await install('DM');}
  else if(mode==='seed') await install('OLTP',{seed:true});
  else if(mode==='forms') {
    const db=pool('OLTP');try{await applyFiles(db,list('oltp/03_seed').filter(f=>/02_cuestionarios|03_cuestionarios/.test(f)));}finally{await db.end();}
  } else if(mode==='verify') {await verify('OLTP');await verify('DM');}
  else if(mode==='etl') {
    require('reflect-metadata');
    const {ConfigService}=require('@nestjs/config');
    const {DatabaseService}=require('../dist/database/database.service');
    const {EtlService}=require('../dist/database/etl.service');
    const db=new DatabaseService(new ConfigService());await db.onModuleInit();
    try{console.log(JSON.stringify(await new EtlService(db).run(process.argv[3]||new Date().toLocaleDateString('en-CA',{timeZone:'America/Lima'}),{soloActivos:process.argv[4]==='rapido'}),null,2));}
    finally{await db.onModuleDestroy();}
  } else throw Error('Uso: db.cjs init | seed | forms | verify | etl [AAAA-MM-DD]');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
