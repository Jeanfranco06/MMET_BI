'use client';

import { useEffect, useId, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardCheck, Edit3, Plus, RefreshCw, Search, ShieldCheck, ShieldAlert, X } from 'lucide-react';
import { ResponsiveTable, type TableColumn } from './ResponsiveTable';
import { TableSkeleton } from './UiStates';
import styles from './CorrectionsView.module.css';

type View = 'oportunidades' | 'eventos';
interface Props {
  view: View; onView: (value: View) => void;
  opportunities: any[]; events: any[]; opportunityColumns: TableColumn<any>[]; eventColumns: TableColumn<any>[];
  loading: boolean; eventsLoading: boolean;
  pagination: { page: number; pageSize: number; totalRegistros: number; totalPaginas: number };
  query: string; instrument: string; state: string; programId: string; eventQuery: string;
  programs: {id_programa: number; codigo_programa: string; nombre_programa: string}[];
  onQuery: (value: string) => void; onInstrument: (value: string) => void; onState: (value: string) => void;
  onProgram: (value: string) => void; onSearch: () => void; onClear: () => void; onPage: (page: number) => void;
  onEventQuery: (value: string) => void; onEventSearch: () => void; onEventClear: () => void;
  onRefresh: () => void; onCreateEvent: () => void;
}
export function CorrectionsView(p: Props) {
  const uid = useId();
  const [eventPage,setEventPage] = useState(1);
  useEffect(() => { setEventPage(1); }, [p.events]);
  const events = p.view === 'eventos';
  const busy = events ? p.eventsLoading : p.loading;
  const pages = events ? Math.max(1,Math.ceil(p.events.length/10)) : Math.max(1,p.pagination.totalPaginas);
  const page = Math.min(events ? eventPage : p.pagination.page,pages);
  const total = events ? p.events.length : p.pagination.totalRegistros;
  const pageSize = events ? 10 : p.pagination.pageSize;
  const rows = events ? p.events.slice((page-1)*10,page*10) : p.opportunities;
  const program = p.programs.find(item => String(item.id_programa) === p.programId);
  const changePage = (value: number) => events ? setEventPage(value) : p.onPage(value);
  return <div className={styles.root}>
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>GESTIÓN DE EVALUACIONES</p><h1>Correcciones y seguimiento</h1><p>Consulta evaluaciones, registra correcciones y gestiona los eventos índice.</p></div>
      <div className={styles.headerActions}>
        <button type="button" disabled={busy} aria-label="Actualizar la vista de correcciones" onClick={p.onRefresh}><RefreshCw size={17} aria-hidden="true" /></button>
        {events&&<button type="button" className={styles.primary} onClick={p.onCreateEvent}><Plus size={17} aria-hidden="true" />Registrar evento índice</button>}
      </div>
    </header>
    <div className={styles.viewSwitch} role="group" aria-label="Sección de correcciones">
      <button type="button" aria-pressed={!events} onClick={()=>p.onView('oportunidades')}><Edit3 size={17} aria-hidden="true" /><span>Evaluaciones y correcciones</span></button>
      <button type="button" aria-pressed={events} onClick={()=>p.onView('eventos')}><ShieldAlert size={17} aria-hidden="true" /><span>Eventos índice</span></button>
    </div>
    <section className={styles.workspace} aria-labelledby={uid+'-title'}>
      <div className={styles.sectionTitle}>
        <span>{events?<ShieldAlert size={22} aria-hidden="true" />:<ClipboardCheck size={22} aria-hidden="true" />}</span>
        <div><h2 id={uid+'-title'}>{events?'Registro de eventos índice':'Oportunidades de evaluación'}</h2><p>{events?'Consulta el contexto y los indicadores de seguimiento del estudiante.':'Localiza una evaluación PSS-10 o PCL-5 para revisar su resultado.'}</p></div>
      </div>
      {events ? <form className={styles.eventFilters} onSubmit={e=>{e.preventDefault();p.onEventSearch();}}>
        <div className={styles.search}><label htmlFor={uid+'-event'}>Código del estudiante</label><div><Search size={17} aria-hidden="true" /><input type="search" id={uid+'-event'} name="codigo_estudiante_evento" placeholder="Ej. UNT26-EST-0013" value={p.eventQuery} onChange={e=>p.onEventQuery(e.target.value)} /></div></div>
        <button type="submit" className={styles.primary} disabled={busy}>Buscar eventos</button>
        {p.eventQuery&&<button type="button" aria-label="Limpiar búsqueda de eventos" onClick={p.onEventClear}><X size={17} aria-hidden="true" /></button>}
      </form> : <form className={styles.filters} onSubmit={e=>{e.preventDefault();p.onSearch();}}>
        <div className={styles.search}><label htmlFor={uid+'-search'}>Buscar evaluación</label><div><Search size={17} aria-hidden="true" /><input type="search" id={uid+'-search'} name="buscar_evaluacion" placeholder="Código, nombre, programa o ID…" value={p.query} onChange={e=>p.onQuery(e.target.value)} /></div></div>
        <div><label htmlFor={uid+'-program'}>Código del programa</label><select id={uid+'-program'} name="programa_evaluacion" value={p.programId} onChange={e=>p.onProgram(e.target.value)}><option value="">Todos los programas</option>{p.programs.map(program=><option key={program.id_programa} value={program.id_programa}>{program.codigo_programa}</option>)}</select></div>
        <div><label htmlFor={uid+'-instrument'}>Instrumento</label><select id={uid+'-instrument'} name="instrumento_evaluacion" value={p.instrument} onChange={e=>p.onInstrument(e.target.value)}><option value="">Todos los instrumentos</option><option value="PSS-10">PSS-10</option><option value="PCL-5">PCL-5</option></select></div>
        <button type="submit" className={styles.primary} disabled={busy}>Buscar</button>
        {(p.query||p.programId||p.instrument||p.state)&&<button type="button" aria-label="Limpiar filtros de evaluaciones" onClick={p.onClear}><X size={17} aria-hidden="true" /></button>}
      </form>}
      {!events&&program&&<p className={styles.programName}><strong>Programa seleccionado</strong>{program.nombre_programa}</p>}
      {!events&&<div className={styles.states} role="group" aria-label="Estado de la evaluación">{[['','Todas'],['PENDIENTE','Pendientes'],['COMPLETADA','Completadas']].map(([value,label])=><button key={value} type="button" aria-pressed={p.state===value} onClick={()=>p.onState(value)}>{label}</button>)}</div>}
      {events&&<p className={styles.confidential}><ShieldCheck size={17} aria-hidden="true" /><span>Información confidencial de seguimiento psicológico. Las descripciones e indicadores internos no aparecen en los reportes estadísticos.</span></p>}
      <div className={styles.resultCount} role="status">{busy?'Consultando registros…':total?'Mostrando '+((page-1)*pageSize+1)+'–'+Math.min((page-1)*pageSize+rows.length,total)+' de '+total+' '+(events?'eventos consultados':'evaluaciones encontradas'):'Sin registros para esta búsqueda.'}<span>{events?'PCL-5 se genera al registrar el evento.':'Las correcciones crean una nueva versión auditada.'}</span></div>
      <div className={styles.tableArea}>{busy?<TableSkeleton rows={5} cols={6}/>:rows.length?<ResponsiveTable caption={events?'Eventos índice registrados para seguimiento psicológico':'Oportunidades de evaluación y correcciones versionadas'} columns={events?p.eventColumns:p.opportunityColumns} rows={rows} rowKey={r=>events?r.id_evento_indice:r.id_oportunidad}/>:<div className={styles.empty}><Search size={28} aria-hidden="true" /><h3>No se encontraron {events?'eventos índice':'evaluaciones'}</h3><p>Revisa la búsqueda o prueba con otros filtros.</p></div>}</div>
      <nav className={styles.pagination} aria-label={events?'Páginas de eventos índice':'Páginas de evaluaciones'}><button type="button" disabled={busy||page<=1} onClick={()=>changePage(page-1)}><ChevronLeft size={16} aria-hidden="true" />Anterior</button><span>Página <strong>{page}</strong> de {pages}</span><button type="button" disabled={busy||page>=pages} onClick={()=>changePage(page+1)}>Siguiente<ChevronRight size={16} aria-hidden="true" /></button></nav>
    </section>
    <p className={styles.note}>{events?'Para registrar un evento, el estudiante debe tener una inscripción vigente en un programa.':'Solo las evaluaciones con un resultado enviado permiten registrar una corrección.'}</p>
  </div>;
}
