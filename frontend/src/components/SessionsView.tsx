'use client';
import { useEffect, useId, useState } from 'react';
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, RefreshCw, Search, X } from 'lucide-react';
import { ResponsiveTable, type TableColumn } from './ResponsiveTable';
import { SessionStateActions } from './SessionStateActions';
import { TableSkeleton } from './UiStates';
import styles from './SessionsView.module.css';

type StateFilter = 'TODAS' | 'PROGRAMADA' | 'REALIZADA' | 'NO_REALIZADA' | 'CANCELADA';
const states: [StateFilter,string][] = [['TODAS','Todas'],['PROGRAMADA','Programadas'],['REALIZADA','Realizadas'],['NO_REALIZADA','No realizadas'],['CANCELADA','Canceladas']];
const stateNames: Record<string,string> = { PROGRAMADA: 'Programada', REALIZADA: 'Realizada', NO_REALIZADA: 'No realizada', CANCELADA: 'Cancelada' };
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const dateText = (value: string) => value ? new Date(value+'T12:00:00Z').toLocaleDateString('es-PE',{day:'2-digit',month:'short',year:'numeric',timeZone:'America/Lima'}) : 'Sin fecha';
interface Props {
  sessions: any[]; loading: boolean; role: string;
  programs: {id_programa: number; codigo_programa: string; nombre_programa: string}[]; programId: string;
  onProgram: (id: string) => void; onRefresh: () => void; onSchedule: () => void;
  onSaved: () => Promise<void>; onAttendance: (session: any) => void;
}
export function SessionsView(p: Props) {
  const uid = useId();
  const [query,setQuery] = useState(''), [date,setDate] = useState(''), [state,setState] = useState<StateFilter>('TODAS'), [page,setPage] = useState(1);
  useEffect(()=>{setPage(1);},[query,date,state,p.programId]);
  const program = p.programs.find(program=>String(program.id_programa)===p.programId);
  const scoped = p.sessions.filter(s=>(!date || s.fecha_sesion===date) && normalize([s.codigo_programa,s.codigo_practica,s.nombre_practica,s.fecha_sesion,s.modalidad,String(s.numero_sesion)].join(' ')).includes(normalize(query.trim())));
  const rows = scoped.filter(s=>state==='TODAS'||s.estado_sesion===state).sort((a,b)=>b.fecha_sesion.localeCompare(a.fecha_sesion)||String(b.hora_inicio||'').localeCompare(String(a.hora_inicio||''))||Number(b.id_sesion)-Number(a.id_sesion));
  const pages=Math.max(1,Math.ceil(rows.length/10)), currentPage=Math.min(page,pages);
  const canCreate=['ADMIN','COORDINACION'].includes(p.role);
  const columns: TableColumn<any>[] = [
    { key:'session',header:'Sesión y programa',isRowHeader:true,render:s=><div className={styles.sessionIdentity}><span><CalendarDays size={18} aria-hidden="true" /></span><div><strong>Sesión {s.numero_sesion}</strong><small>{s.codigo_programa}</small></div></div> },
    { key:'date',header:'Fecha y horario',render:s=><div className={styles.dateCell}><strong>{dateText(s.fecha_sesion)}</strong><span><Clock size={12} aria-hidden="true" />{s.hora_inicio ? s.hora_inicio+' h' : 'Hora no registrada'}</span></div> },
    { key:'technique',header:'Técnica y modalidad',render:s=><div className={styles.technique}><span>{s.codigo_practica}</span><strong>{s.nombre_practica}</strong><small>{s.modalidad==='PRESENCIAL'?'Presencial':s.modalidad==='VIRTUAL'?'Virtual':s.modalidad==='HIBRIDA'?'Híbrida':s.modalidad} · {s.duracion_programada_min} min</small></div> },
    { key:'state',header:'Estado y asistencia',render:s=><div className={styles.stateCell}><span className={styles.badge} data-state={s.estado_sesion}><span aria-hidden="true" />{stateNames[s.estado_sesion]||s.estado_sesion}</span>{s.estado_sesion==='REALIZADA'?<small>{Number(s.total_asistieron)||0} asistieron · {Number(s.total_faltaron)||0} faltaron</small>:<small>Sin cómputo de asistencia</small>}</div> },
    { key:'actions',header:'Gestión',render:s=><div className={styles.actions}><SessionStateActions session={s} role={p.role} onSaved={p.onSaved} onAttendance={()=>p.onAttendance(s)} /></div> },
  ];
  return <div className={styles.root}>
    <header className={styles.header}><div><p className={styles.eyebrow}>GESTIÓN DEL CALENDARIO</p><h1>Sesiones del programa</h1><p>Consulta la programación, gestiona los estados y accede al pase de lista.</p></div><div className={styles.headerActions}><button type="button" disabled={p.loading} aria-label="Actualizar sesiones" onClick={p.onRefresh}><RefreshCw size={17} aria-hidden="true" /></button>{canCreate&&<button type="button" className={styles.primary} onClick={p.onSchedule}><CalendarPlus size={17} aria-hidden="true" />Programar sesión</button>}</div></header>
    <section className={styles.catalogue} aria-labelledby={uid+'-title'}>
      <div className={styles.sectionTitle}><span><CalendarDays size={22} aria-hidden="true" /></span><div><h2 id={uid+'-title'}>Calendario de sesiones</h2><p>{p.loading?'Consultando sesiones…':p.sessions.length+' sesiones'+(program?' del programa seleccionado':' registradas')}</p></div></div>
      <search className={styles.filters} aria-label="Buscar y filtrar sesiones">
        <div className={styles.search}><label htmlFor={uid+'-query'}>Buscar sesión</label><div><Search size={17} aria-hidden="true" /><input type="search" id={uid+'-query'} name="buscar_sesion" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Programa, técnica o número…" /></div></div>
        <div className={styles.programFilter}><label htmlFor={uid+'-program'}>Código del programa</label><select id={uid+'-program'} name="programa_sesion" value={p.programId} onChange={e=>p.onProgram(e.target.value)}><option value="">Todos los programas</option>{p.programs.map(program=><option key={program.id_programa} value={program.id_programa}>{program.codigo_programa}</option>)}</select></div>
        <div className={styles.dateFilter}><label htmlFor={uid+'-date'}>Fecha de la sesión</label><input id={uid+'-date'} name="fecha_sesion" type="date" value={date} onChange={e=>setDate(e.target.value)} /></div>
        {(query||date||state!=='TODAS'||p.programId)&&<button type="button" aria-label="Limpiar filtros de sesiones" onClick={()=>{setQuery('');setDate('');setState('TODAS');p.onProgram('');}}><X size={17} aria-hidden="true" /></button>}
      </search>
      {program&&<p className={styles.programName}><strong>Programa seleccionado</strong>{program.nombre_programa}</p>}
      <div className={styles.states} role="group" aria-label="Filtrar sesiones por estado">{states.map(([key,label])=><button key={key} type="button" aria-pressed={state===key} onClick={()=>setState(key)}><span>{label}</span><span>{p.loading?'—':key==='TODAS'?scoped.length:scoped.filter(s=>s.estado_sesion===key).length}</span></button>)}</div>
      <div className={styles.resultCount} role="status">{p.loading?'Cargando calendario…':rows.length?'Mostrando '+((currentPage-1)*10+1)+'–'+Math.min(currentPage*10,rows.length)+' de '+rows.length+' sesiones':'No hay sesiones para estos filtros.'}<span>Ordenadas de la más reciente a la más antigua.</span></div>
      <div className={styles.tableArea}>{p.loading?<TableSkeleton rows={5} cols={5}/>:rows.length?<ResponsiveTable caption="Sesiones programadas y su estado operativo" columns={columns} rows={rows.slice((currentPage-1)*10,currentPage*10)} rowKey={s=>s.id_sesion}/>:<div className={styles.empty}><CalendarDays size={30} aria-hidden="true" /><h3>No se encontraron sesiones</h3><p>Prueba con otro programa, fecha o estado.</p></div>}</div>
      <nav className={styles.pagination} aria-label="Páginas de sesiones"><button type="button" disabled={p.loading||currentPage<=1} onClick={()=>setPage(currentPage-1)}><ChevronLeft size={16} aria-hidden="true" />Anterior</button><span>Página <strong>{currentPage}</strong> de {pages}</span><button type="button" disabled={p.loading||currentPage>=pages} onClick={()=>setPage(currentPage+1)}>Siguiente<ChevronRight size={16} aria-hidden="true" /></button></nav>
    </section>
    <p className={styles.note}>Solo las sesiones realizadas computan asistencias. Los cambios de estado respetan el horario, los permisos y los registros existentes.</p>
  </div>;
}
