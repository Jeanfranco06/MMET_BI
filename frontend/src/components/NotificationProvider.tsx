'use client';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { ToastNotification, type ToastMessage } from './ToastNotification';
const NotificationContext = createContext<((message: ToastMessage | null) => void) | null>(null);
export function NotificationProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<ToastMessage | null>(null);
  const notify = useCallback((next: ToastMessage | null) => setMessage(next), []);
  return <NotificationContext.Provider value={notify}>{children}<ToastNotification message={message} onDismiss={() => setMessage(null)} /></NotificationContext.Provider>;
}
export function useNotifications() {
  const notify = useContext(NotificationContext);
  if (!notify) throw new Error('Las notificaciones requieren NotificationProvider.');
  return notify;
}
