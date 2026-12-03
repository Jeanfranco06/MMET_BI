'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  LogOut,
  ShieldAlert,
  Sparkles,
  User,
} from 'lucide-react';
import { useNotifications } from './NotificationProvider';
import { api } from '@/lib/api';
import { SectionLoading } from './SectionLoading';
import { BrandLogo } from './BrandLogo';
import { StudentEvaluationOverview } from './StudentEvaluationOverview';
import type { EvaluationOpportunity } from '@/lib/evaluation-pairs';
import { StudentQuestionnaire } from './StudentQuestionnaire';
import questionnaireStyles from './StudentQuestionnaire.module.css';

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
  const notify = useNotifications();
  function setMessage(value: string | null) { setMessageState(value); if (value) notify({ type: 'success', text: value }); }
  function setError(value: string | null) { setErrorState(value); if (value) notify({ type: 'error', text: value }); }
  const [navigationTick, setNavigationTick] = useState(0);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const openRequest = useRef(0);
  const [opportunities, setOpportunities] = useState<EvaluationOpportunity[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [form, setForm] = useState<FormModel | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [draftState, setDraftState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [message, setMessageState] = useState<string | null>(null);
  const [error, setErrorState] = useState<string | null>(null);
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
      setDraftState('saving');
      try {
        await api.saveMyEvaluationDraft(form.oportunidad.id_oportunidad, respuestas);
        setDraftState('saved');
        dirtyRef.current = false;
      } catch {
        setDraftState('idle');
        setError('No se pudo guardar el borrador automáticamente. Guarda tus respuestas antes de salir.');
      }
    }, 1200);

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [answers, form]);

  const open = useCallback(async (id: number, updateHistory = true) => {
    const request = ++openRequest.current;
    setNavigationTick(tick => tick + 1);
    setOpeningId(id);
    setError(null);
    setMessage(null);
    setAiFeedback(null);
    setDraftState('idle');
    dirtyRef.current = false;
    try {
      const next = (await api.getMyEvaluation(id)) as FormModel;
      if (request !== openRequest.current) return;
      setForm(next);
      setAnswers(Object.fromEntries(next.respuestas.map((a) => [a.numero_item, a.valor])));
      if (updateHistory && readEvaluationIdFromUrl() !== id) {
        syncEvaluationUrl(id, 'push');
      }
    } catch (e: any) {
      if (request !== openRequest.current) return;
      setForm(null);
      setError(e.message);
      if (!updateHistory) syncEvaluationUrl(null, 'replace');
    } finally {
      if (request === openRequest.current) setOpeningId(null);
    }
  }, []);

  const closeForm = useCallback((updateHistory = true) => {
    ++openRequest.current;
    setOpeningId(null);
    setNavigationTick(tick => tick + 1);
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
        closeForm(false);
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

  const handleClearAnswer = (numeroItem: number) => {
    dirtyRef.current = true;
    setDraftState('idle');
    setMessage(null);
    setAnswers((old) => {
      const next = { ...old };
      delete next[numeroItem];
      return next;
    });
  };

  const saveManual = async () => {
    if (!form) return false;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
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
      return true;
    } catch (e: any) {
      setError(e.message);
      setDraftState('idle');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const backToEvaluations = async () => {
    if (busy) return;
    if (form && dirtyRef.current && !(await saveManual())) return;
    closeForm(true);
    await loadList();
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
      setNavigationTick(tick => tick + 1);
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

  return (
    <div className={questionnaireStyles.portal}>
      <header className={questionnaireStyles.portalHeader}>
        <div className={questionnaireStyles.headerInner}>
          <BrandLogo flat variant="light" subtitle="Bienestar Estudiantil · UNT" />
          <nav className={questionnaireStyles.headerNav} aria-label="Navegación del portal">
            <button type="button" onClick={backToEvaluations} aria-current={!form ? 'page' : undefined} disabled={busy}>
              <ClipboardCheck size={17} aria-hidden="true" /> Mis evaluaciones
            </button>
          </nav>
          <div className={questionnaireStyles.headerUser}>
            <span className={questionnaireStyles.userName}><User size={16} aria-hidden="true" />{username}</span>
            <button type="button" onClick={handleLogoutClick} className={questionnaireStyles.logout}>
              <LogOut size={16} aria-hidden="true" /><span>Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className={questionnaireStyles.portalMain}>
        <SectionLoading resetKey={String(navigationTick)} loading={loadingList || openingId !== null} label={openingId !== null || form ? "Preparando tu cuestionario" : "Cargando tus evaluaciones"}>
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
          <StudentQuestionnaire
            key={form.oportunidad.id_oportunidad}
            model={form}
            answers={answers}
            busy={busy}
            draftState={draftState}
            onAnswer={handleSelectOption}
            onClear={handleClearAnswer}
            onSave={saveManual}
            onBack={backToEvaluations}
            onSubmit={submit}
          />
        ) : (
          <StudentEvaluationOverview opportunities={opportunities} loading={loadingList} onOpen={open} />
        )}
        </SectionLoading>
      </main>
    </div>
  );
}
