'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, LogOut, Settings, UserRound } from 'lucide-react';
import { useNotifications } from './NotificationProvider';
import { InstrumentVersionSettings } from './InstrumentVersionSettings';
import { ModalDialog } from './ModalDialog';
import styles from './AdminUserMenu.module.css';

export function AdminUserMenu({ user, collapsed, onCollapsedChange, onLogout }: {
  user: { nombre_usuario: string; rol: string }; collapsed: boolean;
  onCollapsedChange: (value: boolean) => void; onLogout: () => Promise<void>;
}) {
  const notify = useNotifications();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null), popover = useRef<HTMLDivElement>(null), group = useRef<HTMLDivElement>(null);
  const enter = useRef(false);
  const [opened, setOpened] = useState(false), [settings, setSettings] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const initials = user.nombre_usuario.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(v => v[0]).join('').toUpperCase();
  useEffect(() => {
    const button = trigger.current!, menu = popover.current!, items = group.current!;
    const nativePopover = 'showPopover' in HTMLElement.prototype;
    const nativeInvoker = 'commandForElement' in HTMLButtonElement.prototype;
    const nativeGroup = 'focusGroup' in HTMLElement.prototype;
    let isOpen = false;
    const buttons = () => [...items.querySelectorAll<HTMLButtonElement>('button')].filter(b => !b.disabled);
    const focusItem = (index: number) => {
      const list = buttons(); if (!list.length) return;
      const selected = list[(index + list.length) % list.length];
      if (!nativeGroup) list.forEach(b => b.tabIndex = b === selected ? 0 : -1);
      selected.focus({ preventScroll: true });
    };
    const position = () => {
      if (nativePopover && CSS.supports('position-area: block-end') && typeof ToggleEvent !== 'undefined' && 'source' in ToggleEvent.prototype) return;
      menu.style.setProperty('position-area', 'none');
      const r = button.getBoundingClientRect(), m = menu.getBoundingClientRect();
      menu.style.left = Math.max(12, Math.min(r.right - m.width, innerWidth - m.width - 12)) + 'px';
      menu.style.top = Math.max(12, r.bottom + m.height + 8 > innerHeight ? r.top - m.height - 8 : r.bottom + 8) + 'px';
    };
    const update = (value: boolean) => {
      isOpen = value; setOpened(value);
      if (value) { position(); if (enter.current) focusItem(0); else button.focus({ preventScroll: true }); }
      enter.current = false;
    };
    const close = () => { if (nativePopover) { if (menu.matches(':popover-open')) menu.hidePopover(); } else { menu.hidden = true; update(false); } };
    if (!nativePopover) { menu.hidden = true; menu.dataset.manual = 'true'; }
    if (!nativeGroup) { items.setAttribute('role', 'menu'); items.querySelectorAll('button').forEach((b, i) => { b.setAttribute('role', 'menuitem'); b.tabIndex = i === 0 ? 0 : -1; }); }
    const toggle = (e: Event) => update((e as ToggleEvent).newState === 'open');
    const click = () => {
      if (!nativeInvoker) {
        if (nativePopover) (menu as any).togglePopover({ source: button });
        else { menu.hidden = !menu.hidden; update(!menu.hidden); }
      }
    };
    const triggerKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') enter.current = true;
      if (e.key === 'ArrowDown') { e.preventDefault(); enter.current = true; if (isOpen) focusItem(0); else button.click(); }
    };
    const key = (e: KeyboardEvent) => {
      const current = buttons().indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); button.focus(); close(); }
      if (e.key === 'Tab') requestAnimationFrame(close);
      if ((!nativeGroup && ['ArrowDown', 'ArrowUp'].includes(e.key)) || ['Home', 'End'].includes(e.key)) {
        e.preventDefault(); focusItem(e.key === 'Home' ? 0 : e.key === 'End' ? buttons().length - 1 : current + (e.key === 'ArrowUp' ? -1 : 1));
      }
    };
    const outside = (e: Event) => { if (isOpen && !menu.contains(e.target as Node) && !button.contains(e.target as Node)) close(); };
    const escapeTrigger = (e: KeyboardEvent) => { if (isOpen && e.key === 'Escape' && e.target === button) { e.preventDefault(); close(); } };
    const pointer = (e: PointerEvent) => { const item = (e.target as Element).closest('button'); if (item && !item.disabled) item.focus({ preventScroll: true }); };
    const command = (e: MouseEvent) => { if ((e.target as Element).closest('button')) { button.focus({ preventScroll: true }); close(); } };
    menu.addEventListener('toggle', toggle); button.addEventListener('click', click); button.addEventListener('keydown', triggerKey);
    items.addEventListener('keydown', key); items.addEventListener('pointermove', pointer); items.addEventListener('click', command);
    document.addEventListener('keydown', escapeTrigger);
    document.addEventListener('pointerdown', outside); document.addEventListener('focusin', outside);
    window.addEventListener('resize', position); window.addEventListener('scroll', position, true);
    return () => { menu.removeEventListener('toggle', toggle); button.removeEventListener('click', click); button.removeEventListener('keydown', triggerKey); items.removeEventListener('keydown', key); items.removeEventListener('pointermove', pointer); items.removeEventListener('click', command); document.removeEventListener('keydown', escapeTrigger); document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); window.removeEventListener('resize', position); window.removeEventListener('scroll', position, true); };
  }, []);
  async function logout() { setBusy(true); setError(''); try { await onLogout(); } catch { setError('No se pudo cerrar la sesión. Inténtalo de nuevo.'); setBusy(false); } }
  return <>
    <button ref={trigger} id={id + '-trigger'} type="button" className={styles.trigger} aria-label={'Menú de usuario: ' + user.nombre_usuario} aria-haspopup="menu" aria-expanded={opened} {...({ commandfor: id + '-menu', command: 'toggle-popover' } as any)}>
      <span className={styles.avatar} aria-hidden="true">{initials || 'U'}</span><span className={styles.identity}><strong>{user.nombre_usuario}</strong><small>{user.rol}</small></span><ChevronDown size={15} aria-hidden="true" />
    </button>
    <div ref={popover} id={id + '-menu'} popover="auto" className={styles.popover}>
      <div className={styles.menuIdentity}><UserRound size={18} aria-hidden="true" /><div><strong>{user.nombre_usuario}</strong><small>{user.rol}</small></div></div>
      <div ref={group} {...({ focusgroup: 'menu nomemory' } as any)} aria-labelledby={id + '-trigger'}>
        <button type="button" onClick={() => setSettings(true)}><Settings size={17} aria-hidden="true" />Configuración</button><hr />
        <button type="button" disabled={busy} onClick={() => void logout()} className={styles.logout}><LogOut size={17} aria-hidden="true" />{busy ? 'Cerrando sesión…' : 'Cerrar sesión'}</button>
      </div>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <ModalDialog open={settings} onClose={() => setSettings(false)} title="Configuración" subtitle="Tu cuenta y preferencias del panel.">
      <div className={styles.settings}><h2>Cuenta actual</h2><dl><div><dt>Usuario</dt><dd>{user.nombre_usuario}</dd></div><div><dt>Rol</dt><dd>{user.rol}</dd></div></dl><InstrumentVersionSettings /><h2>Preferencias de visualización</h2><label><input type="checkbox" checked={collapsed} onChange={e => onCollapsedChange(e.target.checked)} /><span><strong>Barra lateral compacta</strong><small>Muestra únicamente los íconos de navegación en escritorio.</small></span></label><button type="button" onClick={() => { setSettings(false); notify({type:"success",text:"Preferencias del panel aplicadas."}); }}>Listo</button></div>
    </ModalDialog>
  </>;
}
