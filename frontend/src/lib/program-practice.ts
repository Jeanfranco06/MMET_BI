import type { FiltrosResponse } from './api';

export type Program = FiltrosResponse['programas'][number];
export type ProgramSelection = { programa: string; practica: string };
export const emptyProgramSelection: ProgramSelection = { programa: '', practica: '' };

export function normalizeProgramSelection(programs: Program[], semester: string, selection: ProgramSelection): ProgramSelection {
  const available = programs.filter(p => !semester || p.periodo_academico === semester);
  const selected = available.find(p => String(p.id_programa) === selection.programa);
  // Never guess the technique from a program's code or from another historical cut.
  if (selected && selected.codigo_intervencion) {
    return { programa: String(selected.id_programa), practica: String(selected.codigo_intervencion) };
  }
  const practice = available.some(p => p.codigo_intervencion && String(p.codigo_intervencion) === selection.practica)
    ? selection.practica : '';
  return { programa: '', practica: practice };
}

// An explicit program change replaces both filters. Normalization alone must
// still preserve an intervention selected manually while viewing all programs.
export function selectProgram(programs: Program[], semester: string, programa: string): ProgramSelection {
  return normalizeProgramSelection(programs, semester, { programa, practica: '' });
}

export function practiceLabel(practice: { codigo_intervencion: string; nombre_intervencion: string }) {
  return `${practice.codigo_intervencion} · ${practiceName(practice.nombre_intervencion)}`;
}

export function practiceName(name: string | null | undefined) {
  return name?.toUpperCase() === 'MIXTO' ? 'Combinación de técnicas' : name || '—';
}
