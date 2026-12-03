'use client';

import { useId, useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowDown, ArrowRight, Brain, CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, GraduationCap, LockKeyhole, ShieldCheck } from 'lucide-react';
import { EVALUATION_PROGRAMS_PER_PAGE, evaluationDate, evaluationProgramPeriods, filterEvaluationPairs, groupEvaluationPairs, groupEvaluationPrograms, paginateEvaluationPrograms, type EvaluationFilter, type EvaluationInstrumentFilter, type EvaluationOpportunity, type EvaluationPair } from '@/lib/evaluation-pairs';
import styles from './StudentEvaluationOverview.module.css';

function Stage({ opportunity: op, moment, context, onOpen }: {
  opportunity?: EvaluationOpportunity; moment: 'INICIAL' | 'FINAL'; context: string; onOpen: (id: number) => void;
}) {
  const id = useId();
  const done = op?.estado === 'COMPLETADA';
  const ready = op?.puede_responder;
  const status = done ? 'Completada' : op?.codigo_bloqueo === 'PROGRAMADA' ? 'Programada'
    : !op ? 'Sin asignar' : !ready ? 'Bloqueada' : op.estado === 'BORRADOR' ? 'En borrador' : 'Disponible';
  const Icon = done ? CheckCircle2 : ready ? Clock3 : LockKeyhole;
  return (
    <section className={styles.stage} data-state={done ? 'done' : ready ? 'ready' : 'locked'} aria-labelledby={id}>
      <header className={styles.stageHeader}>
        <h4 id={id}><span className={styles.step}>{done ? <Check size={16} aria-hidden="true" /> : moment === 'INICIAL' ? '01' : '02'}</span>{moment === 'INICIAL' ? 'Inicial' : 'Final'}</h4>
        <span className={styles.status}><Icon size={13} aria-hidden="true" />{status}</span>
      </header>
      <p className={styles.stagePurpose}>{moment === 'INICIAL' ? 'Tu punto de partida' : 'Cómo estás al cerrar el programa'}</p>
      {op ? <>
        <p className={styles.dates}><CalendarDays size={15} aria-hidden="true" /><span><time dateTime={op.fecha_ventana_inicio}>{evaluationDate(op.fecha_ventana_inicio)}</time><span aria-hidden="true"> — </span><span className={styles.srOnly}> al </span><time dateTime={op.fecha_ventana_fin}>{evaluationDate(op.fecha_ventana_fin)}</time></span></p>
        <p className={styles.version}>{op.numero_version ? `Versión ${op.numero_version}` : 'Registro histórico · versión no registrada'}</p>
        {!done && !ready && <p id={`${id}-reason`} className={styles.reason}>{op.motivo_bloqueo}</p>}
        {!done && ready && op.hoy_lima && op.hoy_lima > op.fecha_ventana_fin && <p className={styles.late}>Plazo vencido. El envío quedará registrado fuera de ventana.</p>}
        {done ? <p className={styles.received}><ShieldCheck size={15} aria-hidden="true" />Evaluación enviada</p> : <button type="button" className={styles.action} disabled={!ready}
          aria-describedby={!ready ? `${id}-reason` : undefined}
          aria-label={`${ready ? op.estado === 'BORRADOR' ? 'Continuar borrador' : 'Comenzar evaluación' : 'Evaluación bloqueada'} ${moment.toLowerCase()} · ${context}`}
          onClick={() => onOpen(op.id_oportunidad)}>
          {ready ? <>{op.estado === 'BORRADOR' ? 'Continuar borrador' : 'Comenzar evaluación'}<ArrowRight size={16} aria-hidden="true" /></> : <><LockKeyhole size={14} aria-hidden="true" />{op.codigo_bloqueo === 'INICIAL_PENDIENTE' ? 'Primero completa la inicial' : op.codigo_bloqueo === 'PROGRAMADA' ? `Disponible el ${evaluationDate(op.fecha_ventana_inicio)}` : 'No disponible'}</>}
        </button>}
      </> : <p className={styles.reason}>Esta etapa aún no está asignada. Consulta con coordinación.</p>}
    </section>
  );
}

function Pair({ pair, onOpen }: { pair: EvaluationPair; onOpen: (id: number) => void }) {
  const id = useId();
  const op = pair.opportunities[0];
  const initial = pair.opportunities.find(row => row.momento === 'INICIAL');
  const final = pair.opportunities.find(row => row.momento === 'FINAL');
  const count = pair.opportunities.filter(row => row.estado === 'COMPLETADA').length;
  const context = `${op.codigo_instrumento} · ${op.codigo_programa}${op.codigo_evento_local ? ` · ${op.codigo_evento_local}` : ''}`;
  return <article className={styles.pair} aria-labelledby={id}>
    <header className={styles.pairHeader}>
      <span className={styles.instrumentIcon}><Brain size={23} aria-hidden="true" /></span>
      <div><span className={styles.instrumentCode}>{op.codigo_instrumento} <span>· {op.codigo_instrumento === 'PSS-10' ? '10' : '20'} preguntas por etapa</span></span>
        <h3 id={id}>{op.codigo_instrumento === 'PSS-10' ? 'Estrés percibido' : 'Síntomas postraumáticos'}</h3>
        {op.codigo_evento_local && <p className={styles.event}>Evento {op.codigo_evento_local} · {op.categoria_evento}{op.anio_ocurrencia_aprox ? ` (${op.anio_ocurrencia_aprox})` : ''}</p>}
      </div>
      <span className={styles.pairProgress} aria-label={`${count} de ${pair.opportunities.length} evaluaciones completadas`}><span>{count}/{pair.opportunities.length}</span><span className={styles.progressDots} aria-hidden="true"><i data-done={initial?.estado === 'COMPLETADA'} /><i data-done={final?.estado === 'COMPLETADA'} /></span></span>
    </header>
    <div className={styles.stages}>
      <Stage opportunity={initial} moment="INICIAL" context={context} onOpen={onOpen} />
      <span className={styles.connector} aria-hidden="true"><ChevronRight size={18} /><ArrowDown size={18} /></span>
      <Stage opportunity={final} moment="FINAL" context={context} onOpen={onOpen} />
    </div>
    {final?.inicial_historica && <p className={styles.historyNote}>La inicial histórica acredita esta etapa. Su versión no está registrada; no se asume que sea comparable con la final.</p>}
  </article>;
}

export function StudentEvaluationOverview({ opportunities, loading, onOpen }: {
  opportunities: EvaluationOpportunity[]; loading: boolean; onOpen: (id: number) => void;
}) {
  const [{ filter, instrument, period, page }, setView] = useState<{
    filter: EvaluationFilter; instrument: EvaluationInstrumentFilter; period: string; page: number;
  }>({ filter: 'all', instrument: 'all', period: '', page: 1 });
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const pairs = groupEvaluationPairs(opportunities);
  const allPrograms = groupEvaluationPrograms(pairs);
  const filteredPrograms = groupEvaluationPrograms(filterEvaluationPairs(pairs, filter, instrument, period));
  const pagination = paginateEvaluationPrograms(filteredPrograms, page);
  const periods = evaluationProgramPeriods(opportunities);
  const completed = opportunities.filter(op => op.estado === 'COMPLETADA').length;
  const available = opportunities.filter(op => op.puede_responder).length;
  const total = opportunities.length;
  const changePage = (next: number) => {
    setView(view => ({ ...view, page: next }));
    requestAnimationFrame(() => {
      listHeadingRef.current?.focus({ preventScroll: true });
      listHeadingRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  };
  return <div className={styles.overview}>
    <section className={styles.intro} aria-labelledby="evaluations-title">
      <Image src="/images/cuestionario-pss10-fondo.png" alt="" fill priority sizes="(max-width: 800px) 100vw, 1500px" className={styles.introImage} />
      <div className={styles.introCopy}><p className={styles.eyebrow}>PORTAL ESTUDIANTIL · UNT</p><h1 id="evaluations-title">Mis evaluaciones<span>de bienestar</span></h1>
        <p>Empieza por la inicial. Al completarla, podrás continuar con la final en la fecha indicada.</p>
        <div className={styles.sequence} aria-hidden="true"><span><b>01</b> Inicial</span><ArrowRight size={17} /><span><b>02</b> Final</span></div>
      </div>
    </section>
    <section className={styles.summary} aria-label="Resumen de evaluaciones">
      <div className={styles.summaryProgress}><span className={styles.summaryCheck}><CheckCircle2 size={24} aria-hidden="true" /></span><div><strong>{loading ? '…' : `${completed} de ${total}`}</strong><span>evaluaciones completadas</span></div><progress max={total || 1} value={completed} aria-label="Evaluaciones completadas" /></div>
      <div><strong>{loading ? '…' : available}</strong><span>para responder ahora</span></div>
      <div><strong>{loading ? '…' : allPrograms.length}</strong><span>programas asignados</span></div>
    </section>
    <div className={styles.toolbar}><div><h2 ref={listHeadingRef} tabIndex={-1}>Tus programas</h2><p>Consulta las evaluaciones iniciales y finales de cada programa.</p></div>
      <search className={styles.filterGroups} aria-label="Filtrar programas">
      <div className={styles.filterGroup}>
        <label htmlFor="evaluation-program-period">Período del programa</label>
        <div className={styles.periodControl}>
        <span className={styles.periodIcon} aria-hidden="true"><CalendarDays size={17} /></span>
        <select id="evaluation-program-period" name="periodo_programa" className={styles.periodSelect} value={period}
          onChange={event => setView(view => ({ ...view, period: event.target.value, page: 1 }))}>
          <option value="">Todos los períodos</option>
          {periods.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
        </div>
      </div>
      <div className={styles.filterGroup}><span id="evaluation-instrument-filter">Instrumento</span>
        <div className={styles.filters} role="group" aria-labelledby="evaluation-instrument-filter">{([
          ['all', 'Todos'], ['PSS-10', 'PSS-10'], ['PCL-5', 'PCL-5'],
        ] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={instrument === value}
          onClick={() => setView(view => ({ ...view, instrument: value, page: 1 }))}>{label}</button>)}</div>
      </div>
      <div className={styles.filterGroup}><span id="evaluation-status-filter">Estado de evaluaciones</span>
      <div className={styles.filters} role="group" aria-labelledby="evaluation-status-filter">{([
        ['all', 'Todas'], ['pending', 'Por completar'], ['completed', 'Completadas'],
      ] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={filter === value}
        onClick={() => setView(view => ({ ...view, filter: value, page: 1 }))}>{label}</button>)}</div>
      </div>
      </search>
    </div>
    <p className={styles.resultCount} role="status" aria-atomic="true">{loading ? '' : pagination.total
      ? `Mostrando ${pagination.first}–${pagination.last} de ${pagination.total} ${pagination.total === 1 ? 'programa' : 'programas'} · Máximo ${EVALUATION_PROGRAMS_PER_PAGE} por página`
      : '0 programas con estos filtros'}</p>
    <div aria-busy={loading} className={styles.programs}>
      {loading ? <p className={styles.empty}>Cargando tus evaluaciones…</p> : pagination.programs.length ? pagination.programs.map(({ id_programa: programId, questionnaires: rows }) => {
        const op = rows[0].opportunities[0];
        return <section key={programId} aria-labelledby={`program-${programId}`} className={styles.program}>
          <header className={styles.programHeader}><GraduationCap size={22} aria-hidden="true" /><div><p>{op.codigo_programa} <span>· {op.periodo_academico}</span></p><h2 id={`program-${programId}`}>{op.nombre_programa}</h2></div><span className={styles.programCount}>{rows.length} {rows.length === 1 ? 'cuestionario' : 'cuestionarios'}</span></header>
          <div className={styles.pairs}>{rows.map(pair => <Pair key={pair.key} pair={pair} onOpen={onOpen} />)}</div>
        </section>;
      }) : <div className={styles.empty}><CheckCircle2 size={30} aria-hidden="true" /><h3>{total ? 'No hay programas con estos filtros' : 'Aún no tienes programas asignados'}</h3><p>{total ? 'Prueba con Todos los períodos, Todos los instrumentos y Todas las evaluaciones.' : 'Tus programas aparecerán aquí cuando coordinación los asigne.'}</p></div>}
    </div>
    {!loading && pagination.total > 0 && <nav className={styles.pagination} aria-label="Páginas de programas">
      <button type="button" disabled={pagination.page === 1} onClick={() => changePage(pagination.page - 1)}><ChevronLeft size={16} aria-hidden="true" />Anterior</button>
      <span>Página <strong>{pagination.page}</strong> de {pagination.totalPages}</span>
      <button type="button" disabled={pagination.page === pagination.totalPages} onClick={() => changePage(pagination.page + 1)}>Siguiente<ChevronRight size={16} aria-hidden="true" /></button>
    </nav>}
    <p className={styles.privacy}><ShieldCheck size={15} aria-hidden="true" />Tus respuestas son privadas. Los borradores no cuentan como evaluaciones completadas.</p>
  </div>;
}
