import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { ETL_SOURCE_COLUMNS } from './etl-snapshot';

@Injectable()
export class EtlService {
  constructor(private readonly db: DatabaseService) {}

  async run(cut: string, options?: { soloActivos?: boolean }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cut) || !Number.isFinite(Date.parse(cut)) || new Date(cut).toISOString().slice(0, 10) !== cut)
      throw new BadRequestException('Fecha de corte inválida.');

    const soloActivos = Boolean(options?.soloActivos);
    const transport = process.env.ETL_TRANSPORT || 'snapshot';
    if (!['snapshot','fdw'].includes(transport)) throw new BadRequestException('ETL_TRANSPORT debe ser snapshot o fdw.');
    if (transport === 'fdw') {
      const target = await this.db.beginDmTransaction();
      try {
        const required = Object.keys(ETL_SOURCE_COLUMNS);
        const existing = await target.client.query(
          "SELECT foreign_table_name FROM information_schema.foreign_tables WHERE foreign_table_schema='stg_oltp'");
        if (required.some(name => !existing.rows.some(row => row.foreign_table_name === name)))
          throw new BadRequestException('FDW incompleto: configure todas las tablas y permisos antes de activar ETL_TRANSPORT=fdw.');
        for (const name of required) await target.client.query('SELECT 1 FROM stg_oltp.'+name+' LIMIT 0');
        const id = (await target.client.query('SELECT dm.ejecutar_etl_fdw($1::date, $2::boolean) AS id', [cut, soloActivos])).rows[0].id;
        const logs = await target.client.query('SELECT * FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1',[id]);
        const incidents = await target.client.query('SELECT * FROM dm.etl_incidencias_calidad WHERE id_ejecucion_etl=$1',[id]);
        await target.commit();
        if (logs.rows[0].estado !== 'EXITOSO') throw new BadRequestException(logs.rows[0].mensaje);
        return {ok:true,ejecucion:logs.rows[0],incidencias:incidents.rows};
      } catch(error) {await target.rollback();throw error;}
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
