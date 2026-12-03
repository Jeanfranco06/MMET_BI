import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { ETL_SOURCE_COLUMNS } from './etl-snapshot';

@Injectable()
export class EtlService {
  constructor(private readonly db: DatabaseService) {}

  async run(cut: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cut) || !Number.isFinite(Date.parse(cut)) || new Date(cut).toISOString().slice(0, 10) !== cut)
      throw new BadRequestException('Fecha de corte inválida.');

    // Vía rápida directa en BD (solo si postgres_fdw y stg_oltp están configurados en mmet_bi_dm)
    const target = await this.db.beginDmTransaction();
    try {
      const hasFdw = await target.client.query(
        `SELECT 1
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'dm' AND p.proname = 'ejecutar_etl_fdw'
           AND EXISTS (
             SELECT 1 FROM information_schema.foreign_tables
             WHERE foreign_table_schema = 'stg_oltp' AND foreign_table_name = 'estudiantes'
           )
         LIMIT 1`,
      );
      if (hasFdw.rows.length > 0) {
        const load = await target.client.query('SELECT dm.ejecutar_etl_fdw($1::date) AS id', [cut]);
        const id = load.rows[0].id;
        const logs = await target.client.query('SELECT * FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1', [id]);
        const incidents = await target.client.query('SELECT * FROM dm.etl_incidencias_calidad WHERE id_ejecucion_etl=$1 ORDER BY id_incidencia', [id]);
        await target.commit();
        if (logs.rows[0].estado !== 'EXITOSO')
          throw new BadRequestException(logs.rows[0].mensaje);
        return { ok: true, ejecucion: logs.rows[0], incidencias: incidents.rows };
      }
      await target.rollback();
    } catch (e) {
      await target.rollback();
      throw e;
    }

    // Fallback legado: EXTRACCIÓN en memoria + JSON (para entornos sin postgres_fdw)
    const source = await this.db.beginTransaction();
    const snapshot: Record<string, any> = {};
    try {
      await source.client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      snapshot._captured_at = (await source.client.query('SELECT CURRENT_TIMESTAMP AS captured')).rows[0].captured;
      for (const [table, columns] of Object.entries(ETL_SOURCE_COLUMNS))
        snapshot[table] = (await source.client.query(`SELECT ${columns} FROM dbo.${table === 'programas' ? 'programas_resumen' : table}`)).rows;
      await source.commit();
    } catch (e) {
      await source.rollback();
      throw e;
    }

    const dmTx = await this.db.beginDmTransaction();
    try {
      const load = await dmTx.client.query('SELECT dm.ejecutar_etl($1::date,$2::jsonb) AS id', [cut, JSON.stringify(snapshot)]);
      const id = load.rows[0].id;
      const logs = await dmTx.client.query('SELECT * FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1', [id]);
      const incidents = await dmTx.client.query('SELECT * FROM dm.etl_incidencias_calidad WHERE id_ejecucion_etl=$1 ORDER BY id_incidencia', [id]);
      await dmTx.commit();
      if (logs.rows[0].estado !== 'EXITOSO')
        throw new BadRequestException(logs.rows[0].mensaje);
      return { ok: true, ejecucion: logs.rows[0], incidencias: incidents.rows };
    } catch (e) {
      await dmTx.rollback();
      throw e;
    }
  }
}
