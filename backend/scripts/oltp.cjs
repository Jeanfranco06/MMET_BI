const {install,verify,applyFiles,list}=require('./db-install.cjs');
const {pool}=require('./connection.cjs');
(async()=>{
  const mode=process.argv[2];
  if(mode==='init') await install('OLTP',{seed:process.argv.includes('--demo')});
  else if(mode==='verify') await verify('OLTP');
  else if(mode==='migrate') {const db=pool('OLTP');try{await applyFiles(db,list('oltp/02_migrations'));}finally{await db.end();}}
  else throw Error('Uso: oltp.cjs init [--demo] | migrate | verify');
  console.log('OLTP: '+mode+' completado');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
