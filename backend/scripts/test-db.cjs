const {Pool}=require('pg');
const {pool}=require('./connection.cjs');
const {install}=require('./db-install.cjs');
async function prepare({demo=false,reset=false}={}) {
  for(const prefix of ['OLTP','DM']) {
    const name=process.env[`${prefix}_PG_DATABASE`];
    if(!name || !/^[a-z][a-z0-9_]*_test_[a-z0-9_]+$/.test(name)) throw Error('Pruebas solo en bases *_test_* explícitas: '+prefix);
    const target=pool(prefix);
    const admin=new Pool({...target.options,password:target.options.password,database:'postgres'});
    try {
      if(reset) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      if(!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[name])).rowCount) await admin.query(`CREATE DATABASE "${name}"`);
    } finally {await admin.end();await target.end();}
    await install(prefix,{seed:demo&&prefix==='OLTP'});
  }
}
module.exports={prepare};
if(require.main===module) prepare({demo:process.argv.includes('--demo'),reset:process.argv.includes('--reset')}).then(()=>console.log('Bases de prueba instaladas desde db')).catch(e=>{console.error(e.message);process.exitCode=1;});
