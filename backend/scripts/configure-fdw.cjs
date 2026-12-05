// Ejecutar con un administrador del DM; credenciales del origen solo por entorno.
const {pool}=require('./connection.cjs');
const {randomBytes}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {parseEnv}=require('node:util');
const quote=v=>"'"+String(v).replace(/'/g,"''")+"'";
const ident=v=>'"'+String(v).replace(/"/g,'""')+'"';

async function configureOci() {
  const profile = name => parseEnv(readFileSync(resolve(__dirname, '..', name), 'utf8'));
  const runtime = profile('.env.oci.local');
  const admin = profile('.env.oci-admin.local');
  for (const prefix of ['OLTP', 'DM']) {
    for (const settings of [runtime, admin]) {
      if (settings[prefix+'_PG_HOST'] !== '127.0.0.1' ||
          settings[prefix+'_PG_SSL'] !== 'true' ||
          !settings[prefix+'_PG_PORT'] || !settings[prefix+'_PG_USER'] || !settings[prefix+'_PG_PASSWORD'])
        throw new Error('Los perfiles OCI requieren el túnel local, TLS y credenciales explícitas.');
    }
    if (!runtime[prefix+'_PG_DATABASE'] || admin[prefix+'_PG_PORT'] !== runtime[prefix+'_PG_PORT'])
      throw new Error('Verifique que ambos perfiles usen el mismo túnel y que el perfil operativo indique las bases.');
    admin[prefix+'_PG_DATABASE'] = runtime[prefix+'_PG_DATABASE'];
  }
  if (admin.OLTP_PG_DATABASE === admin.DM_PG_DATABASE)
    throw new Error('El OLTP y el Data Mart deben ser bases distintas.');

  const source = pool('OLTP', admin);
  const target = pool('DM', admin);
  const reader = 'mmet_fdw_reader_' + randomBytes(8).toString('hex');
  const password = randomBytes(32).toString('base64url');
  const login = runtime.DM_PG_USER;
  const server = 'srv_mmet_bi_oltp';
  const {ETL_SOURCE_COLUMNS} = require('../dist/database/etl-snapshot');
  const sourceColumns = Object.entries(ETL_SOURCE_COLUMNS).map(([table, columns]) => [
    table,
    columns.split(',').filter(column =>
      table !== 'programas' || !['codigo_intervencion', 'nombre_intervencion'].includes(column)),
  ]);
  let readerCommitted = false;
  let installationCommitted = false;

  try {
    const probe = await source.connect();
    let fdwHost;
    let port;
    try {
      const names = probe.connection.stream.getPeerCertificate().subjectaltname || '';
      fdwHost = names.split(', ').filter(name => name.startsWith('DNS:')).map(name => name.slice(4)).find(name =>
        /^primary\.[a-z0-9]+\.postgresql\.[a-z0-9-]+\.oci\.oraclecloud\.com$/i.test(name));
      ({port} = (await probe.query('SELECT inet_server_port() AS port')).rows[0]);
      if (!fdwHost || !port)
        throw new Error('No se pudo obtener el FQDN primario de OCI desde el certificado del OLTP.');
    } finally {
      probe.release();
    }
    const dm = await target.connect();
    try {
      await dm.query('BEGIN');
      await dm.query("SET LOCAL statement_timeout = '25s'");
      const {ready, configured, stageExists} = (await dm.query(`
        SELECT to_regprocedure('dm.ejecutar_etl_fdw(date,boolean)') IS NOT NULL AS ready,
               EXISTS (SELECT 1 FROM pg_foreign_server WHERE srvname=$1) AS configured,
               to_regnamespace('stg_oltp') IS NOT NULL AS "stageExists"
      `, [server])).rows[0];
      if (!ready) throw new Error('El Data Mart no tiene instalada la función canónica de FDW.');
      if (configured || stageExists) throw new Error('Ya existe una configuración FDW. Revísela antes de volver a instalar.');
      try {
        await dm.query('CREATE EXTENSION IF NOT EXISTS postgres_fdw');
      } catch (error) {
        if (/not allowed/i.test(error.message))
          throw new Error('Habilite postgres_fdw en la configuración del sistema en Oracle Cloud.');
        throw error;
      }

      const oltp = await source.connect();
      try {
        await oltp.query('BEGIN');
        await oltp.query(`CREATE ROLE ${ident(reader)} LOGIN PASSWORD ${quote(password)}`);
        await oltp.query(`ALTER ROLE ${ident(reader)} SET default_transaction_read_only = on`);
        await oltp.query(`GRANT CONNECT ON DATABASE ${ident(admin.OLTP_PG_DATABASE)} TO ${ident(reader)}`);
        await oltp.query(`GRANT USAGE ON SCHEMA dbo TO ${ident(reader)}`);
        for (const [table, fields] of sourceColumns) {
          await oltp.query(`GRANT SELECT (${fields.map(ident).join(', ')}) ON dbo.${ident(table)} TO ${ident(reader)}`);
        }
        await oltp.query('COMMIT');
        readerCommitted = true;
      } catch (error) {
        await oltp.query('ROLLBACK');
        throw error;
      } finally {
        oltp.release();
      }

      await dm.query(`CREATE SERVER ${server} FOREIGN DATA WRAPPER postgres_fdw
        OPTIONS (host ${quote(fdwHost)}, port ${quote(port)}, dbname ${quote(admin.OLTP_PG_DATABASE)},
                 sslmode 'require', fetch_size '5000', connect_timeout '10')`);
      const {user: owner} = (await dm.query('SELECT current_user AS user')).rows[0];
      const mapping = `SERVER ${server} OPTIONS (user ${quote(reader)}, password ${quote(password)})`;
      await dm.query(`CREATE USER MAPPING FOR ${ident(owner)} ${mapping}`);
      await dm.query('CREATE SCHEMA stg_oltp');
      try {
        await dm.query(`IMPORT FOREIGN SCHEMA dbo LIMIT TO (${Object.keys(ETL_SOURCE_COLUMNS).map(ident).join(', ')})
          FROM SERVER ${server} INTO stg_oltp`);
      } catch (error) {
        if (error.code === '57014')
          throw new Error('La importación FDW agotó 25 segundos al intentar conectar con el OLTP en OCI.');
        const detail = String(error.detail || '').replaceAll(password, '[redactado]');
        if (error.code === '08001' && detail)
          throw new Error(`El Data Mart no pudo conectarse al OLTP por FDW. ${detail}`);
        throw error;
      }
      if (login !== owner) {
        await dm.query(`CREATE USER MAPPING FOR ${ident(login)} ${mapping}`);
        await dm.query(`DROP USER MAPPING FOR ${ident(owner)} SERVER ${server}`);
      }
      await dm.query(`GRANT USAGE ON FOREIGN SERVER ${server} TO ${ident(login)}`);
      await dm.query(`GRANT USAGE ON SCHEMA stg_oltp TO ${ident(login)}`);
      await dm.query(`GRANT SELECT ON ALL TABLES IN SCHEMA stg_oltp TO ${ident(login)}`);
      await dm.query('COMMIT');
      installationCommitted = true;
    } catch (error) {
      await dm.query('ROLLBACK');
      throw error;
    } finally {
      dm.release();
    }
    console.log('FDW configurado en OCI. El transporte del backend queda pendiente de validación.');
  } finally {
    try {
      if (readerCommitted && !installationCommitted) {
        try {
          // Revocar como otorgante también funciona bajo el administrador gestionado de OCI.
          const revokes = sourceColumns.map(([table, fields]) =>
            `REVOKE SELECT (${fields.map(ident).join(', ')}) ON dbo.${ident(table)} FROM ${ident(reader)}`);
          revokes.push(`REVOKE USAGE ON SCHEMA dbo FROM ${ident(reader)}`,
            `REVOKE CONNECT ON DATABASE ${ident(admin.OLTP_PG_DATABASE)} FROM ${ident(reader)}`,
            `DROP ROLE ${ident(reader)}`);
          await source.query(revokes.join('; '));
        } catch {
          console.error(`No se pudo retirar el rol de instalación ${reader}. Revíselo en el OLTP.`);
        }
      }
    } finally {
      await Promise.all([source.end(), target.end()]);
    }
  }
}
async function configure(){
 const source=pool('OLTP'),target=pool('DM');
 try {
  const user=process.env.FDW_OLTP_USER,password=process.env.FDW_OLTP_PASSWORD;
  if(!user||!password)throw Error('Defina FDW_OLTP_USER y FDW_OLTP_PASSWORD para un usuario de lectura del OLTP.');
  const {ETL_SOURCE_COLUMNS}=require('../dist/database/etl-snapshot');
  const c=await target.connect();
  try {
   await c.query('BEGIN');
   await c.query('CREATE EXTENSION IF NOT EXISTS postgres_fdw');
   if((await c.query("SELECT 1 FROM pg_foreign_server WHERE srvname='srv_mmet_bi_oltp'")).rowCount)throw Error('El servidor FDW ya existe. Revise su configuración; no se elimina automáticamente.');
   const cfg=source.options;
   const sslmode=!cfg.ssl?'disable':cfg.ssl.rejectUnauthorized?'verify-full':'require';
   const options=[['host',cfg.host],['port',cfg.port],['dbname',cfg.database],['fetch_size','5000'],['sslmode',sslmode]];
   if(cfg.ssl&&process.env.OLTP_PG_CA_FILE)options.push(['sslrootcert',process.env.OLTP_PG_CA_FILE]);
   await c.query('CREATE SERVER srv_mmet_bi_oltp FOREIGN DATA WRAPPER postgres_fdw OPTIONS('+options.map(([k,v])=>k+' '+quote(v)).join(',')+')');
   const login=process.env.FDW_DM_LOGIN||target.options.user;
   await c.query('CREATE USER MAPPING FOR '+ident(login)+' SERVER srv_mmet_bi_oltp OPTIONS(user '+quote(user)+',password '+quote(password)+')');
   // El administrador necesita su propio mapeo para importar el catálogo del origen.
   const current=(await c.query('SELECT current_user u')).rows[0].u;
   if(current!==login)await c.query('CREATE USER MAPPING FOR CURRENT_USER SERVER srv_mmet_bi_oltp OPTIONS(user '+quote(user)+',password '+quote(password)+')');
   await c.query('CREATE SCHEMA IF NOT EXISTS stg_oltp');
   await c.query('IMPORT FOREIGN SCHEMA dbo LIMIT TO ('+Object.keys(ETL_SOURCE_COLUMNS).map(ident).join(',')+') FROM SERVER srv_mmet_bi_oltp INTO stg_oltp');
   await c.query('GRANT USAGE ON FOREIGN SERVER srv_mmet_bi_oltp TO '+ident(login));
   await c.query('GRANT USAGE ON SCHEMA stg_oltp TO mmet_dm_app,'+ident(login));
   await c.query('GRANT SELECT ON ALL TABLES IN SCHEMA stg_oltp TO mmet_dm_app,'+ident(login));
   await c.query('COMMIT');console.log('FDW configurado. Active ETL_TRANSPORT=fdw después de verificar equivalencia.');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
 }finally{await source.end();await target.end();}
}
module.exports={configure, configureOci};
if(require.main===module) {
  const mode = process.argv[2];
  const run = mode === '--oci' ? configureOci : configure;
  run().catch(error => {
    // Los errores SQL pueden contener datos de la conexión. Solo se muestra el estado.
    console.error(error.code
      ? `No se pudo configurar FDW (código ${error.code}). Revise el túnel, los permisos y el estado de OCI.`
      : error.message);
    process.exitCode=1;
  });
}
