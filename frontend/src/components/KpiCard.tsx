'use client';

import type { LucideIcon } from 'lucide-react';
import { ArrowUpRight } from 'lucide-react';
import type { SemaforoEstado } from '@/lib/api';
import { KPI_STATUS_COLORS } from '@/lib/kpi-status-colors';
import { SemaforoBadge } from './SemaforoBadge';

interface KpiCardProps {
  code: string;
  title: string;
  value: string;
  unit?: string;
  semaforo?: SemaforoEstado;
  metaLabel?: string;
  subtitle?: string;
  progressPct?: number | null;
  accent?: 'teal' | 'sky' | 'indigo' | 'emerald' | 'amber' | 'rose';
  Icon?: LucideIcon;
  onClick?: () => void;
}

const ACCENT_STYLES = {
  indigo: {
    iconGrad: 'from-violet-600 to-indigo-600 shadow-indigo-500/30',
    bar: 'bg-gradient-to-r from-violet-600 to-indigo-500',
    code: 'text-indigo-700 bg-indigo-50 border-indigo-200/70',
    metaBg: 'bg-indigo-50 text-indigo-700',
    waveStroke: '#3a8bed',
    waveFill: '#5ca1f6',
  },
  sky: {
    iconGrad: 'from-blue-500 to-sky-500 shadow-blue-500/30',
    bar: 'bg-gradient-to-r from-blue-500 to-sky-400',
    code: 'text-blue-700 bg-blue-50 border-blue-200/70',
    metaBg: 'bg-blue-50 text-blue-700',
    waveStroke: '#3B82F6',
    waveFill: '#60A5FA',
  },
  teal: {
    iconGrad: 'from-violet-600 to-indigo-600 shadow-indigo-500/30',
    bar: 'bg-gradient-to-r from-indigo-600 to-blue-500',
    code: 'text-indigo-700 bg-indigo-50 border-indigo-200/70',
    metaBg: 'bg-indigo-50 text-indigo-700',
    waveStroke: '#63a3f1',
    waveFill: '#818CF8',
  },
  emerald: {
    iconGrad: 'from-emerald-500 to-teal-500 shadow-emerald-500/30',
    bar: 'bg-gradient-to-r from-emerald-500 to-teal-400',
    code: 'text-emerald-700 bg-emerald-50 border-emerald-200/70',
    metaBg: 'bg-emerald-50 text-emerald-700',
    waveStroke: '#10B981',
    waveFill: '#34D399',
  },
  amber: {
    iconGrad: 'from-amber-500 to-orange-500 shadow-amber-500/30',
    bar: 'bg-gradient-to-r from-amber-500 to-orange-400',
    code: 'text-amber-700 bg-amber-50 border-amber-200/70',
    metaBg: 'bg-amber-50 text-amber-700',
    waveStroke: '#F59E0B',
    waveFill: '#FBBF24',
  },
  rose: {
    iconGrad: 'from-rose-500 to-pink-500 shadow-rose-500/30',
    bar: 'bg-gradient-to-r from-rose-500 to-pink-400',
    code: 'text-rose-700 bg-rose-50 border-rose-200/70',
    metaBg: 'bg-rose-50 text-rose-700',
    waveStroke: '#F43F5E',
    waveFill: '#FB7185',
  },
};

export function KpiCard({
  code,
  title,
  value,
  unit,
  semaforo,
  metaLabel,
  subtitle,
  progressPct,
  accent = 'indigo',
  Icon,
  onClick,
}: KpiCardProps) {
  const style = ACCENT_STYLES[accent];
  const tone=semaforo?KPI_STATUS_COLORS[semaforo]:undefined;
  const barColor =
    semaforo === 'BUENO'
      ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
      : semaforo === 'REGULAR'
        ? 'bg-gradient-to-r from-amber-500 to-orange-400'
        : semaforo === 'MALO'
          ? 'bg-gradient-to-r from-rose-500 to-pink-400'
          : style.bar;

  const clampedPct =
    progressPct != null && Number.isFinite(progressPct)
      ? Math.max(0, Math.min(100, progressPct))
      : null;

  const Wrapper = onClick ? 'button' : 'article';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      data-kpi-state={semaforo}
      style={tone?{background:tone.background,borderColor:tone.border,boxShadow:'none'}:undefined}
      className={`admin-kpi group relative w-full overflow-hidden text-left rounded-2xl border border-indigo-100/80 bg-white p-5 pb-6 shadow-card transition-all duration-200 flex flex-col justify-between ${
        onClick
          ? 'hover:shadow-card-hover hover:-translate-y-0.5 hover:border-indigo-300/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 cursor-pointer'
          : ''
      }`}
    >
      {Icon && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-16 opacity-[0.07]"
          style={{ color: tone?.accent||style.waveStroke }}
        >
          <Icon className="h-28 w-28" strokeWidth={1.25} focusable="false" />
        </span>
      )}
      {/* Decorative soft sparkline wave along bottom */}
      <svg
        viewBox="0 0 240 44"
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-10 opacity-75"
      >
        <path
          d="M0 34 C 35 28, 55 36, 90 26 C 125 16, 150 28, 185 18 C 210 11, 228 16, 240 12 L 240 44 L 0 44 Z"
          fill={tone?.accent||style.waveFill}
          fillOpacity="0.14"
        />
        <path
          d="M0 34 C 35 28, 55 36, 90 26 C 125 16, 150 28, 185 18 C 210 11, 228 16, 240 12"
          stroke={tone?.accent||style.waveStroke}
          strokeOpacity="0.4"
          strokeWidth="1.75"
          fill="none"
        />
      </svg>

      <div className="relative z-10">
        <div className="flex items-center justify-between gap-2 mb-3.5 min-h-7">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="min-w-0">
              <span
                style={tone?{color:tone.value,background:tone.soft,borderColor:tone.border}:undefined}
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase border ${style.code}`}
              >
                {code}
              </span>
            </div>
          </div>
          {semaforo ? (
            <SemaforoBadge estado={semaforo} size="xs" />
          ) : onClick ? (
            <ArrowUpRight
              className="w-4 h-4 text-slate-300 group-hover:text-indigo-600 transition-colors shrink-0"
              aria-hidden="true"
            />
          ) : null}
        </div>

        <h3 className="text-xs font-semibold text-slate-600 leading-snug line-clamp-2 min-h-[2rem]">
          {title}
        </h3>

        <div className="mt-2 flex items-baseline gap-1.5">
          <span style={tone?{color:tone.value}:undefined} className="font-display text-2xl sm:text-[27px] font-extrabold tracking-tight text-slate-900 tabular-nums">
            {value}
          </span>
          {unit && <span style={tone?{color:tone.value}:undefined} className="text-xs font-semibold text-slate-500">{unit}</span>}
        </div>
      </div>

      <div className="relative z-10 mt-4 space-y-2">
        {clampedPct !== null && (
          <div className="h-1.5 w-full rounded-full bg-slate-100/90 overflow-hidden" aria-hidden="true">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${clampedPct}%`,...(tone?{background:tone.accent}:{}) }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]">
          {subtitle && <span className="text-slate-500 font-medium tabular-nums">{subtitle}</span>}
          {metaLabel && (
            <span style={tone?{color:tone.value,background:tone.soft}:undefined} className={`font-semibold px-2 py-0.5 rounded-full ${style.metaBg}`}>
              {metaLabel}
            </span>
          )}
        </div>
      </div>
    </Wrapper>
  );
}
