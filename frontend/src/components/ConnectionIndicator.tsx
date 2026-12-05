'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, CircleCheck, CircleX, Clock3, Cloud, Database, Server, TriangleAlert } from 'lucide-react';
import { getConnectionStatus, type ConnectionStatus } from '@/lib/api';
import styles from './ConnectionIndicator.module.css';

type Status = ConnectionStatus | 'checking' | 'unreachable';

export function useConnectionStatus(): Status {
  const [status, setStatus] = useState<Status>('checking');

  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;

    async function check() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 5_000);
      try {
        const result = await getConnectionStatus(controller.signal);
        if (active) setStatus(result);
      } catch {
        if (active) setStatus('unreachable');
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }

    const interval = window.setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    void check();
    return () => {
      active = false;
      request?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, []);

  return status;
}

function describe(status: Status) {
  if (status === 'checking') {
    return {
      tone: 'neutral' as const,
      profile: 'Conexión del sistema',
      shortProfile: 'Comprobando…',
      label: 'Comprobando conexión…',
      icon: Clock3,
    };
  }
  if (status === 'unreachable') {
    return {
      tone: 'bad' as const,
      profile: 'Conexión del sistema',
      shortProfile: 'Sin conexión',
      label: 'Backend sin respuesta',
      icon: CircleX,
    };
  }

  const profile =
    status.mode === 'oci'
      ? 'Oracle Cloud'
      : status.mode === 'local'
        ? 'PostgreSQL local'
        : 'Destino sin verificar';
  const shortProfile =
    status.mode === 'oci'
      ? 'Oracle Cloud'
      : status.mode === 'local'
        ? 'PostgreSQL local'
        : 'Sin verificar';
  const oltp = status.oltp.responseMs;
  const dm = status.dm.responseMs;

  if (oltp === null && dm === null) {
    return { tone: 'bad' as const, profile, shortProfile, label: 'Bases sin respuesta', icon: CircleX };
  }
  if (oltp === null || dm === null) {
    return {
      tone: 'slow' as const,
      profile,
      shortProfile,
      label: `${oltp === null ? 'OLTP' : 'Data Mart'} sin respuesta`,
      icon: TriangleAlert,
    };
  }

  return Math.max(oltp, dm) > 500
    ? { tone: 'slow' as const, profile, shortProfile, label: 'Respuesta lenta', icon: TriangleAlert }
    : { tone: 'good' as const, profile, shortProfile, label: 'Disponible', icon: CircleCheck };
}

function formatCheckedTime(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function ProbeMetrics({ reading, compact = false }: { reading: ConnectionStatus | null; compact?: boolean }) {
  const probes = [
    { label: 'OLTP', probe: reading?.oltp },
    { label: 'Data Mart', probe: reading?.dm },
  ];

  return (
    <dl className={compact ? styles.popoverMetrics : styles.metrics} aria-label="Tiempo de respuesta por base">
      {probes.map(({ label: name, probe }) => {
        const latency = probe?.responseMs;
        const ok = typeof latency === 'number';
        return (
          <div className={compact ? styles.popoverMetric : styles.metric} key={name}>
            <dt>{name}</dt>
            <dd>
              {ok ? <>{latency} <span>ms</span></> : <span className={styles.noMetric}>Sin medición</span>}
            </dd>
            {compact && (
              <span className={`${styles.probeState} ${ok ? styles.probeOk : styles.probeDown}`}>
                {ok ? 'En línea' : 'Sin respuesta'}
              </span>
            )}
          </div>
        );
      })}
    </dl>
  );
}

function HeaderConnectionIndicator({ status }: { status: Status }) {
  const id = useId();
  const panelId = `${id}-panel`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);

  const { tone, profile, shortProfile, label, icon: StatusIcon } = describe(status);
  const reading = typeof status === 'object' ? status : null;
  const SourceIcon = reading?.mode === 'oci' ? Cloud : reading?.mode === 'local' ? Server : Database;
  const oltpMs = reading?.oltp.responseMs;
  const dmMs = reading?.dm.responseMs;
  const maxLatency =
    typeof oltpMs === 'number' && typeof dmMs === 'number'
      ? Math.max(oltpMs, dmMs)
      : typeof oltpMs === 'number'
        ? oltpMs
        : typeof dmMs === 'number'
          ? dmMs
          : null;
  const checkedTime = formatCheckedTime(reading?.checkedAt);

  useEffect(() => {
    const button = triggerRef.current;
    const panel = panelRef.current;
    if (!button || !panel) return;

    const nativePopover = 'showPopover' in HTMLElement.prototype;
    let isOpen = false;

    const position = () => {
      if (
        nativePopover &&
        CSS.supports('position-area: block-end') &&
        typeof ToggleEvent !== 'undefined' &&
        'source' in ToggleEvent.prototype
      ) {
        return;
      }
      panel.style.setProperty('position-area', 'none');
      const r = button.getBoundingClientRect();
      const m = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(12, Math.min(r.right - m.width, window.innerWidth - m.width - 12))}px`;
      panel.style.top = `${Math.max(12, r.bottom + m.height + 8 > window.innerHeight ? r.top - m.height - 8 : r.bottom + 8)}px`;
    };

    const syncOpen = (value: boolean) => {
      isOpen = value;
      setOpened(value);
      if (value) position();
    };

    const close = () => {
      if (nativePopover) {
        if (panel.matches(':popover-open')) panel.hidePopover();
      } else {
        panel.hidden = true;
        syncOpen(false);
      }
    };

    if (!nativePopover) {
      panel.hidden = true;
      panel.dataset.manual = 'true';
    }

    const onToggle = (e: Event) => syncOpen((e as ToggleEvent).newState === 'open');
    const onClick = () => {
      if (nativePopover) {
        // Fallback when popovertarget isn't supported alongside anchor positioning source
        if (!('popoverTargetElement' in button)) {
          (panel as any).togglePopover({ source: button });
        }
      } else {
        panel.hidden = !panel.hidden;
        syncOpen(!panel.hidden);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isOpen && e.key === 'Escape') {
        e.preventDefault();
        close();
        button.focus({ preventScroll: true });
      }
    };
    const onOutside = (e: Event) => {
      if (!nativePopover && isOpen && !panel.contains(e.target as Node) && !button.contains(e.target as Node)) {
        close();
      }
    };

    panel.addEventListener('toggle', onToggle);
    button.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);

    return () => {
      panel.removeEventListener('toggle', onToggle);
      button.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, []);

  return (
    <div className={styles.headerWrap}>
      <button
        ref={triggerRef}
        type="button"
        popoverTarget={panelId}
        aria-expanded={opened}
        aria-controls={panelId}
        aria-label={`Estado de conexión: ${profile}, ${label}`}
        className={`${styles.pill} ${styles[tone]}`}
      >
        <span className={styles.dot} aria-hidden="true" />
        <SourceIcon size={14} className={styles.pillIcon} aria-hidden="true" />
        <span className={styles.pillProfile}>{shortProfile}</span>
        <span className={styles.pillDivider} aria-hidden="true" />
        <span className={styles.pillLatency}>
          {maxLatency !== null ? `${maxLatency} ms` : '—'}
        </span>
        <ChevronDown size={13} className={styles.pillChevron} aria-hidden="true" />
      </button>

      <div
        ref={panelRef}
        id={panelId}
        popover="auto"
        role="region"
        aria-label="Detalle de conexión del sistema"
        className={`${styles.popover} ${styles[tone]}`}
      >
        <div className={styles.popoverHeader}>
          <span className={styles.popoverIcon} aria-hidden="true">
            <SourceIcon size={18} />
          </span>
          <div className={styles.popoverTitle}>
            <strong>{profile}</strong>
            <span className={styles.popoverBadge}>
              <StatusIcon size={13} aria-hidden="true" />
              {label}
            </span>
          </div>
        </div>

        <ProbeMetrics reading={reading} compact />

        <div className={styles.popoverFooter}>
          <span>{checkedTime ? `Comprobado a las ${checkedTime}` : 'Verificando disponibilidad…'}</span>
        </div>
      </div>
    </div>
  );
}

export function ConnectionIndicator({
  status,
  variant = 'card',
}: {
  status: Status;
  variant?: 'card' | 'header';
}) {
  if (variant === 'header') {
    return <HeaderConnectionIndicator status={status} />;
  }

  const { tone, profile, label, icon: StatusIcon } = describe(status);
  const reading = typeof status === 'object' ? status : null;
  const SourceIcon = reading?.mode === 'oci' ? Cloud : reading?.mode === 'local' ? Server : Database;

  return (
    <section aria-label="Conexión del sistema" className={`${styles.indicator} ${styles[tone]}`}>
      <div className={styles.summary} role="status">
        <span className={styles.sourceIcon} aria-hidden="true"><SourceIcon size={19} /></span>
        <span className={styles.summaryText}>
          <strong className={styles.profile}>{profile}</strong>
          <span className={styles.state}><StatusIcon size={14} aria-hidden="true" />{label}</span>
        </span>
      </div>
      <ProbeMetrics reading={reading} />
    </section>
  );
}
