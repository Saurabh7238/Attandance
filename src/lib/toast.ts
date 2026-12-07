export type ToastKind = 'success' | 'error' | 'info';

export function notify(message: string, kind: ToastKind = 'success') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('rosterly:toast', { detail: { message, kind } }));
}
