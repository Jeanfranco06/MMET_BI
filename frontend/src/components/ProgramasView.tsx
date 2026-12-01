'use client';
import { useEffect, useId, useState } from 'react';
import { api, type ProgramaForm, type ProgramaOltp, type Tecnica } from '@/lib/api';
import { ModalDialog } from './ModalDialog';
const labels: Record<Exclude<keyof ProgramaForm, 'practicas'>, string> = { codigo_programa: 'Código del programa', nombre_programa: 'Nombre del programa', periodo_academico: 'Período académico', fecha_inicio: 'Inicio del programa', fecha_cierre: 'Cierre del programa', ventana_inicial_inicio: 'Evaluación inicial: desde', ventana_inicial_fin: 'Evaluación inicial: hasta', ventana_final_inicio: 'Evaluación final: desde', ventana_final_fin: 'Evaluación final: hasta' };
function blank(): ProgramaForm {
    const date = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    const plus = (days: number) => new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
    return { codigo_programa: '', nombre_programa: '', periodo_academico: '2026-II', fecha_inicio: date, fecha_cierre: plus(28), ventana_inicial_inicio: date, ventana_inicial_fin: plus(7), ventana_final_inicio: plus(21), ventana_final_fin: plus(28), practicas: [] };
}
export function ProgramasView({ userRole, onDataMutated }: {
    userRole: string;
    onDataMutated: () => void;
}) {
    const uid = useId();
    const canEdit = ['ADMIN', 'COORDINACION'].includes(userRole);
    const [programs, setPrograms] = useState<ProgramaOltp[]>([]);
    const [techniques, setTechniques] = useState<Tecnica[]>([]);
    const [form, setForm] = useState<ProgramaForm>(blank);
    const [editing, setEditing] = useState<number | null>(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    async function load() { setLoading(true); try {
        const c = await api.getCatalogoOperativo();
        setPrograms(c.programas);
        setTechniques(c.practicas);
    }
    catch (e: any) {
        setError(e.message);
    }
    finally {
        setLoading(false);
    } }
    useEffect(() => { void load(); }, []);
    function edit(p?: ProgramaOltp) { setError(''); setEditing(p?.id_programa ?? null); setForm(p ? { ...p, practicas: p.practicas.map(t => t.id_practica) } : blank()); setOpen(true); }
    async function save(e: React.FormEvent) {
        e.preventDefault();
        setError('');
        if (!form.practicas.length) {
            setError('Selecciona al menos una técnica.');
            return;
        }
        setBusy(true);
        try {
            if (editing)
                await api.editarPrograma(editing, form);
            else
                await api.crearPrograma(form);
            setOpen(false);
            setMessage('Programa y técnicas guardados. Disponible inmediatamente en Sesiones e Inscripciones; en BI después del ETL.');
            await load();
            onDataMutated();
        }
        catch (e: any) {
            setError(e.message);
        }
        finally {
            setBusy(false);
        }
    }
    async function state(p: ProgramaOltp, estado: string) { setBusy(true); setError(''); try {
        await api.estadoPrograma(p.id_programa, estado);
        setMessage('Estado actualizado. La composición y ventanas quedan bloqueadas al activar o utilizar el programa.');
        await load();
        onDataMutated();
    }
    catch (e: any) {
        setError(e.message);
    }
    finally {
        setBusy(false);
    } }
    return <div className="space-y-5">
  <div className="rounded-2xl bg-white border p-6 flex flex-wrap justify-between gap-4"><div><h2 className="text-xl font-bold">Programas y composición de técnicas</h2><p className="text-sm text-slate-600">Un programa reúne una técnica o una combinación. Cada sesión utiliza una de sus técnicas autorizadas.</p></div>{canEdit && <button type="button" onClick={() => edit()} className="rounded-xl bg-teal-700 text-white px-4 py-3 font-semibold">Crear programa</button>}</div>
  {message && <p role="status" className="rounded-xl bg-teal-50 p-4 text-teal-900">{message}</p>}{error && !open && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{error}</p>}
  <div className="overflow-x-auto rounded-2xl border bg-white"><table className="w-full text-left text-sm"><caption className="p-4 text-left font-semibold">Programas del OLTP · {loading ? 'Cargando…' : `${programs.length} registros`}</caption><thead className="bg-slate-50"><tr>{['Programa', 'Técnicas incluidas', 'Intervención', 'Fechas y ventanas', 'Estado', 'Gestión'].map(l => <th key={l} scope="col" className="p-3">{l}</th>)}</tr></thead><tbody>{programs.map(p => <tr key={p.id_programa} className="border-t align-top"><th scope="row" className="p-3"><div>{p.codigo_programa}</div><div className="font-normal">{p.nombre_programa}</div><small>{p.periodo_academico}</small></th><td className="p-3">{p.practicas.map(t => <div key={t.id_practica}>{t.codigo_practica} · {t.nombre_practica}</div>)}</td><td className="p-3">{p.practicas.length === 1 ? 'Técnica única' : 'Combinación de técnicas (Mixto)'}</td><td className="p-3 text-xs"><div>Programa: {p.fecha_inicio} — {p.fecha_cierre}</div><div>Inicial: {p.ventana_inicial_inicio} — {p.ventana_inicial_fin}</div><div>Final: {p.ventana_final_inicio} — {p.ventana_final_fin}</div></td><td className="p-3">{p.estado_programa}</td><td className="p-3">{canEdit && <><button type="button" disabled={!p.composicion_editable || busy} onClick={() => edit(p)} className="p-2 underline disabled:text-slate-400">Editar</button>{p.estado_programa === 'PLANIFICADO' && <button type="button" disabled={busy} onClick={() => state(p, 'ACTIVO')} className="p-2 underline">Activar</button>}{p.estado_programa === 'ACTIVO' && <button type="button" disabled={busy} onClick={() => state(p, 'FINALIZADO')} className="p-2 underline">Finalizar</button>}{['PLANIFICADO', 'ACTIVO'].includes(p.estado_programa) && <button type="button" disabled={busy} onClick={() => state(p, 'CANCELADO')} className="p-2 underline">Cancelar programa</button>}</>}{!p.composicion_editable && <p className="text-xs text-slate-500">Composición y ventanas bloqueadas por estado o uso. Para otra intervención, crea otro programa.</p>}</td></tr>)}</tbody></table></div>
  <ModalDialog open={open} onClose={() => { if (!busy)
        setOpen(false); }} title={editing ? 'Editar programa' : 'Crear programa'} subtitle="Selecciona las técnicas; la clasificación se calcula automáticamente.">
   <form onSubmit={save} className="space-y-4" aria-label={editing ? 'Editar programa' : 'Crear programa'}>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{(Object.keys(labels) as Array<keyof typeof labels>).map(k => <div key={k}><label htmlFor={`${uid}-${k}`} className="block text-xs font-semibold mb-1">{labels[k]} *</label><input id={`${uid}-${k}`} name={k} required type={k.startsWith('fecha_') || k.startsWith('ventana_') ? 'date' : 'text'} maxLength={k === 'codigo_programa' ? 40 : k === 'nombre_programa' ? 150 : 20} readOnly={!!editing && k === 'codigo_programa'} value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} className="w-full rounded-lg border border-slate-400 p-3 focus-visible:outline-teal-600"/></div>)}</div>
    <fieldset className="space-y-2"><legend className="font-semibold">Técnicas del programa · selecciona al menos una *</legend>{techniques.map(t => <label key={t.id_practica} className="flex items-center gap-3 p-3 rounded-lg border"><input type="checkbox" name="practicas" value={t.id_practica} checked={form.practicas.includes(t.id_practica)} onChange={e => setForm(f => ({ ...f, practicas: e.target.checked ? [...f.practicas, t.id_practica] : f.practicas.filter(id => id !== t.id_practica) }))} className="h-5 w-5 accent-teal-700"/>{t.codigo_practica} · {t.nombre_practica}</label>)}</fieldset>
    <p role="status" className="text-sm text-slate-600">Seleccionadas: {techniques.filter(t => form.practicas.includes(t.id_practica)).map(t => t.codigo_practica).join(', ') || 'Ninguna'}. {form.practicas.length === 1 ? 'Unicomponente' : form.practicas.length > 1 ? 'Mixto: combinación de técnicas' : ''}</p>
    {error && <p role="alert" className="text-rose-700">{error}</p>}<button type="submit" disabled={busy} className="rounded-xl bg-teal-700 text-white px-5 py-3">{busy ? 'Guardando…' : 'Guardar programa'}</button>
   </form>
  </ModalDialog>
 </div>;
}
