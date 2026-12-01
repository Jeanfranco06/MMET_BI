import type { FiltrosResponse } from './api';

export type Program = FiltrosResponse['programas'][number];
export type ProgramSelection = { programa: string; practica: string };
export const emptyProgramSelection: ProgramSelection = { programa: '', practica: '' };

export function normalizeProgramSelection(programs: Program[], semester: string, selection: ProgramSelection): ProgramSelection {
  const available = programs.filter(p => !semester || p.periodo_academico === semester);
  const selected = available.find(p => String(p.id_programa) === selection.programa);
  // Never guess the technique from a program's code or from another historical cut.
  if (selected && selected.id_practica_principal != null && selected.relacion_practica !== 'AMBIGUA') {
    return { programa: String(selected.id_programa), practica: String(selected.id_practica_principal) };
  }
  const practice = available.some(p => p.id_practica_principal != null && String(p.id_practica_principal) === selection.practica)
    ? selection.practica : '';
  return { programa: '', practica: practice };
}

export function practiceLabel(practice: { codigo_practica: string; nombre_practica: string }) {
  return `${practice.codigo_practica} · ${practiceName(practice.nombre_practica)}`;
}

export function practiceName(name: string | null | undefined) {
  return name?.toUpperCase() === 'MIXTO' ? 'Combinación de técnicas' : name || '—';
}
