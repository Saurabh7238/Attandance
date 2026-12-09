'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Download, Eye, EyeOff, FileKey2, History, ShieldCheck, Upload } from 'lucide-react';
import { PageNavigation } from '../page-navigation';
import { notify } from '@/lib/toast';

type BackupEntry = {
  _id: string;
  filename: string;
  createdAt: string;
  sizeBytes: number;
  createdBy: string;
};

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
}

export default function Backups() {
  const [exportPassphrase, setExportPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [showExportPassphrase, setShowExportPassphrase] = useState(false);
  const [showRestorePassphrase, setShowRestorePassphrase] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [items, setItems] = useState<BackupEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);

  async function loadBackups() {
    setLoading(true);
    try {
      const response = await fetch('/api/backups');
      if (!response.ok) {
        notify(response.status === 401 ? 'Sign in as an administrator to view backups.' : 'Backup history could not be loaded.', 'error');
        return;
      }
      setItems(await response.json() as BackupEntry[]);
    } catch {
      notify('We could not connect. Backup history was not loaded.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadBackups();
  }, []);

  async function createBackup() {
    setExporting(true);
    notify('Creating your encrypted backup. Keep this page open for a moment.', 'info');
    try {
      const response = await fetch('/api/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'export', passphrase: exportPassphrase }),
      });
      if (!response.ok) {
        notify(response.status === 401 ? 'Sign in as an administrator to create a backup.' : 'We could not create the backup. Check your passphrase and try again.', 'error');
        return;
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const download = document.createElement('a');
      download.href = url;
      download.download = `register-backup-${new Date().toISOString().slice(0, 10)}.encrypted.json`;
      document.body.appendChild(download);
      download.click();
      download.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Encrypted backup downloaded. Save it somewhere safe.');
      setExportPassphrase('');
      await loadBackups();
    } catch {
      notify('We could not connect. No backup file was downloaded.', 'error');
    } finally {
      setExporting(false);
    }
  }

  async function restoreBackup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      notify('Choose your backup file before restoring.', 'error');
      return;
    }
    setRestoring(true);

    try {
      let backup: unknown;
      try {
        backup = JSON.parse(await file.text());
      } catch {
        notify('This file is not a readable backup. Choose a Register encrypted backup file.', 'error');
        return;
      }

      const response = await fetch('/api/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'restore',
          backup,
          passphrase: restorePassphrase,
          confirmation: confirmText,
        }),
      });
      const result = await response.json() as { restored?: boolean; warning?: string };
      if (!response.ok) {
        if (result.restored) {
          notify('Your data was restored, but we could not record the restore in history. Contact your administrator.', 'error');
          await loadBackups();
          return;
        }
        notify(response.status === 401 ? 'Sign in as an administrator to restore a backup.' : 'We could not restore this backup. Check the file and passphrase; no data was changed.', 'error');
        return;
      }

      notify(result.warning
        ? 'Your backup was restored, but the restore could not be added to history.'
        : 'Your backup was restored successfully.');
      setRestorePassphrase('');
      setConfirmText('');
      setFile(null);
      await loadBackups();
    } catch {
      notify('We could not connect. The backup was not restored.', 'error');
    } finally {
      setRestoring(false);
    }
  }

  return (
    <main className="content backup-page">
      <PageNavigation role="admin" active="/backups" />
      <div className="backup-heading">
        <div className="backup-heading-icon"><FileKey2 size={26} aria-hidden="true" /></div>
        <div>
          <span className="eyebrow">KEEP YOUR WORKFORCE DATA SAFE</span>
          <h1 className="title">Backups</h1>
          <p className="backup-lead">Download an encrypted copy of your records, or restore them from a backup you saved earlier.</p>
        </div>
      </div>

      <div className="backup-notice" role="note">
        <ShieldCheck size={22} aria-hidden="true" />
        <p><strong>Your backup is protected.</strong> It includes employee, attendance, payroll, and settings data. Keep the passphrase separate from the downloaded file. Backups are created when you download them; remember to make a new copy regularly.</p>
      </div>

      <div className="backup-grid">
        <section className="card backup-card">
          <div className="backup-card-heading">
            <span className="backup-step">1</span>
            <div><h2 className="section-title">Create a backup</h2><p className="backup-description">Make a protected copy of your current records.</p></div>
          </div>
          <label className="metric-label backup-label" htmlFor="export-passphrase">Create a passphrase</label>
          <div className="backup-password">
            <input
              id="export-passphrase"
              className="input"
              type={showExportPassphrase ? 'text' : 'password'}
              minLength={16}
              maxLength={200}
              autoComplete="new-password"
              value={exportPassphrase}
              onChange={event => setExportPassphrase(event.target.value)}
              placeholder="At least 16 characters"
            />
            <button type="button" className="backup-eye-button" aria-label={showExportPassphrase ? 'Hide passphrase' : 'Show passphrase'} onClick={() => setShowExportPassphrase(value => !value)}>
              {showExportPassphrase ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
            </button>
          </div>
          <p className="backup-hint">You will need this exact passphrase to restore the file. Store it somewhere safe.</p>
          <button type="button" className="button backup-action" disabled={exportPassphrase.length < 16 || exporting} onClick={createBackup}>
            <Download size={19} aria-hidden="true" />
            {exporting ? 'Creating backup…' : 'Create and download backup'}
          </button>
        </section>

        <form className="card backup-card" onSubmit={restoreBackup}>
          <div className="backup-card-heading">
            <span className="backup-step backup-step-green">2</span>
            <div><h2 className="section-title">Restore a backup</h2><p className="backup-description">This replaces the current workforce records.</p></div>
          </div>
          <label className="metric-label backup-label" htmlFor="restore-file">Choose a backup file</label>
          <input
            id="restore-file"
            className="backup-file-input"
            type="file"
            accept="application/json,.json"
            onChange={event => setFile(event.target.files?.[0] || null)}
            required
          />
          {file && <p className="backup-hint backup-file-name">Selected: {file.name}</p>}
          <label className="metric-label backup-label" htmlFor="restore-passphrase">Enter its passphrase</label>
          <div className="backup-password">
            <input
              id="restore-passphrase"
              className="input"
              type={showRestorePassphrase ? 'text' : 'password'}
              minLength={16}
              maxLength={200}
              autoComplete="current-password"
              value={restorePassphrase}
              onChange={event => setRestorePassphrase(event.target.value)}
              placeholder="At least 16 characters"
              required
            />
            <button type="button" className="backup-eye-button" aria-label={showRestorePassphrase ? 'Hide passphrase' : 'Show passphrase'} onClick={() => setShowRestorePassphrase(value => !value)}>
              {showRestorePassphrase ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
            </button>
          </div>
          <label className="metric-label backup-label" htmlFor="restore-confirm">Type <strong>RESTORE WORKFORCE DATA</strong> to continue</label>
          <input id="restore-confirm" className="input" value={confirmText} onChange={event => setConfirmText(event.target.value)} required />
          <p className="backup-warning">Restoring replaces the current records. Only continue if you are sure this is the backup you want.</p>
          <button className="button backup-action backup-restore-action" disabled={restoring || !file || restorePassphrase.length < 16 || confirmText !== 'RESTORE WORKFORCE DATA'}>
            <Upload size={19} aria-hidden="true" />
            {restoring ? 'Restoring…' : 'Restore this backup'}
          </button>
        </form>
      </div>

      <section className="card backup-history">
        <div className="backup-history-heading">
          <div className="backup-history-title"><History size={21} aria-hidden="true" /><h2 className="section-title">Backup history</h2></div>
          <span className="backup-history-caption">Recent downloads on this account</span>
        </div>
        {loading ? <p className="backup-empty">Loading backup history…</p> : items.length ? (
          <div className="backup-history-list">
            {items.map(item => (
              <article className="backup-history-item" key={item._id}>
                <span className="backup-history-file"><FileKey2 size={19} aria-hidden="true" /></span>
                <div className="backup-history-info">
                  <strong>{item.filename}</strong>
                  <span>{formatDate(item.createdAt)} · {formatSize(item.sizeBytes)}</span>
                </div>
                <span className="backup-history-owner">{item.createdBy}</span>
              </article>
            ))}
          </div>
        ) : <p className="backup-empty">No backups have been downloaded yet. Create one above to get started.</p>}
      </section>
    </main>
  );
}
