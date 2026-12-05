const test=require('node:test');
const assert=require('node:assert/strict');
const {compactEtlSnapshot}=require('../dist/database/etl-payload');
const {ETL_SOURCE_COLUMNS}=require('../dist/database/etl-snapshot');
const fs=require('node:fs');
const path=require('node:path');

test('el orden del protocolo coincide con las columnas tipadas de SQL',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../../db/dm/02_etl/01_vistas_extraccion.sql'),'utf8');
 for(const [table,names] of Object.entries(ETL_SOURCE_COLUMNS)){
  const match=new RegExp('CREATE TEMP TABLE src_'+table+' \\((.*?)\\) ON COMMIT DROP;').exec(sql);
  assert.ok(match,table);
  const columns=match[1].split(',').map(c=>c.trim().split(/\s+/)[0]);
  assert.deepEqual(columns,names.split(','),`Orden del protocolo en ${table}`);
 }
});

test('snapshot compacto conserva ceros, falsos, fechas, nulos, filas y todas las fuentes',()=>{
 const source={_captured_at:'2026-12-04T10:00:00-05:00'};
 const values=[0,false,'',null,'2026-10-15',42,'texto'];
 for(const [table,names] of Object.entries(ETL_SOURCE_COLUMNS)){
  source[table]=[Object.fromEntries(names.split(',').map((name,i)=>[name,values[i%values.length]]))];
 }
 source.estudiantes[0].correo_no_autorizado='no debe viajar';
 const packed=compactEtlSnapshot(source);
 assert.equal(packed._captured_at,source._captured_at);
 assert.equal(packed._formato,'filas-v1');
 for(const [table,names] of Object.entries(ETL_SOURCE_COLUMNS)){
  const restored=Object.fromEntries(names.split(',').map((name,i)=>[name,packed[table][0][i]]));
  for(const name of names.split(','))assert.deepEqual(restored[name],source[table][0][name]);
 }
 assert.equal(JSON.stringify(packed).includes('no debe viajar'),false);
 assert.equal(source.estudiantes[0].edad_anios,'');
});

test('snapshot compacto admite tablas vacías y rechaza fuentes ausentes',()=>{
 const source=Object.fromEntries(Object.keys(ETL_SOURCE_COLUMNS).map(t=>[t,[]]));
 assert.equal(compactEtlSnapshot(source).asistencias.length,0);
 delete source.sesiones;
 assert.throws(()=>compactEtlSnapshot(source),/sesiones/);
});
