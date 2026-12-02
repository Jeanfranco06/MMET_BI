'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cloud,
  GraduationCap,
  Layers,
  LogOut,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  User,
} from 'lucide-react';
import { api } from '@/lib/api';
import { BrandLogo } from './BrandLogo';
import { EmptyState } from './UiStates';

type Opportunity = {
  id_oportunidad: number;
  codigo_instrumento: 'PSS-10' | 'PCL-5';
  momento: 'INICIAL' | 'FINAL';
  numero_version: string;
  idioma: string;
  estado: string;
  texto_periodo: string;
  instrucciones: string;
  fecha_ventana_inicio: string;
  fecha_ventana_fin: string;
  hoy_lima?: string;
  codigo_programa?: string;
  nombre_programa?: string;
  periodo_academico?: string;
  id_evento_indice?: number | null;
  codigo_evento_local?: string | null;
  anio_ocurrencia_aprox?: number | null;
  categoria_evento?: string | null;
};

type FormModel = {
  oportunidad: Opportunity;
  items: Array<{ numero_item: number; texto_item: string }>;
  opciones: Array<{ valor: number; etiqueta: string }>;
  respuestas: Array<{ numero_item: number; valor: number }>;
};

type AiEvalResult = Awaited<ReturnType<typeof api.interpretarEvaluacion>>;

function readEvaluationIdFromUrl(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('evaluacion');
  const parsed = raw ? Number(raw) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function syncEvaluationUrl(id: number | null, mode: 'push' | 'replace' = 'push') {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (id === null) url.searchParams.delete('evaluacion');
  else url.searchParams.set('evaluacion', String(id));
  if (mode === 'push') window.history.pushState({ evaluacion: id }, '', url.toString());
  else window.history.replaceState({ evaluacion: id }, '', url.toString());
}

export function StudentEvaluations({ username, onLogout }: { username: string; onLogout: () => void }) {
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [form, setForm] = useState<FormModel | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [draftState, setDraftState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiFeedback, setAiFeedback] = useState<AiEvalResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);

  const loadList = async () => {
    setLoadingList(true);
    try {
      setOpportunities(await api.getMyEvaluations());
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadList().catch((e) => setError(e.message));
  }, []);

  // Debounced auto-save draft when answers change
  useEffect(() => {
    if (!form || !dirtyRef.current) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);

    autoSaveTimerRef.current = setTimeout(async () => {
      const respuestas = Object.entries(answers).map(([numero_item, valor]) => ({
        numero_item: Number(numero_item),
        valor,
      }));
      if (!respuestas.length) return;
      setDraftState('saving');
      try {
        await api.saveMyEvaluationDraft(form.oportunidad.id_oportunidad, respuestas);
        setDraftState('saved');
        dirtyRef.current = false;
      } catch {
        setDraftState('idle');
      }
    }, 1200);

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [answers, form]);

  const open = useCallback(async (id: number, updateHistory = true) => {
    setError(null);
    setMessage(null);
    setAiFeedback(null);
    setDraftState('idle');
    dirtyRef.current = false;
    try {
      const next = (await api.getMyEvaluation(id)) as FormModel;
      setForm(next);
      setAnswers(Object.fromEntries(next.respuestas.map((a) => [a.numero_item, a.valor])));
      if (updateHistory && readEvaluationIdFromUrl() !== id) {
        syncEvaluationUrl(id, 'push');
      }
    } catch (e: any) {
      setError(e.message);
      if (!updateHistory) syncEvaluationUrl(null, 'replace');
    }
  }, []);

  const closeForm = useCallback((updateHistory = true) => {
    setForm(null);
    dirtyRef.current = false;
    if (updateHistory && readEvaluationIdFromUrl() !== null) {
      syncEvaluationUrl(null, 'push');
    }
  }, []);

  useEffect(() => {
    const initialId = readEvaluationIdFromUrl();
    if (initialId) {
      open(initialId, false);
    }
    const onPopState = () => {
      const targetId = readEvaluationIdFromUrl();
      if (targetId) {
        open(targetId, false);
      } else {
        setForm(null);
        dirtyRef.current = false;
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [open]);

  const handleLogoutClick = () => {
    syncEvaluationUrl(null, 'replace');
    onLogout();
  };

  const handleSelectOption = (numeroItem: number, valor: number) => {
    dirtyRef.current = true;
    setDraftState('idle');
    setAnswers((old) => ({ ...old, [numeroItem]: valor }));
  };

  const saveManual = async () => {
    if (!form) return;
    setBusy(true);
    setDraftState('saving');
    setError(null);
    setMessage(null);
    try {
      const respuestas = Object.entries(answers).map(([numero_item, valor]) => ({
        numero_item: Number(numero_item),
        valor,
      }));
      const result = await api.saveMyEvaluationDraft(form.oportunidad.id_oportunidad, respuestas);
      setDraftState('saved');
      dirtyRef.current = false;
      setMessage(`Borrador guardado (${result.guardado} de ${result.total} respuestas).`);
    } catch (e: any) {
      setError(e.message);
      setDraftState('idle');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    setAiFeedback(null);

    const instrumento = form.oportunidad.codigo_instrumento;
    const momento = form.oportunidad.momento;

    try {
      const respuestas = Object.entries(answers).map(([numero_item, valor]) => ({
        numero_item: Number(numero_item),
        valor,
      }));
      const result = await api.submitMyEvaluation(
        form.oportunidad.id_oportunidad,
        respuestas,
      );
      setMessage(
        `Evaluación ${instrumento} (${momento}) registrada con éxito. Puntaje calculado en el servidor: ${result.puntaje_total} pts.`,
      );
      setForm(null);
      dirtyRef.current = false;
      syncEvaluationUrl(null, 'replace');
      await loadList();

      setAiLoading(true);
      try {
        const interp = await api.interpretarEvaluacion({
          id_oportunidad: form.oportunidad.id_oportunidad,
          instrumento,
          puntaje_total: Number(result.puntaje_total),
          momento,
        });
        setAiFeedback(interp);
      } catch {
        // Complementario: no invalida el envío guardado
      } finally {
        setAiLoading(false);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const answeredCount = Object.keys(answers).length;
  const totalItems = form?.items.length || 0;
  const progressPct = totalItems > 0 ? Math.round((answeredCount / totalItems) * 100) : 0;

  const pendientes = opportunities.filter((o) => o.estado !== 'COMPLETADA');
  const completadas = opportunities.filter((o) => o.estado === 'COMPLETADA');

  return (
    <div className="min-h-screen bg-[#F4F6FC] text-slate-900">
      {/* Top Wellness App Bar (Full Width) */}
      <header className="sticky top-0 z-20 bg-white/85 backdrop-blur-xl border-b border-indigo-100/70 px-4 sm:px-6 lg:px-8">
        <div className="w-full h-[70px] flex items-center justify-between gap-4">
          <BrandLogo variant="light" subtitle="Portal de Bienestar Estudiantil · UNT" />
          <div className="flex items-center gap-2.5">
            <div className="hidden sm:inline-flex items-center gap-2 rounded-full bg-indigo-50/80 border border-indigo-100 px-3.5 py-1.5 text-xs shadow-sm">
              <User className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
              <span className="font-bold text-slate-800">{username}</span>
            </div>
            <button
              type="button"
              onClick={handleLogoutClick}
              className="inline-flex items-center gap-1.5 rounded-full border border-indigo-100 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors shadow-sm"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {error && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            {error}
          </div>
        )}

        {message && (
          <div
            role="status"
            className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 flex items-center gap-2.5 shadow-card"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span className="font-medium">{message}</span>
          </div>
        )}

        {/* AI Preliminary Interpretation Card */}
        {aiLoading && (
          <div
            role="status"
            className="rounded-3xl border border-indigo-100 bg-white p-6 shadow-card flex items-center gap-3.5"
          >
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Sparkles className="w-5 h-5 animate-pulse" aria-hidden="true" />
            </div>
            <div>
              <p className="font-display text-sm font-bold text-slate-900">
                Generando orientación preliminar asistida por IA…
              </p>
              <p className="text-xs text-slate-500">
                Analizando tu resultado numérico de forma anónima (sin datos personales identificables).
              </p>
            </div>
          </div>
        )}

        {aiFeedback && (
          <section
            aria-label="Interpretación preliminar asistida por IA"
            className="rounded-3xl border border-indigo-100 bg-white overflow-hidden shadow-card"
          >
            <div className="bg-gradient-to-r from-indigo-700 via-indigo-600 to-blue-600 px-6 py-5 text-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-white shrink-0">
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-100">
                    Interpretación Preliminar con IA
                  </div>
                  <h2 className="font-display text-base font-bold text-white">
                    Resultado {aiFeedback.instrumento} · {aiFeedback.momento}
                  </h2>
                </div>
              </div>
              <div className="rounded-2xl bg-white/15 backdrop-blur-sm border border-white/20 px-4 py-2 text-right">
                <div className="text-[10px] uppercase tracking-wider text-indigo-100">Puntaje obtenido</div>
                <div className="font-display text-xl font-extrabold text-white tabular-nums">
                  {aiFeedback.puntaje_total}{' '}
                  <span className="text-xs font-semibold text-indigo-100">/ {aiFeedback.escala_maxima}</span>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <p className="text-sm text-slate-800 leading-relaxed font-medium">
                {aiFeedback.resumen_preliminar}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-4">
                  <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 mb-2.5">
                    Observaciones clave
                  </h3>
                  <ul className="space-y-2 text-slate-700 leading-relaxed">
                    {aiFeedback.observaciones_clave.map((obs, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-1.5 shrink-0" />
                        <span>{obs}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl bg-indigo-50/60 border border-indigo-100 p-4">
                  <h3 className="font-display text-xs font-bold uppercase tracking-wider text-indigo-900 mb-2.5">
                    Sugerencias de seguimiento
                  </h3>
                  <ul className="space-y-2 text-indigo-950/90 leading-relaxed">
                    {aiFeedback.sugerencias_seguimiento.map((sug, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 mt-0.5 shrink-0" />
                        <span>{sug}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-2xl border border-amber-200/90 bg-amber-50/80 p-3.5 text-xs text-amber-950 flex gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  <strong>Aviso importante:</strong> {aiFeedback.disclaimer}
                </p>
              </div>
            </div>
          </section>
        )}

        {form ? (
          /* Creative 2-Column Guided Clinical Questionnaire Workspace */
          <form onSubmit={submit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Sticky Progress & Question Map Sidebar */}
            <aside className="lg:col-span-4 xl:col-span-3 lg:sticky lg:top-[86px] space-y-4">
              <div className="rounded-3xl border border-indigo-100/90 bg-white p-5 shadow-card space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => closeForm(true)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-slate-100/90 hover:bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-indigo-700 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Volver
                  </button>

                  {draftState === 'saving' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <Clock className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      Guardando…
                    </span>
                  ) : draftState === 'saved' ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                      <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                      Guardado
                    </span>
                  ) : null}
                </div>

                {/* Circular Progress + Instrument Header */}
                <div className="flex items-center gap-4">
                  <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                    <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90" aria-hidden="true">
                      <circle
                        cx="32"
                        cy="32"
                        r="26"
                        fill="none"
                        stroke="#EEF2FF"
                        strokeWidth="6"
                      />
                      <circle
                        cx="32"
                        cy="32"
                        r="26"
                        fill="none"
                        stroke="url(#student-progress-grad)"
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 26}
                        strokeDashoffset={2 * Math.PI * 26 * (1 - progressPct / 100)}
                        className="transition-all duration-300"
                      />
                      <defs>
                        <linearGradient id="student-progress-grad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
                          <stop stopColor="#7C3AED" />
                          <stop offset="0.5" stopColor="#4F46E5" />
                          <stop offset="1" stopColor="#3B82F6" />
                        </linearGradient>
                      </defs>
                    </svg>
                    <span className="absolute font-display text-xs font-extrabold text-slate-900 tabular-nums">
                      {progressPct}%
                    </span>
                  </div>

                  <div className="min-w-0">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200/70">
                      {form.oportunidad.codigo_instrumento} · {form.oportunidad.momento}
                    </span>
                    <h1 className="font-display text-base font-extrabold text-slate-900 mt-1 leading-tight">
                      {answeredCount} de {totalItems} respondidas
                    </h1>
                    <p className="text-[11px] text-slate-500 mt-0.5">v{form.oportunidad.numero_version}</p>
                  </div>
                </div>

                {/* Interactive Question Map */}
                <div className="space-y-2 pt-2 border-t border-indigo-50">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                    <span>Mapa de preguntas</span>
                    <span className="tabular-nums">
                      {totalItems - answeredCount === 0
                        ? '¡Completa!'
                        : `Faltan ${totalItems - answeredCount}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {form.items.map((item) => {
                      const done = answers[item.numero_item] !== undefined;
                      return (
                        <button
                          key={item.numero_item}
                          type="button"
                          onClick={() =>
                            document
                              .getElementById(`question-item-${item.numero_item}`)
                              ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                          }
                          aria-label={`Ir a pregunta ${item.numero_item}${done ? ' (respondida)' : ''}`}
                          className={`h-8 rounded-xl text-xs font-bold tabular-nums transition-all ${
                            done
                              ? 'bg-gradient-to-br from-indigo-600 to-blue-500 text-white shadow-sm'
                              : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                          }`}
                        >
                          {item.numero_item}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Contexto de Programa y Evento Índice (A05) */}
                {(form.oportunidad.codigo_programa || form.oportunidad.codigo_evento_local) && (
                  <div className="rounded-2xl border border-indigo-100 bg-slate-50/80 p-3.5 space-y-1.5 text-xs">
                    {form.oportunidad.codigo_programa && (
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Programa
                        </span>
                        <span className="font-semibold text-slate-800">
                          {form.oportunidad.codigo_programa} · {form.oportunidad.nombre_programa}
                        </span>
                        {form.oportunidad.periodo_academico && (
                          <span className="text-[11px] text-slate-500 ml-1">
                            ({form.oportunidad.periodo_academico})
                          </span>
                        )}
                      </div>
                    )}
                    {form.oportunidad.codigo_evento_local && (
                      <div className="pt-1 border-t border-slate-200/70">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block">
                          Evento índice asignado
                        </span>
                        <span className="font-semibold text-slate-900">
                          {form.oportunidad.codigo_evento_local}
                          {form.oportunidad.categoria_evento ? ` · ${form.oportunidad.categoria_evento}` : ''}
                          {form.oportunidad.anio_ocurrencia_aprox ? ` (${form.oportunidad.anio_ocurrencia_aprox})` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Instructions Box */}
                <div className="rounded-2xl bg-indigo-50/70 border border-indigo-100 p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-800">
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Instrucciones</span>
                  </div>
                  <p className="text-xs text-indigo-950/90 leading-relaxed">{form.oportunidad.instrucciones}</p>
                  {form.oportunidad.codigo_instrumento === 'PSS-10' && (
                    <p className="text-[11px] text-indigo-700/90 pt-1">
                      {form.oportunidad.texto_periodo} · Inversión automática en ítems 4, 5, 7 y 8.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={saveManual}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 transition-colors"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  Guardar borrador ahora
                </button>
              </div>
            </aside>

            {/* Right Question Stream */}
            <div className="lg:col-span-8 xl:col-span-9 space-y-4">
              {form.oportunidad.texto_periodo && (
                <div className="rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
                  <p className="text-sm font-bold text-slate-900">{form.oportunidad.texto_periodo}</p>
                </div>
              )}
              {form.items.map((item) => {
                const selectedVal = answers[item.numero_item];
                const isAnswered = selectedVal !== undefined;
                return (
                  <fieldset
                    id={`question-item-${item.numero_item}`}
                    key={item.numero_item}
                    className={`relative overflow-hidden rounded-3xl border bg-white p-5 sm:p-6 shadow-card transition-all ${
                      isAnswered
                        ? 'border-indigo-200 shadow-[0_8px_24px_-8px_rgba(79,70,229,0.14)]'
                        : 'border-indigo-100/70 hover:border-indigo-200/80'
                    }`}
                  >
                    {/* Left status accent bar */}
                    <span
                      aria-hidden="true"
                      className={`absolute inset-y-0 left-0 w-1.5 transition-colors ${
                        isAnswered
                          ? 'bg-gradient-to-b from-violet-600 via-indigo-600 to-blue-500'
                          : 'bg-slate-200/80'
                      }`}
                    />

                    <legend className="sr-only">
                      Pregunta {item.numero_item}: {item.texto_item}
                    </legend>

                    <div className="flex items-start justify-between gap-3 mb-5 pl-1.5">
                      <div className="flex items-start gap-3">
                        <span
                          className={`w-8 h-8 rounded-2xl text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums transition-all ${
                            isAnswered
                              ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-sm'
                              : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                          }`}
                        >
                          {item.numero_item}
                        </span>
                        <p className="text-sm sm:text-[15px] font-semibold text-slate-900 leading-snug pt-1">
                          {item.texto_item}
                        </p>
                      </div>
                      {isAnswered && (
                        <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          Respondida
                        </span>
                      )}
                    </div>

                    {/* Visual Spectrum Options */}
                    <div className="relative pl-1.5">
                      <div
                        aria-hidden="true"
                        className="hidden sm:block absolute left-10 right-10 top-6 h-0.5 bg-slate-100"
                      />
                      <div className="relative grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                        {form.opciones.map((option) => {
                          const checked = selectedVal === option.valor;
                          return (
                            <label
                              key={option.valor}
                              className={`relative flex sm:flex-col items-center sm:justify-center gap-3 sm:gap-2 rounded-2xl border px-3.5 py-3 text-left sm:text-center cursor-pointer transition-all select-none ${
                                checked
                                  ? 'border-indigo-600 bg-gradient-to-b from-indigo-50 to-white text-indigo-950 ring-2 ring-indigo-500/20 shadow-sm'
                                  : 'border-slate-200/90 bg-slate-50/50 text-slate-700 hover:bg-indigo-50/40 hover:border-indigo-200'
                              }`}
                            >
                              <input
                                type="radio"
                                name={`item-${item.numero_item}`}
                                required
                                value={option.valor}
                                checked={checked}
                                onChange={() => handleSelectOption(item.numero_item, option.valor)}
                                className="sr-only"
                              />
                              <span
                                className={`w-7 h-7 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums transition-all ${
                                  checked
                                    ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-sm scale-105'
                                    : 'bg-white border border-slate-300 text-slate-600'
                                }`}
                              >
                                {option.valor}
                              </span>
                              <span className="text-xs font-semibold leading-tight">{option.etiqueta}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </fieldset>
                );
              })}

              {/* Submit Bar */}
              <div className="rounded-3xl border border-indigo-100/90 bg-white p-5 sm:p-6 shadow-card flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <span className="w-9 h-9 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      Fecha efectiva de envío (servidor)
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="font-display text-sm font-bold text-slate-900 tabular-nums">
                        {form.oportunidad.hoy_lima || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })}
                      </span>
                      {(() => {
                        const hoy = form.oportunidad.hoy_lima || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
                        const enVentana = hoy >= form.oportunidad.fecha_ventana_inicio && hoy <= form.oportunidad.fecha_ventana_fin;
                        return (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              enVentana
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {enVentana ? 'Dentro de ventana' : 'Entrega tardía (fuera de ventana)'}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={saveManual}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 transition-colors"
                  >
                    <Save className="w-4 h-4" aria-hidden="true" />
                    Guardar borrador
                  </button>
                  <button
                    type="submit"
                    disabled={busy || answeredCount < totalItems}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-500 px-6 py-2.5 text-sm font-semibold text-white shadow-nav-active hover:from-violet-700 hover:via-indigo-700 hover:to-blue-600 disabled:opacity-45 transition-all"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    {busy ? 'Enviando…' : 'Enviar evaluación'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        ) : (
          /* Student Welcome Hero + Opportunity Cards (Full Width) */
          <div className="space-y-6">
            {/* Hero Banner with UNT Campus Photo */}
            <section className="relative overflow-hidden rounded-3xl bg-white border border-indigo-100/80 shadow-card">
              <div className="pointer-events-none absolute inset-y-0 right-0 w-full md:w-[50%] lg:w-[46%] overflow-hidden">
                <img
                  src="/images/unt-campus.jpg"
                  alt="Puerta principal de la Universidad Nacional de Trujillo"
                  width={1024}
                  height={768}
                  fetchPriority="high"
                  className="h-full w-full object-cover object-center opacity-20 md:opacity-90"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-r from-white via-white/95 md:via-white/60 to-transparent"
                />
                <div
                  aria-hidden="true"
                  className="hidden md:block absolute -left-20 -top-16 h-[140%] w-44 rounded-full bg-gradient-to-b from-indigo-500/20 via-blue-400/15 to-transparent blur-xl"
                />
              </div>

              <div className="relative z-10 p-6 sm:p-8 lg:p-9 space-y-5">
                <div className="space-y-2.5 max-w-2xl">
                  <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50/95 border border-indigo-100 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm">
                    <GraduationCap className="w-4 h-4 text-indigo-600" aria-hidden="true" />
                    Universidad Nacional de Trujillo · Portal Estudiantil
                  </div>

                  <h1 className="font-display text-2xl sm:text-3xl lg:text-[36px] font-extrabold tracking-tight text-slate-900 leading-[1.12]">
                    Mis Evaluaciones de{' '}
                    <span className="bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-500 bg-clip-text text-transparent">
                      Bienestar
                    </span>
                  </h1>

                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Completa tus cuestionarios estandarizados (<strong className="text-slate-800">PSS-10</strong> y{' '}
                    <strong className="text-slate-800">PCL-5</strong>). Tus respuestas son privadas, se guardan automáticamente en borrador y se califican en el servidor.
                  </p>

                  <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
                    <span className="h-1 w-10 rounded-full bg-indigo-600" />
                    <span className="h-1 w-5 rounded-full bg-indigo-200" />
                  </div>
                </div>
              </div>
            </section>

            {/* 3 Summary Stat Cards (Full Width) */}
            <section
              aria-label="Resumen de evaluaciones del estudiante"
              className="grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <article className="relative overflow-hidden rounded-2xl border border-indigo-100/80 bg-white p-5 pb-6 shadow-card">
                <div className="flex items-center gap-3 mb-2">
                  <span className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md shadow-amber-500/25 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Pendientes</span>
                </div>
                <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                  {pendientes.length}
                </div>
              </article>

              <article className="relative overflow-hidden rounded-2xl border border-indigo-100/80 bg-white p-5 pb-6 shadow-card">
                <div className="flex items-center gap-3 mb-2">
                  <span className="w-9 h-9 rounded-full bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-md shadow-emerald-500/25 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Completadas</span>
                </div>
                <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                  {completadas.length}
                </div>
              </article>

              <article className="relative overflow-hidden rounded-2xl border border-indigo-100/80 bg-white p-5 pb-6 shadow-card">
                <div className="flex items-center gap-3 mb-2">
                  <span className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-md shadow-indigo-500/25 flex items-center justify-center shrink-0">
                    <Layers className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Total asignadas</span>
                </div>
                <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                  {opportunities.length}
                </div>
              </article>
            </section>

            {/* Pending Cards */}
            <section className="space-y-3">
              <h2 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
                Evaluaciones pendientes ({pendientes.length})
              </h2>
              {loadingList ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-44 rounded-3xl border border-indigo-100 bg-white p-5 animate-pulse" />
                  ))}
                </div>
              ) : pendientes.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {pendientes.map((op) => (
                    <article
                      key={op.id_oportunidad}
                      className="rounded-3xl border border-indigo-100/80 bg-white p-6 shadow-card hover:shadow-card-hover hover:-translate-y-0.5 hover:border-indigo-300/80 transition-all flex flex-col justify-between gap-5"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                              op.codigo_instrumento === 'PSS-10'
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200/80'
                                : 'bg-blue-50 text-blue-700 border-blue-200/80'
                            }`}
                          >
                            {op.codigo_instrumento} · {op.momento}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {op.estado === 'BORRADOR' ? 'En borrador' : 'Pendiente'}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-bold text-slate-900">
                          {op.codigo_instrumento === 'PSS-10'
                            ? 'Escala de Estrés Percibido (10 ítems)'
                            : 'Lista de Síntomas Postraumáticos (20 ítems)'}
                        </h3>
                        {op.codigo_programa && (
                          <p className="text-xs font-semibold text-indigo-700">
                            {op.codigo_programa} · {op.nombre_programa}
                            {op.periodo_academico ? ` (${op.periodo_academico})` : ''}
                          </p>
                        )}
                        {op.codigo_evento_local && (
                          <div className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50/90 border border-amber-200/80 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                            <span>
                              Evento {op.codigo_evento_local}
                              {op.categoria_evento ? ` · ${op.categoria_evento}` : ''}
                              {op.anio_ocurrencia_aprox ? ` (${op.anio_ocurrencia_aprox})` : ''}
                            </span>
                          </div>
                        )}
                        <p className="text-xs text-slate-500">
                          Ventana: <strong className="text-slate-700">{op.fecha_ventana_inicio}</strong> al{' '}
                          <strong className="text-slate-700">{op.fecha_ventana_fin}</strong> · v{op.numero_version}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => open(op.id_oportunidad)}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-500 px-4 py-2.5 text-xs font-semibold text-white shadow-nav-active hover:from-violet-700 hover:via-indigo-700 hover:to-blue-600 transition-all"
                      >
                        <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                        {op.estado === 'BORRADOR' ? 'Continuar borrador' : 'Comenzar evaluación'}
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="rounded-3xl border border-indigo-100/80 bg-white shadow-card">
                  <EmptyState
                    title="¡Todo al día!"
                    description="No tienes evaluaciones pendientes por responder en este momento."
                    icon="inbox"
                  />
                </div>
              )}
            </section>

            {/* Completed Cards */}
            {completadas.length > 0 && (
              <section className="space-y-3">
                <h2 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
                  Evaluaciones completadas ({completadas.length})
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {completadas.map((op) => (
                    <article
                      key={op.id_oportunidad}
                      className="rounded-2xl border border-indigo-100/70 bg-white/90 p-5 shadow-card flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900">
                          {op.codigo_instrumento} · {op.momento}
                        </div>
                        {op.codigo_programa && (
                          <div className="text-xs font-semibold text-indigo-700 truncate">
                            {op.codigo_programa} · {op.nombre_programa}
                          </div>
                        )}
                        {op.codigo_evento_local && (
                          <div className="text-[11px] font-medium text-amber-800 truncate">
                            {op.codigo_evento_local}
                            {op.categoria_evento ? ` · ${op.categoria_evento}` : ''}
                            {op.anio_ocurrencia_aprox ? ` (${op.anio_ocurrencia_aprox})` : ''}
                          </div>
                        )}
                        <div className="text-xs text-slate-500 mt-0.5">
                          Ventana: {op.fecha_ventana_inicio} – {op.fecha_ventana_fin}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Completada
                      </span>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
