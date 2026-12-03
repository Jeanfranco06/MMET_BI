'use client';

import { useEffect, useRef } from 'react';
import Swal from 'sweetalert2';

export type ToastMessage = { type: 'success' | 'error'; text: string };

/** Shared SweetAlert2 adapter. Native dialog keeps alerts above other native modals. */
export function ToastNotification({ message, onDismiss }: { message: ToastMessage | null; onDismiss: () => void }) {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(() => {
    if (!message) return;
    let active = true;
    const host = document.createElement('dialog');
    host.className = 'mindmetrics-alert-host';
    host.setAttribute('aria-label', message.type === 'success' ? 'Operación completada' : 'No se pudo completar');
    document.body.appendChild(host);
    host.showModal();
    const closeFromPlatform = (event: Event) => { event.preventDefault(); Swal.close(); };
    host.addEventListener('cancel', closeFromPlatform);
    const remove = () => { host.removeEventListener('cancel', closeFromPlatform); if (host.open) host.close(); host.remove(); };

    void Swal.fire({
      target: host,
      titleText: message.type === 'success' ? '¡Listo!' : 'No se pudo completar',
      text: message.text,
      icon: message.type,
      confirmButtonText: message.type === 'success' ? 'Continuar' : 'Entendido',
      confirmButtonColor: '#2563eb',
      showCloseButton: true,
      closeButtonAriaLabel: 'Cerrar alerta',
      buttonsStyling: false,
      allowOutsideClick: false,
      allowEscapeKey: true,
      keydownListenerCapture: true,
      stopKeydownPropagation: true,
      heightAuto: false,
      scrollbarPadding: false,
      returnFocus: false,
      backdrop: false,
      animation: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      // Finish closing synchronously before removing the native dialog host.
      hideClass: { popup: '', backdrop: '' },
      customClass: {
        container: 'mindmetrics-swal-container',
        popup: 'mindmetrics-swal',
        title: 'mindmetrics-swal-title',
        htmlContainer: 'mindmetrics-swal-text',
        confirmButton: 'mindmetrics-swal-confirm',
        closeButton: 'mindmetrics-swal-close',
      },
      didOpen: popup => {
        // The native host supplies the dialog semantics; avoid nested modal announcements.
        popup.setAttribute('role', 'presentation');
        popup.removeAttribute('aria-modal');
        host.setAttribute('aria-labelledby', 'swal2-title');
        host.setAttribute('aria-describedby', 'swal2-html-container');
      },
    }).then(() => {
      remove();
      if (active) dismiss.current();
    });

    return () => {
      active = false;
      if (Swal.getContainer()?.parentElement === host) Swal.close();
      remove();
    };
  }, [message]);

  return null;
}
