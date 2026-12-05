// Lectura independiente del OLTP y del Data Mart. No ejecuta ni modifica el ETL.
const fs=require('node:fs');
const path=require('node:path');
const {pool}=require('./connection.cjs');
async function main(){
  const o=pool('OLTP'),d=pool('DM');
  const directory=path.resolve(__dirname,'../../db/consultas/validacion');
  const sqlO=fs.readFileSync(path.join(directory,'01_medidas_oltp.sql'),'utf8');
  const sqlD=fs.readFileSync(path.join(directory,'02_medidas_dm.sql'),'utf8');
  try{
    await o.query('SET jit=off');
    await o.query('SET enable_nestloop=off');
    await d.query('SET jit=off');
    const corte=process.argv[2]||'2026-12-04';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(corte))throw Error('Fecha inválida');
    const semesters=(await o.query('SELECT DISTINCT periodo_academico FROM dbo.programas ORDER BY 1')).rows.map(r=>r.periodo_academico);
    const report={corte,oltp:o.options.database,dm:d.options.database,scopes:[],differences:[]};
    for(const semestre of [null,...semesters]){
      const render=s=>s.replace("DATE '2026-12-04'",`DATE '${corte}'`).replace('NULL::text AS semestre',semestre?"'"+semestre.replaceAll("'","''")+"'::text AS semestre":'NULL::text AS semestre');
      const [a,b]=await Promise.all([o.query(render(sqlO)),d.query(render(sqlD))]);
      const map=rows=>new Map(rows.map(r=>[r.grupo+'|'+r.medida,String(r.valor)]));
      const ma=map(a.rows),mb=map(b.rows),diff=[];
      for(const key of new Set([...ma.keys(),...mb.keys()]))if(ma.get(key)!==mb.get(key))diff.push({key,oltp:ma.get(key),dm:mb.get(key)});
      report.scopes.push({semestre:semestre||'TODOS',checks:new Set([...ma.keys(),...mb.keys()]).size,oltp:a.rows,dm:b.rows,differences:diff});
      report.differences.push(...diff.map(r=>({semestre:semestre||'TODOS',...r})));
      console.log(semestre||'TODOS',a.rows.length,'medidas;',diff.length,'diferencias');
    }
    fs.writeFileSync(path.join(directory,'resultado.json'),JSON.stringify(report,null,2)+'\n');
    if(report.differences.length){console.log(report.differences);process.exitCode=1;}
  }finally{await o.end();await d.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
