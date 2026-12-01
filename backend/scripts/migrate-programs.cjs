const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {spawnSync}=require('node:child_process');
const {pool}=require('./connection.cjs');
const root=path.resolve(__dirname,'../../sql_postgres');
async function apply(db,file,context){const c=await db.connect();try{
 const sql=fs.readFileSync(path.join(root,file),'utf8');const hash=crypto.createHash('sha256').update(sql).digest('hex');
 await c.query('CREATE TABLE IF NOT EXISTS public.mmet_schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
 const old=(await c.query('SELECT checksum FROM public.mmet_schema_migrations WHERE name=$1',[file])).rows[0];
 if(old){if(old.checksum!==hash)throw Error('Checksum distinto: '+file);return;}
 await c.query('BEGIN');if(context)await c.query("SELECT set_config('mmet.programas',$1,true)",[JSON.stringify(context)]);
 await c.query(sql.replace(/^BEGIN;\s*$/gm,'').replace(/^COMMIT;\s*$/gm,''));
 await c.query('INSERT INTO public.mmet_schema_migrations(name,checksum) VALUES($1,$2)',[file,hash]);await c.query('COMMIT');console.log('Aplicado:',file);
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function fingerprint(db,table,exclude=[],where=''){const subtract=exclude.map(x=>` - '${x}'`).join('');return (await db.query(`SELECT count(*) n,md5(COALESCE(jsonb_agg(to_jsonb(t)${subtract} ORDER BY to_jsonb(t)${subtract})::text,'[]')) hash FROM ${table} t ${where}`)).rows[0];}
async function snapshot(o,d){const facts={};for(const table of ['HechoContinuidad','HechoCumplimientoEvaluaciones','HechoResultadosEvaluacion'])facts[table]=await fingerprint(d,'dm.'+table,['sk_practica']);
 for(const table of ['estudiantes','asignaciones','sesiones','asistencias','eventos_indice','oportunidades_evaluacion','resultados_evaluacion','respuestas_evaluacion','respuestas_borrador','instrumento_versiones'])facts['oltp.'+table]=await fingerprint(o,'dbo.'+table);
 facts['oltp.programas']=await fingerprint(o,'dbo.programas',['id_practica_principal']);
 facts['oltp.tecnicas']=await fingerprint(o,'dbo.cat_practicas',['es_mixto'],"WHERE codigo_practica<>'MIXTO'");
 facts['dm.programas']=await fingerprint(d,'dm.DimPrograma',['codigo_intervencion','nombre_intervencion']);
 facts['dm.tecnicas']=await fingerprint(d,'dm.DimPractica',['es_mixto','tipo_practica'],"WHERE codigo_practica<>'MIXTO'");
 return facts;}
function dumpBinary(){if(process.env.PG_DUMP_PATH)return process.env.PG_DUMP_PATH;const profile=path.resolve(__dirname,'../../.local/postgres-local.json');if(fs.existsSync(profile))return path.resolve(__dirname,'../../',JSON.parse(fs.readFileSync(profile,'utf8')).bin,'pg_dump.exe');return 'pg_dump';}
async function backup(db,prefix,dir){fs.mkdirSync(dir,{recursive:true});const filename=path.join(dir,prefix.toLowerCase()+'.dump');if(fs.existsSync(filename))throw Error('El respaldo ya existe: use otro directorio');
 const config=db.options;const ssl=config.ssl;const env={...process.env,PGHOST:config.host,PGPORT:String(config.port),PGUSER:config.user,PGPASSWORD:config.password,PGDATABASE:config.database,PGSSLMODE:ssl?(ssl.rejectUnauthorized===false?'require':'verify-full'):'disable'};
 if(process.env[`${prefix}_PG_CA_FILE`])env.PGSSLROOTCERT=process.env[`${prefix}_PG_CA_FILE`];
 if(process.env[`${prefix}_PG_SERVERNAME`]){env.PGHOSTADDR=config.host;env.PGHOST=process.env[`${prefix}_PG_SERVERNAME`];}
 const r=spawnSync(dumpBinary(),['--format=custom','--file',filename],{env,encoding:'utf8'});if(r.status!==0)throw Error('No se completó respaldo '+prefix+': '+(r.error?.message||r.stderr));console.log('Respaldo:',filename);}
async function migrate({backupDir,skipBackup=false}={}){const o=pool('OLTP'),d=pool('DM');try{
 const complete=(await o.query("SELECT 1 FROM information_schema.columns WHERE table_schema='dbo' AND table_name='programas' AND column_name='id_practica_principal'")).rowCount===0;
 if(complete){for(const [db,file] of [[o,'11_programa_practicas.sql'],[d,'12_intervencion_programa_dm.sql'],[d,'13_etl_composicion.sql'],[o,'14_retirar_clasificacion_tecnicas.sql']]){
  const r=(await db.query('SELECT checksum FROM public.mmet_schema_migrations WHERE name=$1',[file])).rows[0];if(!r||r.checksum!==crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file),'utf8')).digest('hex'))throw Error('Migración incompleta o checksum distinto: '+file);
 }console.log('Composición de programas ya migrada.');return;}
 if(skipBackup){if(![o.options.database,d.options.database].every(n=>/test/i.test(n)))throw Error('Solo bases test pueden omitir respaldos');}
 else{if(!backupDir)throw Error('Indique --backup-dir con un directorio nuevo. Detenga API y ETL antes de migrar.');await backup(o,'OLTP',backupDir);await backup(d,'DM',backupDir);}
 const before=await snapshot(o,d);
 if(backupDir)fs.writeFileSync(path.join(backupDir,'antes.json'),JSON.stringify(before,null,2));
 await apply(o,'11_programa_practicas.sql');
 const programs=(await o.query('SELECT id_programa,codigo_intervencion,nombre_intervencion,practicas FROM dbo.programas_resumen ORDER BY id_programa')).rows;
 await apply(d,'12_intervencion_programa_dm.sql',programs);await apply(d,'13_etl_composicion.sql');await apply(o,'14_retirar_clasificacion_tecnicas.sql');
 const after=await snapshot(o,d);if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Fallo de conservación de datos. Mantenga mantenimiento y restaure ambos respaldos.');
 if(backupDir)fs.writeFileSync(path.join(backupDir,'verificacion.json'),JSON.stringify({before,after},null,2));
 console.log('Migración verificada: hechos y datos operativos conservados.');
 }finally{await Promise.all([o.end(),d.end()]);}}
module.exports={migrate,snapshot,backup};
if(require.main===module){const i=process.argv.indexOf('--backup-dir');migrate({backupDir:i>=0?path.resolve(process.argv[i+1]):undefined,skipBackup:process.argv.includes('--test-only-no-backup')}).catch(e=>{console.error(e.message);process.exitCode=1;});}
