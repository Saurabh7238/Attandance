'use client';

import { useEffect, useState } from 'react';
import type { ToastKind } from '@/lib/toast';

type Toast = { message: string; kind: ToastKind; id: number };

export function ToastViewport() {
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    function showToast(event: Event) {
      const { message, kind } = (event as CustomEvent<{ message: string; kind: ToastKind }>).detail;
      if (timer) window.clearTimeout(timer);
      const id = Date.now();
      setToast({ message, kind, id });
      timer = window.setTimeout(() => setToast(current => current?.id === id ? null : current), 3000);
    }

    window.addEventListener('register:toast', showToast);
    return () => {
      window.removeEventListener('register:toast', showToast);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}>
      <span className="toast-icon" aria-hidden="true">{toast.kind === 'error' ? '!' : toast.kind === 'success' ? '✓' : 'i'}</span>
      <span>{toast.message}</span>
      <span key={toast.id} className="toast-progress" aria-hidden="true" />
    </div>
  );
}
