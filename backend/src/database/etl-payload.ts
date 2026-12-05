import { ETL_SOURCE_COLUMNS } from './etl-snapshot';

/** Same complete snapshot, with column names declared once in the SQL parser. */
export function compactEtlSnapshot(snapshot: Record<string, any>) {
  const payload: Record<string, any> = {
    _captured_at: snapshot._captured_at,
    _formato: 'filas-v1',
  };
  for (const [table, names] of Object.entries(ETL_SOURCE_COLUMNS)) {
    if (!Array.isArray(snapshot[table])) {
      throw new Error(`Falta la fuente del snapshot: ${table}`);
    }
    const columns = names.split(',');
    payload[table] = snapshot[table].map((row: Record<string, any>) =>
      columns.map(column => row[column] ?? null),
    );
  }
  return payload;
}
