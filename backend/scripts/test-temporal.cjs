require('./connection.cjs');
const { spawnSync } = require('node:child_process');
if (!/test/i.test(process.env.DM_PG_DATABASE || '')) throw Error('Configure DM_PG_DATABASE con una base test ya migrada.');
const result = spawnSync(process.execPath, ['--test','test/etl-scd2-vigencia.test.cjs'], {stdio:'inherit',env:{...process.env,RUN_TEMPORAL_INTEGRATION:'1'}});
process.exitCode = result.status ?? 1;
