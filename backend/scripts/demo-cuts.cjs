// Publica historia SIMULADA exclusivamente sobre una instalación nueva del poblamiento sintético.
const {pool}=require('./connection.cjs');
const dateOnly=value=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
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
    const semesterEnds=Array.from({length:10},(_,i)=>{
      const year=2022+Math.floor(i/2),month=i%2===0?'06':'11';
      return `${year}-${month}-${month==='06'?'30':'30'}`;
    });
    for(const cut of [...new Set([...semesterEnds,'2026-11-23',today])].filter(c=>c<=today).sort()) {
      const snapshot=structuredClone(base);snapshot._captured_at=cut+'T23:59:00-05:00';
      const cutDate=new Date(`${cut}T12:00:00-05:00`);
      const cohortForId=id=>{
        const counts=[900,1000,1100,1200,1300,1400,1500,1600,1800,2200];let end=0;
        for(let i=0;i<counts.length;i++){end+=counts[i];if(id<=end)return i+1;}
        return 10;
      };
      const includedStudents=new Set(snapshot.estudiantes.filter(e=>{
        const id=Number(String(e.codigo_estudiante).match(/(\d+)$/)?.[1]||0),cohort=cohortForId(id);
        const enrollment=new Date(Date.UTC(2022+Math.floor((cohort-1)/2),(cohort%2===1?2:7),12));
        if(enrollment>cutDate)return false;
        const years=Math.max(0,Math.floor((Date.UTC(cutDate.getUTCFullYear(),cutDate.getUTCMonth(),cutDate.getUTCDate())-enrollment.getTime())/(365.2425*86400000)));
        e.edad_anios=Math.max(18,Number(e.edad_anios)-years);
        const semesters=Math.max(0,Math.floor((cutDate.getUTCFullYear()-enrollment.getUTCFullYear())*2+(cutDate.getUTCMonth()>=7?1:0)-(enrollment.getUTCMonth()>=7?1:0)));
        e.ciclo_academico=Math.min(10,1+semesters);
        return true;
      }).map(e=>Number(e.id_estudiante)));
      snapshot.estudiantes=snapshot.estudiantes.filter(e=>includedStudents.has(Number(e.id_estudiante)));
      const includedAssignments=new Set(snapshot.asignaciones.filter(a=>includedStudents.has(Number(a.id_estudiante))&&dateOnly(a.fecha_inscripcion)<=cut).map(a=>Number(a.id_asignacion)));
      snapshot.asignaciones=snapshot.asignaciones.filter(a=>includedAssignments.has(Number(a.id_asignacion)));
      snapshot.historial_estados_asignacion=snapshot.historial_estados_asignacion.filter(h=>includedAssignments.has(Number(h.id_asignacion)));
      const includedPrograms=new Set(snapshot.asignaciones.map(a=>Number(a.id_programa)));
      snapshot.programas=snapshot.programas.filter(p=>includedPrograms.has(Number(p.id_programa)));
      snapshot.programa_practicas=snapshot.programa_practicas.filter(x=>includedPrograms.has(Number(x.id_programa)));
      const includedSessions=new Set(snapshot.sesiones.filter(s=>includedPrograms.has(Number(s.id_programa))&&dateOnly(s.fecha_sesion)<=cut).map(s=>Number(s.id_sesion)));
      snapshot.sesiones=snapshot.sesiones.filter(s=>includedSessions.has(Number(s.id_sesion)));
      snapshot.historial_estados_sesion=snapshot.historial_estados_sesion.filter(h=>includedSessions.has(Number(h.id_sesion)));
      snapshot.asistencias=snapshot.asistencias.filter(a=>includedAssignments.has(Number(a.id_asignacion))&&includedSessions.has(Number(a.id_sesion)));
      snapshot.historial_asistencias=snapshot.historial_asistencias.filter(h=>includedAssignments.has(Number(h.id_asignacion))&&includedSessions.has(Number(h.id_sesion)));
      const includedOpportunities=new Set(snapshot.oportunidades_evaluacion.filter(x=>includedAssignments.has(Number(x.id_asignacion))).map(x=>Number(x.id_oportunidad)));
      snapshot.oportunidades_evaluacion=snapshot.oportunidades_evaluacion.filter(x=>includedOpportunities.has(Number(x.id_oportunidad)));
      snapshot.resultados_evaluacion=snapshot.resultados_evaluacion.filter(x=>includedOpportunities.has(Number(x.id_oportunidad))&&dateOnly(x.fecha_realizacion)<=cut);
      const includedEvents=new Set(snapshot.oportunidades_evaluacion.map(x=>Number(x.id_evento_indice)).filter(Boolean));
      snapshot.eventos_indice=snapshot.eventos_indice.filter(e=>includedEvents.has(Number(e.id_evento_indice)));
      for(const p of snapshot.programas) {
        const inicio=dateOnly(p.fecha_inicio),fin=dateOnly(p.fecha_cierre);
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
