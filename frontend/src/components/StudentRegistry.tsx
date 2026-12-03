'use client';
import { useEffect, useId, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, GraduationCap, RefreshCw, Search, ShieldAlert, UserPlus, UserRound, Users, X } from 'lucide-react';
import { api, type EstudianteOltpRow } from '@/lib/api';
import { ModalDialog } from './ModalDialog';
import { ResponsiveTable, type TableColumn } from './ResponsiveTable';
import { TableSkeleton } from './UiStates';
import styles from './StudentRegistry.module.css';

type Enrollment = Awaited<ReturnType<typeof api.getAsignacionesEstudiante>>[number];
const fullName = (s: EstudianteOltpRow) => s.nombres === 'No registrado' && s.apellidos === 'No registrado' ? 'Nombre no registrado' : s.apellidos + ', ' + s.nombres;
function EnrollmentHistory({ studentId }: { studentId: number }) {
  const [rows, setRows] = useState<Enrollment[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true; setLoading(true); setError('');
    api.getAsignacionesEstudiante(studentId).then(data => { if (current) setRows(data); }).catch(e => { if (current) setError(e.message || 'No se pudieron consultar las inscripciones.'); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [studentId, revision]);
  if (loading) return <p role="status" className={styles.help}>Consultando inscripciones…</p>;
  if (error) return <div role="alert" className={styles.error}>{error}<button type="button" onClick={() => setRevision(v => v + 1)}>Reintentar</button></div>;
  if (!rows.length) return <div className={styles.noEnrollment}><BookOpen size={23} aria-hidden="true" /><p>Este estudiante aún no tiene inscripciones.</p><span>Inscríbelo en un programa para generar sus evaluaciones PSS-10.</span></div>;
  return <ul className={styles.history}>{rows.map(row => {
    const current = row.es_programa_actual && ['INSCRITO','ACTIVO'].includes(row.estado_asignacion) && ['ACTIVO','PLANIFICADO'].includes(row.estado_programa);
    const states: Record<string,string> = { INSCRITO: 'Inscrito', ACTIVO: 'Activo', RETIRADO: 'Retirado', COMPLETADO: 'Completado', NO_INSCRITO: 'Programado' };
    return <li key={row.id_asignacion}><div><span className={styles.programCode}>{row.codigo_programa}</span><strong>{row.nombre_programa}</strong><small>{states[row.estado_asignacion] || row.estado_asignacion} · Programa {row.estado_programa.toLowerCase()}</small></div>{current && <span className={styles.current}>Vigente</span>}<dl><div><dt>Inicial</dt><dd>{row.ventana_inicial_inicio} al {row.ventana_inicial_fin}</dd></div><div><dt>Final</dt><dd>{row.ventana_final_inicio} al {row.ventana_final_fin}</dd></div></dl></li>;
  })}</ul>;
}
interface Props {
  students: EstudianteOltpRow[];
  pagination: { page: number; pageSize: number; totalRegistros: number; totalPaginas: number };
  loading: boolean; query: string; faculty: string; faculties: string[];
  onQuery: (value: string) => void; onFaculty: (value: string) => void;
  onSearch: () => void; onClear: () => void; onPage: (page: number) => void;
  onRefresh: () => void; onCreate: () => void; onEnroll: (student?: EstudianteOltpRow) => void; onEvent: (student: EstudianteOltpRow) => void;
}
export function StudentRegistry({ students, pagination, loading, query, faculty, faculties, onQuery, onFaculty, onSearch, onClear, onPage, onRefresh, onCreate, onEnroll, onEvent }: Props) {
  const uid = useId();
  const [selected, setSelected] = useState<EstudianteOltpRow | null>(null);
  const columns: TableColumn<EstudianteOltpRow>[] = [
    { key: 'student', header: 'Estudiante', isRowHeader: true, render: s => <div className={styles.identity}><span className={styles.avatar} aria-hidden="true"><UserRound size={18} /></span><div><strong>{fullName(s)}</strong><span className={styles.code}>{s.codigo_estudiante}</span><span className={styles.email}>{s.correo_institucional || 'Correo no registrado'}</span></div></div> },
    { key: 'academic', header: 'Información académica', render: s => <div className={styles.academic}><strong>{s.facultad}</strong><span>{s.carrera}</span><small>Ciclo {s.ciclo_academico} · {s.edad_anios} años</small></div> },
    { key: 'programs', header: 'Inscripciones', render: s => <div className={styles.enrollments}><span data-empty={s.programas_inscritos === 0}>{s.programas_inscritos === 0 ? 'Sin inscripciones' : s.programas_inscritos + (s.programas_inscritos === 1 ? ' programa' : ' programas')}</span><small>Historial registrado</small></div> },
    { key: 'actions', header: 'Gestión', render: s => <div className={styles.rowActions}><button type="button" aria-label={'Ver ficha de ' + s.codigo_estudiante} onClick={() => setSelected(s)}>Ver ficha<ChevronRight size={14} aria-hidden="true" /></button><button type="button" aria-label={'Inscribir a ' + s.codigo_estudiante} onClick={() => onEnroll(s)}><BookOpen size={14} aria-hidden="true" />Inscribir</button></div> },
  ];
  return <div className={styles.registry}>
    <header className={styles.header}><div><p className={styles.eyebrow}>COMUNIDAD UNIVERSITARIA</p><h1>Estudiantes e inscripciones</h1><p>Consulta el padrón, revisa la participación y gestiona las inscripciones.</p></div><div className={styles.headerActions}><button type="button" onClick={onRefresh} disabled={loading} aria-label="Actualizar estudiantes"><RefreshCw size={17} className={loading ? styles.spinning : ''} aria-hidden="true" /></button><button type="button" onClick={() => onEnroll()}><BookOpen size={16} aria-hidden="true" />Inscribir</button><button type="button" className={styles.primary} onClick={onCreate}><UserPlus size={17} aria-hidden="true" />Registrar estudiante</button></div></header>
    <section className={styles.catalogue} aria-labelledby={uid + '-title'}>
      <div className={styles.catalogueTitle}><span><GraduationCap size={22} aria-hidden="true" /></span><div><h2 id={uid + '-title'}>Padrón de estudiantes</h2><p>{loading ? 'Consultando el padrón…' : pagination.totalRegistros.toLocaleString('es-PE') + ' estudiantes encontrados'}</p></div></div>
      <search aria-label="Buscar y filtrar estudiantes"><form onSubmit={e => { e.preventDefault(); onSearch(); }} className={styles.filters}>
        <div className={styles.search}><label htmlFor={uid + '-query'}>Buscar estudiante</label><div><Search size={17} aria-hidden="true" /><input id={uid + '-query'} name="buscar_estudiante" type="search" placeholder="Código, nombre, correo o carrera…" value={query} onChange={e => onQuery(e.target.value)} /></div></div>
        <div className={styles.faculty}><label htmlFor={uid + '-faculty'}>Facultad</label><select id={uid + '-faculty'} name="facultad" value={faculty} onChange={e => onFaculty(e.target.value)}><option value="">Todas las facultades</option>{faculties.map(f => <option key={f} value={f}>{f}</option>)}</select></div>
        <button type="submit" className={styles.primary} disabled={loading}>Buscar</button>{(query || faculty) && <button type="button" onClick={onClear} disabled={loading} aria-label="Limpiar búsqueda de estudiantes"><X size={17} aria-hidden="true" /></button>}
      </form></search>
      <div className={styles.results} role="status">{loading ? 'Cargando estudiantes…' : pagination.totalRegistros ? 'Mostrando ' + ((pagination.page - 1) * pagination.pageSize + 1) + '–' + Math.min(pagination.page * pagination.pageSize, pagination.totalRegistros) + ' de ' + pagination.totalRegistros.toLocaleString('es-PE') : 'Sin resultados para esta búsqueda.'}<span>Consulta las inscripciones desde «Ver ficha».</span></div>
      <div className={styles.tableArea}>{loading ? <TableSkeleton rows={5} /> : students.length ? <ResponsiveTable caption="Estudiantes registrados y su información académica" columns={columns} rows={students} rowKey={s => s.id_estudiante} /> : <div className={styles.empty}><Users size={30} aria-hidden="true" /><h3>No se encontraron estudiantes</h3><p>Prueba con otro código, nombre o facultad.</p><button type="button" onClick={onClear}>Restablecer búsqueda</button></div>}</div>
      <nav className={styles.pagination} aria-label="Páginas de estudiantes"><button type="button" disabled={loading || pagination.page <= 1} onClick={() => onPage(pagination.page - 1)}><ChevronLeft size={16} aria-hidden="true" />Anterior</button><span>Página <strong>{pagination.page}</strong> de {pagination.totalPaginas}</span><button type="button" disabled={loading || pagination.page >= pagination.totalPaginas} onClick={() => onPage(pagination.page + 1)}>Siguiente<ChevronRight size={16} aria-hidden="true" /></button></nav>
    </section>
    <ModalDialog open={!!selected} onClose={() => setSelected(null)} title="Ficha del estudiante" subtitle="Información académica e historial de participación.">{selected && <div className={styles.profile}>
      <div className={styles.profileHeader}><span className={styles.avatar}><UserRound size={25} aria-hidden="true" /></span><div><h2>{fullName(selected)}</h2><p className={styles.code}>{selected.codigo_estudiante}</p></div></div>
      <dl className={styles.profileData}><div><dt>Facultad</dt><dd>{selected.facultad}</dd></div><div><dt>Carrera</dt><dd>{selected.carrera}</dd></div><div><dt>Correo institucional</dt><dd>{selected.correo_institucional || 'No registrado'}</dd></div><div><dt>Ciclo y edad</dt><dd>Ciclo {selected.ciclo_academico} · {selected.edad_anios} años</dd></div></dl>
      <h3 className={styles.profileHeading}>Inscripciones del estudiante</h3><EnrollmentHistory key={selected.id_estudiante} studentId={selected.id_estudiante} />
      <div className={styles.profileFooter}><button type="button" onClick={() => { setSelected(null); onEvent(selected); }}><ShieldAlert size={16} aria-hidden="true" />Registrar evento índice</button><button type="button" className={styles.primary} onClick={() => { setSelected(null); onEnroll(selected); }}><BookOpen size={16} aria-hidden="true" />Inscribir en programa</button></div>
    </div>}</ModalDialog>
  </div>;
}
