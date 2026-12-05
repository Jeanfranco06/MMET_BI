const test=require('node:test'),assert=require('node:assert/strict');
const {pool}=require('../scripts/connection.cjs');
const {ETL_SOURCE_COLUMNS}=require('../dist/database/etl-snapshot');
const {compactEtlSnapshot}=require('../dist/database/etl-payload');

test('JSON original y compacto cargan exactamente las mismas 16 fuentes tipadas',{
 skip:process.env.RUN_ETL_PAYLOAD_INTEGRATION!=='1',
},async()=>{
 assert.match(process.env.DM_PG_DATABASE||'',/^mmet_test_/,'Solo bases de prueba');
 const o=pool('OLTP'),d=pool('DM'),source=await o.connect(),target=await d.connect();
 try{
  await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const s={_captured_at:'2026-12-04T12:00:00-05:00'};
  for(const [table,columns] of Object.entries(ETL_SOURCE_COLUMNS))s[table]=(await source.query(`SELECT ${columns} FROM dbo.${table==='programas'?'programas_resumen':table}`)).rows;
  await source.query('ROLLBACK');
  const fingerprints=async payload=>{
   await target.query('BEGIN');
   try{
    await target.query('SELECT dm.preparar_fuentes($1::jsonb)',[JSON.stringify(payload)]);
    const result={};
    for(const table of Object.keys(ETL_SOURCE_COLUMNS)){
     result[table]=(await target.query(`SELECT count(*) n,md5(string_agg(row::text,'' ORDER BY row::text COLLATE "C")) hash FROM (SELECT to_jsonb(t) row FROM pg_temp.src_${table} t) x`)).rows[0];
    }
    return result;
   }finally{await target.query('ROLLBACK');}
  };
  const legacy=await fingerprints(s),compact=await fingerprints(compactEtlSnapshot(s));
  assert.deepEqual(compact,legacy,'Incluye campos nulos, fechas, versiones e historiales');
 }finally{source.release();target.release();await o.end();await d.end();}
});
