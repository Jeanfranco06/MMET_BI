'use client';

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import Image from 'next/image';
import {
  ArrowDown, ArrowLeft, ArrowRight, BookOpen, Brain, CalendarDays, Check,
  CheckCircle2, Cloud, GraduationCap, HeartPulse, Info, Leaf,
  LoaderCircle, RotateCcw, Save, Send, ShieldCheck, Sparkles,
} from 'lucide-react';
import styles from './StudentQuestionnaire.module.css';

type QuestionnaireModel = {
  oportunidad: {
    id_oportunidad: number;
    codigo_instrumento: 'PSS-10' | 'PCL-5';
    momento: 'INICIAL' | 'FINAL';
    numero_version: string;
    instrucciones: string;
    texto_periodo: string;
    fecha_ventana_inicio: string;
    fecha_ventana_fin: string;
    hoy_lima?: string;
    codigo_programa?: string;
    nombre_programa?: string;
    periodo_academico?: string;
    codigo_evento_local?: string | null;
    categoria_evento?: string | null;
    anio_ocurrencia_aprox?: number | null;
  };
  items: Array<{ numero_item: number; texto_item: string }>;
  opciones: Array<{ valor: number; etiqueta: string }>;
};

type Props = {
  model: QuestionnaireModel;
  answers: Record<number, number>;
  busy: boolean;
  draftState: 'idle' | 'saving' | 'saved';
  onAnswer: (question: number, value: number) => void;
  onClear: (question: number) => void;
  onSave: () => Promise<boolean>;
  onBack: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

const QUESTION_ART = [CalendarDays, Brain, HeartPulse, ShieldCheck, Leaf];
const readableDate = (date: string) => date.slice(0, 10).split('-').reverse().join('/');

export function StudentQuestionnaire({ model, answers, busy, draftState, onAnswer, onClear, onSave, onBack, onSubmit }: Props) {
  const { oportunidad: opportunity, items, opciones: options } = model;
  const questionRefs = useRef(new Map<number, HTMLFieldSetElement>());
  const [activeQuestion, setActiveQuestion] = useState(items[0]?.numero_item);
  const [navigationOpen, setNavigationOpen] = useState(true);
  const answeredCount = items.filter((item) => answers[item.numero_item] !== undefined).length;
  const remaining = items.length - answeredCount;
  const percentage = items.length ? Math.round(answeredCount / items.length * 100) : 0;
  const firstPending = items.find((item) => answers[item.numero_item] === undefined);
  const isPss = opportunity.codigo_instrumento === 'PSS-10';
  const today = opportunity.hoy_lima || new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(new Date());
  const upcoming = today < opportunity.fecha_ventana_inicio;
  const late = today > opportunity.fecha_ventana_fin;
  const windowLabel = upcoming ? 'Ventana aún no iniciada' : late ? 'Fuera de ventana' : 'Dentro de ventana';

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1050px)');
    const update = () => setNavigationOpen(desktop.matches);
    update();
    desktop.addEventListener('change', update);
    return () => desktop.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const visible = new Set<number>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const number = Number((entry.target as HTMLElement).dataset.question);
        if (entry.isIntersecting) visible.add(number);
        else visible.delete(number);
      }
      const first = items.find((item) => visible.has(item.numero_item));
      if (first) setActiveQuestion(first.numero_item);
    }, { rootMargin: '-100px 0px -45% 0px', threshold: 0 });
    questionRefs.current.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [items]);

  const goToQuestion = (number: number) => {
    const node = questionRefs.current.get(number);
    if (!node) return;
    setActiveQuestion(number);
    const radio = node.querySelector<HTMLInputElement>('input:checked') || node.querySelector<HTMLInputElement>('input');
    radio?.focus({ preventScroll: true });
    node.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  };

  const saveAndContinue = async () => {
    if (await onSave()) {
      // Wait for React to re-enable the radio controls after saving.
      requestAnimationFrame(() => goToQuestion(firstPending?.numero_item ?? items[0].numero_item));
    }
  };

  const clearAnswer = (number: number) => {
    onClear(number);
    // The clear button disappears; return keyboard focus to its radio group.
    requestAnimationFrame(() => questionRefs.current.get(number)?.querySelector<HTMLInputElement>('input')?.focus());
  };

  return (
    <form className={styles.workspace} method="post" onSubmit={onSubmit} aria-labelledby="questionnaire-title">
      <aside className={styles.sidebar} aria-label="Progreso y contexto del cuestionario">
        <div className={styles.sideTop}>
          <button type="button" className={styles.back} onClick={onBack} disabled={busy}>
            <ArrowLeft size={16} aria-hidden="true" /> Volver
          </button>
          <span className={styles.draftStatus} role="status">
            {draftState === 'saving' ? <><LoaderCircle size={14} className={styles.spin} aria-hidden="true" /> Guardando</> :
              draftState === 'saved' ? <><Cloud size={15} aria-hidden="true" /> Guardado</> : <><Save size={14} aria-hidden="true" /> Borrador</>}
          </span>
        </div>

        <div className={styles.progressSummary}>
          <div className={styles.progressRing}>
            <svg viewBox="0 0 96 96" aria-hidden="true">
              <circle className={styles.ringTrack} cx="48" cy="48" r="39" />
              <circle className={styles.ringValue} cx="48" cy="48" r="39" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - percentage} />
            </svg>
            <span>{percentage}%</span>
          </div>
          <div>
            <span className={styles.instrumentBadge}>{opportunity.codigo_instrumento} · {opportunity.momento}</span>
            <p className={styles.progressText}>{answeredCount} de {items.length}<br /><span>respondidas</span></p>
          </div>
        </div>
        <progress className={styles.nativeProgress} value={answeredCount} max={items.length} aria-label="Preguntas respondidas">{percentage}%</progress>

        <details className={styles.sidebarDetails} open={navigationOpen} onToggle={(event) => setNavigationOpen(event.currentTarget.open)}>
          <summary className={styles.mobileDetailsSummary}>Mapa de preguntas e instrucciones<span aria-hidden="true">{navigationOpen ? '−' : '+'}</span></summary>
        <nav className={styles.questionNav} aria-label="Mapa de preguntas">
          <div className={styles.sectionHeading}><h2>Mapa de preguntas</h2><span>{remaining ? `Faltan ${remaining}` : 'Completo'}</span></div>
          <div className={styles.questionMap}>
            {items.map((item) => {
              const done = answers[item.numero_item] !== undefined;
              return (
                <button
                  key={item.numero_item}
                  type="button"
                  onClick={() => goToQuestion(item.numero_item)}
                  className={styles.mapButton}
                  data-answered={done}
                  aria-current={activeQuestion === item.numero_item ? 'location' : undefined}
                  aria-label={`Pregunta ${item.numero_item}, ${done ? 'respondida' : 'pendiente'}`}
                >
                  {done
                    ? <Check key={answers[item.numero_item]} size={23} strokeWidth={2.8} className={styles.mapCheck} aria-hidden="true" />
                    : <span className={styles.mapNumber}>{item.numero_item}</span>}
                </button>
              );
            })}
          </div>
          <button type="button" className={styles.nextPending} onClick={() => goToQuestion(firstPending?.numero_item ?? items[0].numero_item)}>
            {remaining ? 'Ir a la primera pendiente' : 'Revisar mis respuestas'}<ArrowDown size={14} aria-hidden="true" />
          </button>
        </nav>

        <details className={styles.context} open>
          <summary><GraduationCap size={17} aria-hidden="true" /><span>Programa</span></summary>
          <div className={styles.contextBody}>
            <strong>{opportunity.codigo_programa}</strong>
            <p>{opportunity.nombre_programa}</p>
            {opportunity.periodo_academico && <span className={styles.period}>{opportunity.periodo_academico}</span>}
            {opportunity.codigo_evento_local && <div className={styles.event}><span>Evento índice asignado</span><strong>{opportunity.codigo_evento_local}</strong><p>{opportunity.categoria_evento}{opportunity.anio_ocurrencia_aprox ? ` · ${opportunity.anio_ocurrencia_aprox}` : ''}</p></div>}
          </div>
        </details>

        <details className={styles.instructions} open>
          <summary><BookOpen size={16} aria-hidden="true" /><span>Instrucciones</span></summary>
          <p>{opportunity.instrucciones}</p>
        </details>
        </details>

        <button type="button" className={styles.saveContinue} onClick={saveAndContinue} disabled={busy}>
          <Save size={17} aria-hidden="true" /><span>{busy ? 'Guardando…' : 'Guardar y continuar'}</span><ArrowRight size={16} aria-hidden="true" />
        </button>
        <p className={styles.saveHint}>Tu borrador se guarda automáticamente.</p>
      </aside>

      <section className={styles.content}>
        <header className={styles.hero}>
          <Image
            src={isPss ? '/images/cuestionario-pss10-fondo.png' : '/images/cuestionario-pcl5-fondo.png'}
            alt=""
            fill
            sizes="(max-width: 1050px) 100vw, 75vw"
            priority
            className={styles.heroImage}
          />
          <div className={styles.heroContent}>
            <span className={styles.heroIcon} aria-hidden="true">{isPss ? <Brain size={34} strokeWidth={1.4} /> : <HeartPulse size={34} strokeWidth={1.4} />}</span>
            <div>
              <p className={styles.eyebrow}>Tu espacio de evaluación</p>
              <h1 id="questionnaire-title">{isPss ? 'Cuestionario de Estrés Percibido' : 'Cuestionario de Síntomas Postraumáticos'}</h1>
              <p className={styles.heroDescription}>Responde con tranquilidad, a tu propio ritmo.</p>
              <div className={styles.heroMeta}><span>{opportunity.codigo_instrumento} · {opportunity.momento}</span><span>{items.length} preguntas</span></div>
            </div>
          </div>
        </header>

        <div id="questionnaire-instructions" className={styles.prompt}>
          <Sparkles size={19} aria-hidden="true" />
          <p>{opportunity.texto_periodo || 'Selecciona una respuesta en cada pregunta.'}<span>Todas las preguntas son obligatorias.</span></p>
        </div>

        <div className={styles.questions}>
          {items.map((item, index) => {
            const selected = answers[item.numero_item];
            const answered = selected !== undefined;
            const Art = QUESTION_ART[index % QUESTION_ART.length];
            return (
              <fieldset
                key={item.numero_item}
                id={`question-item-${item.numero_item}`}
                data-question={item.numero_item}
                data-answered={answered}
                className={styles.question}
                style={{ '--question-delay': `${Math.min(index, 5) * 45}ms` } as CSSProperties}
                ref={(node) => { if (node) questionRefs.current.set(item.numero_item, node); else questionRefs.current.delete(item.numero_item); }}
                onFocus={() => setActiveQuestion(item.numero_item)}
              >
                <legend className={styles.srOnly}>Pregunta {item.numero_item}. {item.texto_item}</legend>
                <div className={styles.questionHeader}>
                  <div className={styles.questionHeading} aria-hidden="true">
                    <span className={styles.number}>{item.numero_item}</span>
                    <p>{item.texto_item}</p>
                  </div>
                  {answered && (
                    <button type="button" disabled={busy} onClick={() => clearAnswer(item.numero_item)} aria-label={`Quitar respuesta de la pregunta ${item.numero_item}`} className={styles.clearAnswer}>
                      <RotateCcw size={14} aria-hidden="true" /><span>Quitar respuesta</span>
                    </button>
                  )}
                </div>
                <div className={styles.questionBody}>
                  <div className={styles.options}>
                    {options.map((option) => (
                      <label key={option.valor} htmlFor={`question-${item.numero_item}-option-${option.valor}`} className={styles.option}>
                        <input
                          id={`question-${item.numero_item}-option-${option.valor}`}
                          type="radio"
                          name={`item-${item.numero_item}`}
                          value={option.valor}
                          required
                          checked={selected === option.valor}
                          disabled={busy}
                          onChange={() => onAnswer(item.numero_item, option.valor)}
                        />
                        <span>{option.etiqueta}</span>
                      </label>
                    ))}
                  </div>
                  <Art className={styles.questionArt} strokeWidth={1.4} aria-hidden="true" />
                </div>
              </fieldset>
            );
          })}
        </div>

        <div className={styles.completion} data-complete={!remaining}>
          <span className={styles.completionIcon} aria-hidden="true">{remaining ? <Info size={22} /> : <CheckCircle2 size={22} />}</span>
          <div><h2>{remaining ? `Te ${remaining === 1 ? 'falta 1 pregunta' : `faltan ${remaining} preguntas`}` : 'Todas tus respuestas están listas'}</h2><p>{remaining ? 'Puedes continuar ahora o guardar tu borrador y volver después.' : 'Revisa tus respuestas antes de enviar la evaluación.'}</p></div>
          {remaining > 0 && <button type="button" onClick={() => goToQuestion(firstPending!.numero_item)}>Continuar<ArrowRight size={16} aria-hidden="true" /></button>}
        </div>

        <footer className={styles.submitBar}>
          <div className={styles.dateInfo}>
            <CalendarDays size={19} aria-hidden="true" />
            <div><span>Fecha de envío · Perú</span><strong>{readableDate(today)} <span className={styles.windowStatus}>{windowLabel}</span></strong></div>
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.secondaryButton} onClick={() => onSave()} disabled={busy}><Save size={17} aria-hidden="true" />Guardar borrador</button>
            <button type="submit" className={styles.submitButton} disabled={busy}><Send size={17} aria-hidden="true" />{busy ? 'Procesando…' : 'Enviar evaluación'}</button>
          </div>
        </footer>
        <p className={styles.versionNote}>Versión del cuestionario: {opportunity.numero_version}</p>
      </section>
    </form>
  );
}
