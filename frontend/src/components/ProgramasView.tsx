'use client';

import { useEffect, useId, useState } from 'react';
import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Layers3, LockKeyhole, Plus, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { useNotifications } from './NotificationProvider';
import { api, type ProgramaForm, type ProgramaOltp, type Tecnica } from '@/lib/api';
import { ModalDialog } from './ModalDialog';
import styles from './ProgramasView.module.css';

const states = [['TODOS', 'Todos'], ['ACTIVO', 'Activos'], ['PLANIFICADO', 'Planificados'], ['FINALIZADO', 'Finalizados'], ['CANCELADO', 'Cancelados']] as const;
const stateLabel: Record<string, string> = { ACTIVO: 'Activo', PLANIFICADO: 'Planificado', FINALIZADO: 'Finalizado', CANCELADO: 'Cancelado' };
const labels: Record<Exclude<keyof ProgramaForm, 'practicas'>, string> = {
  codigo_programa: 'Código', nombre_programa: 'Nombre del programa', periodo_academico: 'Período académico',
  fecha_inicio: 'Inicio del programa', fecha_cierre: 'Cierre del programa',
  ventana_inicial_inicio: 'Desde', ventana_inicial_fin: 'Hasta', ventana_final_inicio: 'Desde', ventana_final_fin: 'Hasta',
};
const dateLabel = (value: string) => value ? new Date(value + 'T12:00:00Z').toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Lima' }) : 'Sin fecha';
const normalized = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function blank(): ProgramaForm {
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  const plus = (days: number) => new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
  return { codigo_programa: '', nombre_programa: '', periodo_academico: '2026-II', fecha_inicio: date, fecha_cierre: plus(28), ventana_inicial_inicio: date, ventana_inicial_fin: plus(7), ventana_final_inicio: plus(21), ventana_final_fin: plus(28), practicas: [] };
}

export function ProgramasView({ userRole, onDataMutated }: { userRole: string; onDataMutated: () => void }) {
  const uid = useId();
  const notify = useNotifications();
  function setMessage(value: string) { setMessageState(value); if (value) notify({ type: 'success', text: value }); }
  function setError(value: string) { setErrorState(value); if (value) notify({ type: 'error', text: value }); }
  const canEdit = ['ADMIN', 'COORDINACION'].includes(userRole);
  const [programs, setPrograms] = useState<ProgramaOltp[]>([]);
  const [techniques, setTechniques] = useState<Tecnica[]>([]);
  const [form, setForm] = useState<ProgramaForm>(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setErrorState] = useState('');
  const [message, setMessageState] = useState('');
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('');
  const [status, setStatus] = useState('TODOS');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [confirmation, setConfirmation] = useState<{ id: number; estado: string } | null>(null);
  const periods = [...new Set(programs.map(p => p.periodo_academico))].sort().reverse();
  const base = programs.filter(p => (!period || p.periodo_academico === period) && normalized([p.codigo_programa, p.nombre_programa, ...p.practicas.map(t => t.nombre_practica)].join(' ')).includes(normalized(query.trim())));
  const filtered = base.filter(p => status === 'TODOS' || p.estado_programa === status).sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio) || b.id_programa - a.id_programa);
  const pages = Math.max(1, Math.ceil(filtered.length / 5));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * 5, currentPage * 5);
  useEffect(() => { setPage(1); setExpanded(null); setConfirmation(null); }, [query, period, status]);

  async function load() {
    setLoading(true); setError('');
    try { const c = await api.getCatalogoOperativo(); setPrograms(c.programas); setTechniques(c.practicas); }
    catch (e: any) { setError(e.message || 'No se pudieron consultar los programas.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  function edit(p?: ProgramaOltp) {
    setError(''); setMessage(''); setEditing(p?.id_programa ?? null);
    setForm(p ? { ...p, practicas: p.practicas.map(t => t.id_practica) } : blank()); setOpen(true);
  }
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError('');
    if (!form.practicas.length) {
      setError('Selecciona al menos una técnica para el programa.');
      e.currentTarget.querySelector<HTMLInputElement>('input[name="practicas"]')?.focus(); return;
    }
    setBusy(true);
    try {
      if (editing) await api.editarPrograma(editing, form); else await api.crearPrograma(form);
      setOpen(false); setMessage('Programa guardado. Ya puedes utilizarlo en sesiones e inscripciones. Los reportes BI se actualizan con el ETL.');
      await load(); onDataMutated();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function changeState(p: ProgramaOltp, estado: string) {
    setBusy(true); setError('');
    try {
      await api.estadoPrograma(p.id_programa, estado); setConfirmation(null);
      setMessage('Estado de ' + p.codigo_programa + ' actualizado a ' + stateLabel[estado].toLowerCase() + '.');
      await load(); onDataMutated();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }
  function field(key: keyof typeof labels) {
    const isDate = key.startsWith('fecha_') || key.startsWith('ventana_');
    const min = key === 'fecha_cierre' ? form.fecha_inicio : key === 'ventana_inicial_fin' ? form.ventana_inicial_inicio : key === 'ventana_final_inicio' ? form.ventana_inicial_fin : key === 'ventana_final_fin' ? form.ventana_final_inicio : undefined;
    return <div key={key} className={key === 'nombre_programa' ? styles.full : undefined}>
      <label htmlFor={uid + '-' + key}>{labels[key]} <span aria-hidden="true">*</span></label>
      <input id={uid + '-' + key} name={key} required type={isDate ? 'date' : 'text'} min={min}
        maxLength={key === 'codigo_programa' ? 40 : key === 'nombre_programa' ? 150 : 20}
        readOnly={!!editing && key === 'codigo_programa'} value={form[key]}
        onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} />
    </div>;
  }

  return <div className={styles.root}>
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>GESTIÓN DE INTERVENCIONES</p><h1>Programas de bienestar</h1><p>Organiza las técnicas, el calendario y las evaluaciones de cada programa.</p></div>
      <div className={styles.headerActions}><button type="button" className={styles.iconButton} onClick={() => void load()} disabled={loading || busy} aria-label="Actualizar programas"><RefreshCw size={18} className={loading ? styles.spinning : ''} /></button>
      {canEdit && <button type="button" className={styles.primary} disabled={busy} onClick={() => edit()}><Plus size={17} aria-hidden="true" />Crear programa</button>}</div>
    </header>
    {message && <div role="status" className={styles.notice}><Check size={18} aria-hidden="true" /><p>{message}</p><button type="button" onClick={() => setMessage('')} aria-label="Cerrar aviso"><X size={16} /></button></div>}
    {error && !open && <div role="alert" className={styles.error}>{error}<button type="button" onClick={() => void load()} disabled={loading}>Reintentar</button></div>}
    <section className={styles.catalogue} aria-labelledby={uid + '-catalogue'}>
      <div className={styles.catalogueTitle}><div className={styles.titleIcon}><Layers3 size={21} aria-hidden="true" /></div><div><h2 id={uid + '-catalogue'}>Catálogo de programas</h2><p>{loading ? 'Consultando programas…' : programs.length + ' programas registrados'}</p></div></div>
      <search className={styles.filters} aria-label="Buscar y filtrar programas">
        <div className={styles.searchField}><label htmlFor={uid + '-search'}>Buscar programa</label><div><Search size={17} aria-hidden="true" /><input id={uid + '-search'} type="search" name="buscar_programa" value={query} onChange={e => setQuery(e.target.value)} placeholder="Nombre, código o técnica…" /></div></div>
        <div><label htmlFor={uid + '-period'}>Período del programa</label><div className={styles.periodControl}><span className={styles.periodIcon} aria-hidden="true"><CalendarDays size={17} /></span><select className={styles.periodSelect} id={uid + '-period'} name="periodo_programa" value={period} onChange={e => setPeriod(e.target.value)}><option value="">Todos los períodos</option>{periods.map(p => <option key={p} value={p}>{p}</option>)}</select></div></div>
        {(query || period || status !== 'TODOS') && <button type="button" className={styles.clear} onClick={() => { setQuery(''); setPeriod(''); setStatus('TODOS'); }}><X size={15} aria-hidden="true" />Limpiar</button>}
      </search>
      <div className={styles.states} role="group" aria-label="Estado del programa">{states.map(([value, label]) => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}><span>{label}</span><span>{value === 'TODOS' ? base.length : base.filter(p => p.estado_programa === value).length}</span></button>)}</div>
      <div className={styles.results} role="status">{loading ? 'Cargando catálogo…' : filtered.length ? 'Mostrando ' + ((currentPage - 1) * 5 + 1) + '–' + Math.min(currentPage * 5, filtered.length) + ' de ' + filtered.length + ' programas' : 'No hay programas que coincidan con los filtros.'}<span><SlidersHorizontal size={13} aria-hidden="true" />5 por página</span></div>
      <div className={styles.list} aria-busy={loading}>
        {loading ? <div className={styles.empty}>Consultando el catálogo de programas…</div> : visible.length === 0 ? <div className={styles.empty}><Layers3 size={30} aria-hidden="true" /><h3>No se encontraron programas</h3><p>Prueba con otro nombre, estado o período.</p></div> : visible.map(p => {
          const isOpen = expanded === p.id_programa;
          return <article key={p.id_programa} className={styles.program}>
            <div className={styles.programHeading}>
              <div className={styles.programIcon}><Layers3 size={19} aria-hidden="true" /></div>
              <div className={styles.programName}><p>{p.codigo_programa} <span>· {p.periodo_academico}</span></p><h3>{p.nombre_programa}</h3><div className={styles.meta}><span><CalendarDays size={13} aria-hidden="true" />{dateLabel(p.fecha_inicio)} — {dateLabel(p.fecha_cierre)}</span><span>{p.practicas.length === 1 ? 'Técnica única' : 'Mixto · ' + p.practicas.length + ' técnicas'}</span></div></div>
              <div className={styles.programControls}><span className={styles.badge} data-state={p.estado_programa}><span aria-hidden="true" />{stateLabel[p.estado_programa] || p.estado_programa}</span><button type="button" aria-label={(isOpen ? 'Ocultar detalle de ' : 'Ver detalle de ') + p.codigo_programa} aria-expanded={isOpen} aria-controls={uid + '-detail-' + p.id_programa} onClick={() => { setExpanded(isOpen ? null : p.id_programa); setConfirmation(null); }}><span>{isOpen ? 'Ocultar' : 'Ver detalle'}</span><ChevronDown size={17} className={isOpen ? styles.rotated : ''} aria-hidden="true" /></button></div>
            </div>
            <div id={uid + '-detail-' + p.id_programa} hidden={!isOpen} className={styles.detail}>
              <div className={styles.detailGrid}>
                <section><h4>Técnicas del programa</h4><ul className={styles.techniqueList}>{p.practicas.map(t => <li key={t.id_practica}><span>{t.codigo_practica}</span>{t.nombre_practica}</li>)}</ul></section>
                <section><h4>Ventanas de evaluación</h4><div className={styles.windows}><div><span>01 · INICIAL</span><p>{dateLabel(p.ventana_inicial_inicio)}</p><small>hasta {dateLabel(p.ventana_inicial_fin)}</small></div><ArrowRight size={17} aria-hidden="true" /><div><span>02 · FINAL</span><p>{dateLabel(p.ventana_final_inicio)}</p><small>hasta {dateLabel(p.ventana_final_fin)}</small></div></div></section>
              </div>
              <footer className={styles.management}>
                <p>{!p.composicion_editable ? <><LockKeyhole size={14} aria-hidden="true" />Técnicas y fechas protegidas por el estado o uso del programa.</> : 'Puedes ajustar las técnicas y fechas antes de activar o utilizar el programa.'}</p>
                {canEdit && <div><button type="button" disabled={!p.composicion_editable || busy} onClick={() => edit(p)}>Editar programa</button>{p.estado_programa === 'PLANIFICADO' && <button type="button" disabled={busy} onClick={() => setConfirmation({ id: p.id_programa, estado: 'ACTIVO' })}>Activar</button>}{p.estado_programa === 'ACTIVO' && <button type="button" disabled={busy} onClick={() => setConfirmation({ id: p.id_programa, estado: 'FINALIZADO' })}>Finalizar</button>}{['PLANIFICADO', 'ACTIVO'].includes(p.estado_programa) && <button type="button" className={styles.danger} disabled={busy} onClick={() => setConfirmation({ id: p.id_programa, estado: 'CANCELADO' })}>Cancelar programa</button>}</div>}
              </footer>
              {confirmation?.id === p.id_programa && <div className={styles.confirmation} role="region" aria-label="Confirmar cambio de estado"><div><strong>¿Cambiar el programa a {stateLabel[confirmation.estado].toLowerCase()}?</strong><p>{confirmation.estado === 'ACTIVO' ? 'Al activarlo se bloquean las técnicas y ventanas de evaluación.' : 'El programa dejará de admitir nuevas inscripciones y reincorporaciones.'}</p></div><button type="button" disabled={busy} onClick={() => setConfirmation(null)}>Volver</button><button type="button" className={styles.primary} disabled={busy} onClick={() => void changeState(p, confirmation.estado)}>{busy ? 'Actualizando…' : 'Confirmar cambio'}</button></div>}
            </div>
          </article>;
        })}
      </div>
      <nav className={styles.pagination} aria-label="Páginas de programas"><button type="button" disabled={loading || currentPage === 1} onClick={() => { setPage(currentPage - 1); setExpanded(null); }}><ChevronLeft size={16} aria-hidden="true" />Anterior</button><span>Página <strong>{currentPage}</strong> de {pages}</span><button type="button" disabled={loading || currentPage >= pages} onClick={() => { setPage(currentPage + 1); setExpanded(null); }}>Siguiente<ChevronRight size={16} aria-hidden="true" /></button></nav>
    </section>
    <ModalDialog open={open} onClose={() => { if (!busy) setOpen(false); }} title={editing ? 'Editar programa' : 'Crear programa'} subtitle="Define el programa, sus técnicas y las fechas de evaluación.">
      <form onSubmit={save} className={styles.form} aria-label={editing ? 'Editar programa' : 'Crear programa'}>
        <fieldset disabled={busy} className={styles.formSection}><legend><span>01</span>Datos del programa</legend><div className={styles.formGrid}>{field('codigo_programa')}{field('periodo_academico')}{field('nombre_programa')}{field('fecha_inicio')}{field('fecha_cierre')}</div></fieldset>
        <fieldset disabled={busy} className={styles.formSection} aria-describedby={uid + '-techniques'}><legend><span>02</span>Técnicas de intervención *</legend><p className={styles.formHint}>Selecciona una técnica o combina varias para crear un programa mixto.</p><div className={styles.techniqueChoices}>{techniques.map(t => <label key={t.id_practica} data-checked={form.practicas.includes(t.id_practica)}><input type="checkbox" name="practicas" value={t.id_practica} checked={form.practicas.includes(t.id_practica)} onChange={e => setForm(f => ({ ...f, practicas: e.target.checked ? [...f.practicas, t.id_practica] : f.practicas.filter(id => id !== t.id_practica) }))} /><span><small>{t.codigo_practica}</small>{t.nombre_practica}</span></label>)}</div><p id={uid + '-techniques'} role="status" className={styles.selection}>{form.practicas.length === 0 ? 'Selecciona al menos una técnica.' : form.practicas.length === 1 ? 'Técnica única · 1 seleccionada' : 'Programa mixto · ' + form.practicas.length + ' técnicas seleccionadas'}</p></fieldset>
        <fieldset disabled={busy} className={styles.formSection}><legend><span>03</span>Ventanas de evaluación</legend><p className={styles.formHint}>Establece el plazo disponible para cada etapa.</p><div className={styles.evaluationFields}><section><h3>Inicial</h3><div className={styles.formGrid}>{field('ventana_inicial_inicio')}{field('ventana_inicial_fin')}</div></section><section><h3>Final</h3><div className={styles.formGrid}>{field('ventana_final_inicio')}{field('ventana_final_fin')}</div></section></div></fieldset>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.formFooter}><p>Todos los campos con * son obligatorios.</p><button type="button" disabled={busy} onClick={() => setOpen(false)}>Volver</button><button type="submit" disabled={busy} className={styles.primary}>{busy ? 'Guardando…' : 'Guardar programa'}<Check size={16} aria-hidden="true" /></button></div>
      </form>
    </ModalDialog>
  </div>;
}
