'use client';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { BrandLogo } from './BrandLogo';
import styles from './SectionLoading.module.css';

// More than one boundary may be mounted; release the page only when all are ready.
const activeLoaders = new Set<symbol>();

export function SectionLoader({ label }: { label: string }) {
  return <div className={styles.loader}>
    <div className={styles.mark}>
      <progress className={styles.ring} aria-label={label} />
      <div className={styles.logo} aria-hidden="true"><BrandLogo compact flat /></div>
    </div>
    <div className={styles.copy}><p role="status" aria-live="polite">{label}</p><span>Un momento, por favor</span></div>
  </div>;
}

/** Keep views mounted so their data loads concurrently with the presentation delay. */
export function SectionLoading({ resetKey, loading = false, label, children }: { resetKey: string; loading?: boolean; label: string; children: ReactNode }) {
  const [readyKey, setReadyKey] = useState<string | null>(null);
  useLayoutEffect(() => {
    setReadyKey(null);
    const timer = window.setTimeout(() => setReadyKey(resetKey), 1500);
    return () => window.clearTimeout(timer);
  }, [resetKey]);
  const pending = loading || readyKey !== resetKey;
  useLayoutEffect(() => {
    if (!pending) return;
    const token = Symbol('section-loading');
    activeLoaders.add(token);
    document.documentElement.setAttribute('data-mindmetrics-loading', 'true');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    return () => {
      activeLoaders.delete(token);
      if (!activeLoaders.size) document.documentElement.removeAttribute('data-mindmetrics-loading');
    };
  }, [pending, resetKey]);
  return <div className={styles.boundary} data-loading={pending}>
    {pending && <SectionLoader label={label} />}
    <div className={styles.content} inert={pending} aria-hidden={pending || undefined}>{children}</div>
  </div>;
}
