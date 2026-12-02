export type VersionRow = { id_version_instrumento?: number | null; sk_instrumento?: number; version_instrumento?: string; codigo_instrumento?: string };
export const versionLabel = (r: VersionRow) => r.id_version_instrumento === null
  ? 'Legado sin versión de formulario identificada'
  : r.version_instrumento || 'Legado sin versión identificada';

export function resolveInstrumentVersion<T extends VersionRow>(rows: T[], chosen: string, instrumento?: string) {
  const candidates = rows.filter(r => !instrumento || r.codigo_instrumento === instrumento);
  const options = [...new Map(candidates.map(r => [String(r.sk_instrumento), r])).values()];
  const value = options.length === 1 ? String(options[0].sk_instrumento)
    : options.some(r => String(r.sk_instrumento) === chosen) ? chosen : '';
  return { value, options, rows: candidates.filter(r => String(r.sk_instrumento) === value) };
}
