'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { signOut } from 'next-auth/react';
import { notify } from '@/lib/toast';
import { clearDeviceApiCache } from '@/lib/api-session-cache';
import { PasswordInput } from './password-input';

export function AdminAccountForm() {
  const [email, setEmail] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/admin/account', { cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Admin account could not be loaded.');
        return data as { email: string };
      })
      .then(data => { if (active) setEmail(data.email); })
      .catch(() => { if (active) setError('Admin account details could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function updateAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newEmail.trim() && !newPassword) {
      notify('Enter a new email address or password.', 'error');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch('/api/admin/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          ...(newEmail.trim() ? { email: newEmail.trim() } : {}),
          ...(newPassword ? { newPassword } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Admin account could not be updated.', 'error');
        return;
      }

      setEmail(data.email);
      setNewEmail('');
      setCurrentPassword('');
      setNewPassword('');
      notify('Admin login updated. Sign in with the updated credentials.');
    } catch {
      notify('Could not reach the server. Admin account was not updated.', 'error');
      return;
    } finally {
      setBusy(false);
    }
    try {
      await clearDeviceApiCache();
      await signOut({ redirectTo: '/login' });
    } catch {
      notify('Admin login was updated, but sign-out failed. Please sign out manually.', 'error');
    }
  }

  return (
    <form className="card" onSubmit={updateAccount} style={{ display: 'grid', gap: 12, maxWidth: 620, marginTop: 22 }}>
      <div>
        <span className="eyebrow">ACCOUNT SECURITY</span>
        <h2 className="section-title" style={{ margin: '5px 0' }}>Admin login details</h2>
        <p className="metric-note">Changing your email or password requires your current password. You will be signed out after saving.</p>
      </div>
      {loading
        ? <p role="status" className="eyebrow">Loading admin account…</p>
        : error
          ? <p role="alert" className="notice">{error}</p>
          : <>
            <label className="metric-label">Current email
              <input className="input" type="email" value={email} readOnly />
            </label>
            <label className="metric-label">New email (optional)
              <input className="input" type="email" value={newEmail} onChange={event => setNewEmail(event.target.value)} />
            </label>
            <label className="metric-label">Current password
              <PasswordInput autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required />
            </label>
            <label className="metric-label">New password (optional, 14+ characters)
              <PasswordInput autoComplete="new-password" minLength={14} value={newPassword} onChange={event => setNewPassword(event.target.value)} />
            </label>
            <button className="button" disabled={busy}>{busy ? 'Saving…' : 'Update admin login'}</button>
          </>}
    </form>
  );
}
