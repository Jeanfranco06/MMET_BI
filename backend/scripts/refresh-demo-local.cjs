const fs=require('node:fs');
const path=require('node:path');
const {pool}=require('./connection.cjs');
const {backup}=require('./db-backup.cjs');
const {install,verify}=require('./db-install.cjs');
const {demoCuts}=require('./demo-cuts.cjs');

async function main(){
  const names={OLTP:'mmet_bi_oltp_demo_10s_20261203',DM:'mmet_bi_dm_demo_10s_20261203'};
  const old={OLTP:pool('OLTP'),DM:pool('DM')};
  const root=path.resolve(__dirname,'../..');
  const directory=path.join(root,'.local','demo-refresh-'+Date.now());
  const envFile=path.join(root,'backend','.env');
  const created=[];
  let activated=false;
  try {
    for(const prefix of ['OLTP','DM']){
      const c=old[prefix].options;
      if(c.host!=='127.0.0.1'||c.ssl) throw Error('Solo bases PostgreSQL locales');
      const admin=pool(prefix);admin.options.database='postgres';
      try {if((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[names[prefix]])).rowCount) throw Error('Ya existe '+names[prefix]);}
      finally{await admin.end();}
    }
    fs.mkdirSync(directory,{recursive:true});
    fs.copyFileSync(envFile,path.join(directory,'backend.env.before'));
    for(const prefix of ['OLTP','DM']) await backup(old[prefix],prefix,directory);
    for(const prefix of ['OLTP','DM']){
      const admin=pool(prefix);admin.options.database='postgres';
      try{await admin.query(`CREATE DATABASE "${names[prefix]}"`);created.push(names[prefix]);}finally{await admin.end();}
      process.env[prefix+'_PG_DATABASE']=names[prefix];
    }
    await install('OLTP',{seed:true});await install('DM');await demoCuts();
    await verify('OLTP');await verify('DM');
    const oltp=pool('OLTP');
    try{
      const counts=(await oltp.query(`SELECT
        (SELECT count(*) FROM dbo.estudiantes) estudiantes,
        (SELECT count(DISTINCT codigo_estudiante) FROM dbo.estudiantes) estudiantes_unicos,
        (SELECT count(*) FROM dbo.programas) programas,
        (SELECT count(*) FROM dbo.sesiones) sesiones,
        (SELECT count(*) FROM dbo.asignaciones) asignaciones,
        (SELECT count(*) FROM dbo.oportunidades_evaluacion) oportunidades,
        (SELECT count(*) FROM dbo.resultados_evaluacion) resultados,
        (SELECT count(*) FROM dbo.respuestas_evaluacion) respuestas`)).rows[0];
      const expected={estudiantes:14000,estudiantes_unicos:14000,programas:510,sesiones:5100,asignaciones:15180,oportunidades:45320,resultados:40196,respuestas:534660};
      for(const [key,value] of Object.entries(expected))if(Number(counts[key])!==value)throw Error(`Poblamiento incoherente en ${key}: ${counts[key]} (esperado ${value})`);
      const invalid=(await oltp.query(`SELECT count(*) n FROM dbo.programas p
        LEFT JOIN dbo.programa_practicas pp USING(id_programa)
        GROUP BY p.id_programa HAVING count(pp.id_practica)=0 OR count(pp.id_practica)>4`)).rowCount;
      if(invalid)throw Error('Hay programas sintéticos sin práctica o con composición inválida.');
      console.log('Poblamiento verificado:',counts);
    }finally{await oltp.end();}
    const dm=pool('DM');
    try{
      const rows=(await dm.query(`SELECT sk_tiempo_corte,
        (SELECT COUNT(*) FROM dm.hechocontinuidad h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.esevaluable=1) evaluables,
        (SELECT COUNT(*) FROM dm.hechocontinuidad h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.continua=1) continuan,
        (SELECT COUNT(*) FROM dm.hechoresultadosevaluacion h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.esreduccion=1) reducciones,
        (SELECT COUNT(*) FROM dm.hechoresultadosevaluacion h WHERE h.sk_tiempo_corte=t.sk_tiempo_corte AND h.esincremento=1) incrementos
        FROM (SELECT MAX(sk_tiempo_corte) sk_tiempo_corte FROM dm.hechocontinuidad) t`)).rows[0];
      if(Number(rows.evaluables)<5||Number(rows.reducciones)<10||Number(rows.incrementos)<10) throw Error('Distribución sintética insuficientemente variada: '+JSON.stringify(rows));
      const cuts=Number((await dm.query('SELECT count(*) n FROM dm.etl_log_ejecuciones WHERE estado=\'EXITOSO\'')).rows[0].n);
      if(cuts!==12)throw Error(`La historia esperada tiene 12 cortes; se encontraron ${cuts}.`);
      console.log('Distribución verificada:',rows);
    }finally{await dm.end();}
    let content=fs.readFileSync(envFile,'utf8');
    for(const prefix of ['OLTP','DM']) content=content.replace(new RegExp('^'+prefix+'_PG_DATABASE=.*$','m'),prefix+'_PG_DATABASE='+names[prefix]);
    fs.writeFileSync(envFile+'.refresh',content);fs.renameSync(envFile+'.refresh',envFile);
    activated=true;
    console.log('Bases nuevas activadas. Bases anteriores conservadas. Respaldos:',directory);
  }catch(error){
    if(!activated)for(const name of created.reverse()){
      const admin=pool('OLTP');admin.options.database='postgres';
      try{await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);}catch{}
      finally{await admin.end();}
    }
    throw error;
  }finally{await Promise.all(Object.values(old).map(p=>p.end()));}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
