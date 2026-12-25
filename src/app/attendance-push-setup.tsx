'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, LoaderCircle } from 'lucide-react';
import { notify } from '@/lib/toast';

type PushConfig = { enabled: boolean; publicKey: string };
type PushState = 'checking' | 'unsupported' | 'not-configured' | 'available' | 'enabled' | 'denied';

function applicationServerKey(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

export function AttendancePushSetup({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<PushState>('checking');
  const [publicKey, setPublicKey] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    async function checkSubscription() {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setState('unsupported');
        return;
      }
      try {
        const response = await fetch('/api/push-subscriptions', { cache: 'no-store' });
        const config: PushConfig = await response.json();
        if (!response.ok) throw new Error('Push notification settings could not be loaded.');
        if (!active) return;
        if (!config.enabled || !config.publicKey) {
          setState('not-configured');
          return;
        }
        setPublicKey(config.publicKey);
        if (Notification.permission === 'denied') {
          setState('denied');
          return;
        }
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const saveResponse = await fetch('/api/push-subscriptions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(subscription),
          });
          if (!saveResponse.ok) throw new Error('Your phone notification subscription could not be saved.');
          if (active) setState('enabled');
        } else if (active) {
          setState('available');
        }
      } catch {
        if (active) {
          setState('available');
          notify('Phone notification settings could not be checked. Try enabling them again.', 'error');
        }
      }
    }
    void checkSubscription();
    return () => { active = false; };
  }, []);

  async function enableNotifications() {
    if (busy) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'available');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(publicKey),
      });
      const response = await fetch('/api/push-subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Phone notifications could not be enabled.');
      setState('enabled');
      notify('Attendance notifications enabled for this device.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Phone notifications could not be enabled.', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <div className="attendance-push-control">
        {state === 'enabled' && (
          <span className="attendance-push-state attendance-push-enabled" role="status" title="Attendance notifications are enabled on this device">
            <BellRing size={16} aria-hidden="true" />
            <span className="attendance-push-label">Notifications on</span>
          </span>
        )}
        {state === 'denied' && (
          <span className="attendance-push-state attendance-push-muted" title="Allow notifications for Register in browser settings">
            <BellOff size={16} aria-hidden="true" />
            <span className="attendance-push-label">Notifications blocked</span>
          </span>
        )}
        {state === 'not-configured' && (
          <span className="attendance-push-state attendance-push-muted" title="The administrator must configure push notification keys before employees can enable notifications">
            <BellOff size={16} aria-hidden="true" />
            <span className="attendance-push-label">Setup needed</span>
          </span>
        )}
        {state === 'unsupported' && (
          <span className="attendance-push-state attendance-push-muted" title="This browser does not support push notifications">
            <BellOff size={16} aria-hidden="true" />
            <span className="attendance-push-label">Unavailable</span>
          </span>
        )}
        {state === 'checking' && (
          <span className="attendance-push-state attendance-push-muted" role="status">
            <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
            <span className="attendance-push-label">Checking</span>
          </span>
        )}
        {state === 'available' && (
          <button
            type="button"
            className="attendance-push-button"
            aria-label="Enable attendance notifications on this device"
            disabled={busy}
            onClick={() => void enableNotifications()}
          >
            {busy ? <LoaderCircle className="animate-spin" size={16} aria-hidden="true" /> : <Bell size={16} aria-hidden="true" />}
            <span className="attendance-push-label">{busy ? 'Enabling…' : 'Enable alerts'}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <section className="card" style={{ marginTop: 18 }}>
      <h2 className="section-title">Phone attendance notifications</h2>
      {state === 'checking' && <p className="eyebrow">Checking notification support…</p>}
      {state === 'unsupported' && <p className="eyebrow">This browser does not support push notifications. On iPhone or iPad, install Register to the Home Screen and open it there.</p>}
      {state === 'not-configured' && <p className="eyebrow">Phone notifications are not configured by the administrator yet.</p>}
      {state === 'denied' && <p className="eyebrow">Notifications are blocked in browser settings. Allow notifications for Register there, then reload this page.</p>}
      {state === 'available' && (
        <div className="grid gap-3">
          <p className="eyebrow">Allow notifications to receive a phone alert when your attendance is marked or changed. Tap below, then choose Allow in the browser prompt.</p>
          <button type="button" className="button" disabled={busy} onClick={() => void enableNotifications()}>
            {busy ? 'Requesting permission…' : 'Allow attendance notifications'}
          </button>
        </div>
      )}
      {state === 'enabled' && <p className="notice">Attendance notifications are enabled on this device.</p>}
    </section>
  );
}
