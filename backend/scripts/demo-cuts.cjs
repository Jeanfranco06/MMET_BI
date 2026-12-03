// Publica historia SIMULADA exclusivamente sobre una instalación nueva del poblamiento sintético.
const {pool}=require('./connection.cjs');
async function demoCuts() {
  require('reflect-metadata');
  const {ETL_SOURCE_COLUMNS}=require('../dist/database/etl-snapshot');
  const o=pool('OLTP'),d=pool('DM');
  try {
    if(!(await o.query("SELECT 1 FROM public.mmet_schema_migrations WHERE name='oltp/03_seed/04_poblamiento_operativo.sql'")).rowCount) throw Error('El origen no fue instalado con el poblamiento sintético de db');
    if(Number((await d.query('SELECT count(*) n FROM dm.etl_log_ejecuciones')).rows[0].n)!==0) throw Error('El DM debe estar vacío para publicar la historia sintética inicial');
    const base={};const source=await o.connect();
    try {
      await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      for(const [table,columns] of Object.entries(ETL_SOURCE_COLUMNS)) base[table]=(await source.query(`SELECT ${columns} FROM dbo.${table==='programas'?'programas_resumen':table}`)).rows;
      await source.query('COMMIT');
    } finally {source.release();}
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Lima'});
    for(const cut of [...new Set(['2026-07-01','2026-10-15','2026-11-05','2026-11-23',today])].filter(c=>c<=today).sort()) {
      const snapshot=structuredClone(base);snapshot._captured_at=cut+'T23:59:00-05:00';
      for(const p of snapshot.programas) {
        const inicio=new Date(p.fecha_inicio).toISOString().slice(0,10),fin=new Date(p.fecha_cierre).toISOString().slice(0,10);
        p.estado_programa=cut<inicio?'PLANIFICADO':cut<=fin?'ACTIVO':'FINALIZADO';
      }
      const c=await d.connect();
      try {
        await c.query('BEGIN');
        const id=(await c.query('SELECT dm.ejecutar_etl($1::DATE,$2::JSONB) id',[cut,JSON.stringify(snapshot)])).rows[0].id;
        const log=(await c.query('SELECT estado,mensaje FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1',[id])).rows[0];
        if(log.estado!=='EXITOSO') throw Error(cut+': '+log.mensaje);
        await c.query("UPDATE dm.etl_log_ejecuciones SET mensaje='Demostración: historia sintética generada, no observaciones reales' WHERE id_ejecucion_etl=$1",[id]);
        await c.query('COMMIT');console.log('Corte sintético publicado:',cut);
      } catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    }
  }finally{await o.end();await d.end();}
}
module.exports={demoCuts};
if(require.main===module) {
  if(!process.argv.includes('--synthetic')) throw Error('Requiere --synthetic explícito. No se aplica a datos reales.');
  demoCuts().catch(e=>{console.error(e.message);process.exitCode=1;});
}
