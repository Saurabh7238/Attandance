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
  const [saveMessage, setSaveMessage] = useState('');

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
    setSaveMessage('');
    try {
      let response: Response;
      let data: { email?: string; error?: string };
      try {
        response = await fetch('/api/admin/account', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword,
            ...(newEmail.trim() ? { email: newEmail.trim() } : {}),
            ...(newPassword ? { newPassword } : {}),
          }),
        });
        data = await response.json();
      } catch {
        notify('Could not reach the server. Admin account was not updated.', 'error');
        return;
      }

      if (!response.ok) {
        notify(data.error || 'Admin account could not be updated.', 'error');
        return;
      }

      setEmail(data.email || email);
      setNewEmail('');
      setCurrentPassword('');
      setNewPassword('');
      setSaveMessage('Admin login updated. Signing you out securely…');
      await new Promise(resolve => setTimeout(resolve, 900));
      await clearDeviceApiCache();
      await signOut({ redirectTo: '/login' });
    } catch {
      setSaveMessage('Your admin login was updated. Please sign out and sign in again.');
      notify('Admin login was updated, but sign-out failed. Please sign out manually.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card account-security-card" onSubmit={updateAccount}>
      <div className="account-security-header">
        <span className="eyebrow">ACCOUNT SECURITY</span>
        <h2 className="section-title">Admin login details</h2>
        <p className="metric-note">Update your email or password. Your current password is required to confirm changes.</p>
      </div>
      {loading
        ? <p role="status" className="eyebrow">Loading admin account…</p>
        : error
          ? <p role="alert" className="account-form-error">{error}</p>
          : <>
            <div className="account-security-fields">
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
            </div>
            <div className="account-security-actions">
              <button className="button" disabled={busy || loading}>{busy ? 'Saving changes…' : 'Update admin login'}</button>
              {saveMessage && <p className="account-save-message" role="status" aria-live="polite">{saveMessage}</p>}
            </div>
          </>}
    </form>
  );
}
