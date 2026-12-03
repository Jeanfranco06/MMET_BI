const {spawnSync}=require('node:child_process');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const environment={...process.env,OLTP_PG_DATABASE:'mmet_test_oltp_plan',DM_PG_DATABASE:'mmet_test_dm_plan'};
function run(args,env=environment) {
  const r=spawnSync(process.execPath,args,{cwd:root,env,stdio:'inherit'});
  if(r.status!==0) throw Error('Comprobación fallida: '+args.join(' '));
}
try {
  // test-db rechaza cualquier nombre que no cumpla *_test_* antes de recrear.
  run(['scripts/test-db.cjs','--demo','--reset']);
  run(['scripts/demo-cuts.cjs','--synthetic']);
  run(['--test','test/*.test.cjs']);
  run(['--test','--test-concurrency=1',
    'test/programas.integration.cjs','test/sesiones.integration.cjs',
    'test/cuestionarios-secuencia.integration.cjs','test/evento-pcl5-automatico.integration.cjs',
    'test/etl-scd2-vigencia.test.cjs','test/analytics-reports.local-read.test.cjs'],
    {...environment,RUN_PROGRAMS_INTEGRATION:'1',RUN_SESSIONS_INTEGRATION:'1',RUN_SEQUENCE_INTEGRATION:'1',RUN_EVENT_PCL5_INTEGRATION:'1',RUN_TEMPORAL_INTEGRATION:'1',RUN_REPORT_READ_INTEGRATION:'1'});
  run(['--test','test/db-canonical.test.cjs'],{...environment,RUN_DB_CANONICAL_TEST:'1'});
  console.log('Plan db: verificaciones completas sobre bases de prueba');
}catch(e){console.error(e.message);process.exitCode=1;}
