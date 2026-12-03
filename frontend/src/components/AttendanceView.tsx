'use client';
import { useEffect, useId, useState } from 'react';
import { AlertCircle, CalendarDays, CalendarPlus, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, RefreshCw, Search, Users, X } from 'lucide-react';
import type { ParticipanteSesionRow, ParticipantesSesionResponse } from '@/lib/api';
import { ResponsiveTable, type TableColumn } from './ResponsiveTable';
import { TableSkeleton } from './UiStates';
import styles from './AttendanceView.module.css';

type Filter = 'TODOS' | 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA' | 'PENDIENTE';
interface Props {
  programs: { id_programa: number; codigo_programa: string; nombre_programa: string; estado_programa: string }[];
  programId: string; sessions: any[]; sessionId: string; sessionsLoading: boolean;
  meta: ParticipantesSesionResponse['sesion'] | null;
  loading: boolean; saving: boolean; query: string; filter: Filter;
  summary: { total: number; asistieron: number; inasistencias: number; retiros: number; pendientes: number };
  rows: ParticipanteSesionRow[]; columns: TableColumn<ParticipanteSesionRow>[];
  onProgram: (id: string) => void; onSession: (id: string) => void;
  onQuery: (value: string) => void; onFilter: (value: Filter) => void;
  onRefresh: () => void; onSchedule: () => void;
}
const sessionLabel: Record<string,string> = { REALIZADA: 'Realizada', PROGRAMADA: 'Programada', NO_REALIZADA: 'No realizada', CANCELADA: 'Cancelada' };
export function AttendanceView(p: Props) {
  const uid = useId(), [page, setPage] = useState(1);
  const [selectionOpen, setSelectionOpen] = useState(true);
  useEffect(() => { setPage(1); }, [p.sessionId, p.programId, p.query, p.filter]);
  const pages = Math.max(1, Math.ceil(p.rows.length / 10)), currentPage = Math.min(page,pages);
  const index = p.sessions.findIndex(s => String(s.id_sesion) === p.sessionId);
  const locked = p.saving || p.sessionsLoading;
  const selectedProgram = p.programs.find(program => String(program.id_programa) === p.programId);
  const selectedSession = p.sessions.find(session => String(session.id_sesion) === p.sessionId);
  const programStates: Record<string,string> = { ACTIVO: 'Activo', PLANIFICADO: 'Planificado', FINALIZADO: 'Finalizado', CANCELADO: 'Cancelado' };
  const counts: [Filter,string,number][] = [['TODOS','Todos',p.summary.total],['ASISTIO','Asistieron',p.summary.asistieron],['INASISTENCIA','Faltas',p.summary.inasistencias],['RETIRO_BAJA','Retiros en sesión',p.summary.retiros],['PENDIENTE','Pendientes',p.summary.pendientes]];
  return <div className={styles.root}>
    <header className={styles.header}><div><p className={styles.eyebrow}>SEGUIMIENTO DE PARTICIPACIÓN</p><h1>Asistencias</h1><p>Selecciona una sesión y registra la participación de sus estudiantes.</p></div><div className={styles.headerActions}><button type="button" aria-label="Actualizar pase de lista" onClick={p.onRefresh} disabled={p.loading || locked || !p.sessionId}><RefreshCw size={17} aria-hidden="true" /></button><button type="button" className={styles.primary} onClick={p.onSchedule} disabled={locked}><CalendarPlus size={17} aria-hidden="true" />Programar sesión</button></div></header>
    <section className={styles.selection} aria-labelledby={uid+'-session-title'}>
      <div className={styles.sectionTitle}><span><CalendarDays size={21} aria-hidden="true" /></span><div><h2 id={uid+'-session-title'}>Programa y sesión</h2><p>{selectionOpen ? 'El pase de lista corresponde únicamente a la sesión seleccionada.' : (selectedProgram?.codigo_programa || 'Sin programa seleccionado') + (selectedSession ? ' · Sesión ' + selectedSession.numero_sesion : '')}</p></div><button type="button" className={styles.collapseButton} aria-expanded={selectionOpen} aria-controls={uid+'-selection-content'} aria-label={selectionOpen?'Recoger programa y sesión':'Desplegar programa y sesión'} onClick={()=>setSelectionOpen(value=>!value)}><ChevronDown size={17} className={selectionOpen?styles.expandedChevron:undefined} aria-hidden="true" /></button></div>
      <div id={uid+'-selection-content'} hidden={!selectionOpen}>
      <div className={styles.selectGrid}>
        <fieldset className={styles.selectionGroup}>
          <legend>01 · Programa</legend>
          <div><label htmlFor={uid+'-program'}>Código del programa</label><select id={uid+'-program'} name="programa_asistencia" value={p.programId} disabled={p.saving} onChange={e=>p.onProgram(e.target.value)}><option value="">Selecciona un programa…</option>{p.programs.map(program=><option key={program.id_programa} value={program.id_programa}>{program.codigo_programa}</option>)}</select></div>
          <div><label htmlFor={uid+'-program-name'}>Nombre del programa</label><textarea id={uid+'-program-name'} name="nombre_programa_asistencia" readOnly rows={2} value={selectedProgram?.nombre_programa || ''} placeholder="Se muestra al seleccionar un programa" /></div>
          <div><label htmlFor={uid+'-program-state'}>Estado del programa</label><input id={uid+'-program-state'} name="estado_programa_asistencia" readOnly value={selectedProgram ? programStates[selectedProgram.estado_programa] || selectedProgram.estado_programa : ''} placeholder="—" /></div>
        </fieldset>
        <fieldset className={styles.selectionGroup}>
          <legend>02 · Sesión</legend>
          <div><label htmlFor={uid+'-session'}>Número de sesión</label><select id={uid+'-session'} name="sesion_asistencia" value={p.sessionId} disabled={locked || !p.programId} onChange={e=>p.onSession(e.target.value)}><option value="">{p.sessionsLoading?'Consultando sesiones…':'Selecciona una sesión…'}</option>{p.sessions.map(session=><option key={session.id_sesion} value={session.id_sesion}>Sesión {session.numero_sesion}</option>)}</select></div>
          <div className={styles.sessionFields}>
            <div><label htmlFor={uid+'-session-date'}>Fecha de la sesión</label><input id={uid+'-session-date'} name="fecha_sesion_asistencia" readOnly value={selectedSession?.fecha_sesion || ''} placeholder="—" /></div>
            <div><label htmlFor={uid+'-session-state'}>Estado de la sesión</label><input id={uid+'-session-state'} name="estado_sesion_asistencia" readOnly value={selectedSession ? sessionLabel[selectedSession.estado_sesion] || selectedSession.estado_sesion : ''} placeholder="—" /></div>
          </div>
          <div className={styles.sessionFields}>
            <div><label htmlFor={uid+'-session-technique'}>Técnica</label><input id={uid+'-session-technique'} name="tecnica_sesion_asistencia" readOnly value={selectedSession?.codigo_practica || ''} placeholder="—" /></div>
            <div><label htmlFor={uid+'-session-duration'}>Duración</label><input id={uid+'-session-duration'} name="duracion_sesion_asistencia" readOnly value={selectedSession ? selectedSession.duracion_programada_min + ' min' : ''} placeholder="—" /></div>
          </div>
        </fieldset>
      </div>
      <div className={styles.sessionBar}>
        {p.meta ? <div className={styles.sessionContext}><span className={styles.sessionBadge} data-state={p.meta.estado_sesion}>{sessionLabel[p.meta.estado_sesion]||p.meta.estado_sesion}</span><span>{p.meta.codigo_practica} · {p.meta.duracion_programada_min} min</span><span>{p.meta.fecha_sesion}</span></div> : <p role="status">{p.sessionsLoading || p.loading?'Consultando la sesión…':p.programId?'Este programa no tiene una sesión seleccionada.':'Elige un programa para consultar sus sesiones.'}</p>}
        <div className={styles.sessionNavigation}><button type="button" aria-label="Sesión anterior" disabled={locked || index<=0} onClick={()=>p.onSession(String(p.sessions[index-1].id_sesion))}><ChevronLeft size={16} aria-hidden="true" /></button><span>{index>=0?index+1:0} de {p.sessions.length}</span><button type="button" aria-label="Sesión siguiente" disabled={locked || index<0 || index>=p.sessions.length-1} onClick={()=>p.onSession(String(p.sessions[index+1].id_sesion))}><ChevronRight size={16} aria-hidden="true" /></button></div>
      </div>
      {p.meta && p.meta.estado_sesion!=='REALIZADA' && <div className={styles.notice}><AlertCircle size={18} aria-hidden="true" /><p>Esta sesión está <strong>{(sessionLabel[p.meta.estado_sesion]||p.meta.estado_sesion).toLowerCase()}</strong>. «Asistió» y «Falta» se habilitan cuando la sesión está realizada. Los retiros y reincorporaciones conservan sus propias validaciones.</p></div>}
      {p.saving && <p className={styles.saving} role="status">Guardando el registro. Espera un momento antes de cambiar de sesión.</p>}
      </div>
    </section>
    <section className={styles.roster} aria-labelledby={uid+'-roster-title'}>
      <div className={styles.sectionTitle}><span><ClipboardCheck size={21} aria-hidden="true" /></span><div><h2 id={uid+'-roster-title'}>Pase de lista</h2><p>{p.meta?'Sesión '+p.meta.numero_sesion+' · '+p.meta.codigo_programa:'Estudiantes inscritos en la sesión seleccionada.'}</p></div><span className={styles.total}>{p.loading?'…':p.summary.total} estudiantes</span></div>
      <div className={styles.summary} role="group" aria-label="Filtrar asistencia por estado">{counts.map(([key,label,count])=><button key={key} type="button" aria-pressed={p.filter===key} onClick={()=>p.onFilter(key)} disabled={p.loading || !p.meta}><strong>{p.loading?'—':count}</strong><span>{label}</span>{p.filter===key&&<Check size={12} aria-hidden="true" />}</button>)}</div>
      <search className={styles.search} aria-label="Buscar en el pase de lista"><label htmlFor={uid+'-search'}>Buscar estudiante</label><div><Search size={17} aria-hidden="true" /><input id={uid+'-search'} name="buscar_asistencia" type="search" value={p.query} onChange={e=>p.onQuery(e.target.value)} placeholder="Código, nombre o carrera…" />{(p.query || p.filter!=='TODOS')&&<button type="button" aria-label="Limpiar filtros de asistencia" onClick={()=>{p.onQuery('');p.onFilter('TODOS');}}><X size={16} aria-hidden="true" /></button>}</div></search>
      <div className={styles.resultCount} role="status">{p.loading?'Consultando estudiantes…':p.rows.length?'Mostrando '+((currentPage-1)*10+1)+'–'+Math.min(currentPage*10,p.rows.length)+' de '+p.rows.length+' estudiantes':'Sin estudiantes para mostrar.'}<span>Los cambios se guardan al marcar cada registro.</span></div>
      <div className={styles.tableArea}>{p.loading || p.sessionsLoading ? <TableSkeleton rows={5} cols={3} /> : !p.meta ? <div className={styles.empty}><CalendarDays size={28} aria-hidden="true" /><h3>Selecciona una sesión</h3><p>Elige el programa y la sesión para abrir su pase de lista.</p></div> : !p.rows.length ? <div className={styles.empty}><Users size={28} aria-hidden="true" /><h3>{p.summary.total?'No hay coincidencias':'Sin estudiantes inscritos'}</h3><p>{p.summary.total?'Prueba con otro estado o término de búsqueda.':'Este programa no tiene participantes para esta sesión.'}</p></div> : <ResponsiveTable caption="Asistencia de estudiantes en la sesión seleccionada" columns={p.columns} rows={p.rows.slice((currentPage-1)*10,currentPage*10)} rowKey={r=>r.id_asignacion} />}</div>
      <nav className={styles.pagination} aria-label="Páginas del pase de lista"><button type="button" disabled={p.loading || currentPage<=1} onClick={()=>setPage(currentPage-1)}><ChevronLeft size={16} aria-hidden="true" />Anterior</button><span>Página <strong>{currentPage}</strong> de {pages}</span><button type="button" disabled={p.loading || currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Siguiente<ChevronRight size={16} aria-hidden="true" /></button></nav>
    </section>
  </div>;
}
