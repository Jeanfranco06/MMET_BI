import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { ETL_SOURCE_COLUMNS } from './etl-snapshot';
@Injectable()
export class EtlService {
    constructor(private readonly db: DatabaseService) { }
    // COORDINACIÓN (NestJS): publica continuidad, cumplimiento y resultados para un corte.
    // La fecha es obligatoria aquí; OperacionService o el script CLI asignan el valor por defecto.
    // El motor SQL ejecuta las consultas; este proceso coordina y transporta los registros.
    async run(cut: string) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cut) || !Number.isFinite(Date.parse(cut)) || new Date(cut).toISOString().slice(0, 10) !== cut)
            throw new BadRequestException('Fecha de corte inválida.');
        // EXTRACCIÓN: conexión OLTP. Esta transacción es independiente de la del destino.
        const source = await this.db.beginTransaction();
        const snapshot: Record<string, any> = {};
        try {
            // Todas las lecturas observan la misma instantánea del origen, sin modificarlo.
            await source.client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
            snapshot._captured_at = (await source.client.query('SELECT CURRENT_TIMESTAMP AS captured')).rows[0].captured;
            // PostgreSQL OLTP ejecuta los SELECT y NestJS acumula todas sus filas en memoria.
            // Solo salen las columnas autorizadas; no hay filtro por corte, paginación ni streaming.
            // Si NestJS es local y el OLTP está en OCI, los registros llegan a esta computadora.
            for (const [table, columns] of Object.entries(ETL_SOURCE_COLUMNS))
                snapshot[table] = (await source.client.query(`SELECT ${columns} FROM dbo.${table === 'programas' ? 'programas_resumen' : table}`)).rows;
            // Cierra la lectura del origen antes de iniciar la carga. No hay transacción distribuida.
            await source.commit();
        }
        catch (e) {
            await source.rollback();
            throw e;
        }
        const target = await this.db.beginDmTransaction();
        try {
            // TRANSFORMACIÓN Y CARGA: envía el snapshot completo como JSON, sin archivo intermedio.
            // $1 = fecha de corte; $2 = registros del origen. La FUNCIÓN PL/pgSQL está definida
            // en sql_postgres/13_etl_composicion.sql y se ejecuta en PostgreSQL DM, no dentro de NestJS.
            // Si el DM está en OCI, aquí los registros viajan desde este proceso hacia la nube.
            const load = await target.client.query('SELECT dm.ejecutar_etl($1::date,$2::jsonb) AS id', [cut, JSON.stringify(snapshot)]);
            const id = load.rows[0].id;
            // AUDITORÍA: la función devuelve un ID incluso si capturó un error de transformación.
            const logs = await target.client.query('SELECT * FROM dm.etl_log_ejecuciones WHERE id_ejecucion_etl=$1', [id]);
            const incidents = await target.client.query('SELECT * FROM dm.etl_incidencias_calidad WHERE id_ejecucion_etl=$1 ORDER BY id_incidencia', [id]);
            // CONFIRMACIÓN: publica la carga exitosa o conserva el log ERROR de un fallo capturado.
            // Se confirma antes de evaluar el estado para que esa auditoría no se pierda.
            await target.commit();
            if (logs.rows[0].estado !== 'EXITOSO')
                throw new BadRequestException(logs.rows[0].mensaje);
            return { ok: true, ejecucion: logs.rows[0], incidencias: incidents.rows };
        }
        catch (e) {
            // Ante un fallo previo al commit, revierte el destino. Si ya terminó, rollback() no actúa.
            await target.rollback();
            throw e;
        }
    }
}
