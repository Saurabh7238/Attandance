'use client';

import { useEffect, useState } from 'react';
import { PageNavigation } from '../page-navigation';

type AuditRow = {
  _id: string;
  actor: string;
  action: string;
  entity: string;
  entityId?: string;
  changes?: Record<string, any>;
  createdAt: string;
};

const fieldLabels: Record<string, string> = {
  status: 'Attendance status',
  otHours: 'Overtime hours',
  arrivalTime: 'Arrival time',
  departureTime: 'Departure time',
  remarks: 'Remarks',
  siteName: 'Site',
  date: 'Date',
  amountPaise: 'Amount (paise)',
  method: 'Transfer method',
  employeeId: 'Employee ID',
  employeeName: 'Employee',
};

function label(value: string) {
  return fieldLabels[value] || value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]/g, ' ');
}

function display(value: unknown) {
  if (value === undefined || value === null || value === '') return '—';
  if (value instanceof Date) return value.toLocaleString();
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function ValueChange({ value }: { value: { from: unknown; to: unknown } }) {
  return <span className="flex flex-wrap gap-x-1"><span>{display(value.from)}</span><span aria-hidden="true">→</span><strong>{display(value.to)}</strong></span>;
}

function AttendanceChanges({ rows }: { rows: Record<string, any>[] }) {
  return (
    <div className="grid gap-3">
      {rows.map((row, index) => (
        <article className="rounded-lg border border-slate-200 bg-slate-50 p-3" key={`${row.employeeId}-${row.date}-${index}`}>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <strong>{row.employeeName || 'Employee'} ({row.employeeId || '—'})</strong>
            <span className="eyebrow">{row.date ? new Date(row.date).toLocaleDateString() : ''}</span>
          </div>
          {Object.entries(row.changes || {}).length
            ? <div className="grid gap-1">
              {Object.entries(row.changes || {}).map(([field, change]: [string, any]) => (
                <div className="flex flex-wrap gap-x-1 text-sm" key={field}>
                  <strong>{label(field)}:</strong>
                  <ValueChange value={change} />
                </div>
              ))}
            </div>
            : <span className="eyebrow">No field changes recorded.</span>}
          {row.reason && <p className="eyebrow" style={{ marginBottom: 0 }}>Reason: {row.reason}</p>}
        </article>
      ))}
    </div>
  );
}

function ChangeDetails({ row }: { row: AuditRow }) {
  const changes = row.changes || {};
  if (Array.isArray(changes.rows)) return <AttendanceChanges rows={changes.rows} />;

  if (changes.employeeId && changes.request) {
    return (
      <div className="grid gap-1 text-sm">
        <strong>{changes.employeeName || 'Employee'} ({changes.employeeId})</strong>
        <span>Date: {display(changes.date)}</span>
        <div className="flex flex-wrap gap-x-1"><strong>Requested:</strong><ValueChange value={changes.request} /></div>
        <div><strong>Decision:</strong> {display(changes.decision)}</div>
        {changes.attendance && <div className="grid gap-1">
          <strong>Attendance applied:</strong>
          {Object.entries(changes.attendance).map(([field, change]: [string, any]) => (
            <div className="flex flex-wrap gap-x-1" key={field}><span>{label(field)}:</span><ValueChange value={change} /></div>
          ))}
        </div>}
        {changes.reviewNote && <div>Review note: {display(changes.reviewNote)}</div>}
      </div>
    );
  }

  if (changes.previous && changes.updated && typeof changes.previous === 'object' && typeof changes.updated === 'object') {
    const fields = [...new Set([...Object.keys(changes.previous), ...Object.keys(changes.updated)])];
    return (
      <div className="grid gap-1">
        {fields.map(field => {
          const before = changes.previous[field];
          const after = changes.updated[field];
          if (JSON.stringify(before) === JSON.stringify(after)) return null;
          return <div className="flex flex-wrap gap-x-1 text-sm" key={field}>
            <strong>{label(field)}:</strong><span>{display(before)}</span><span aria-hidden="true">→</span><strong>{display(after)}</strong>
          </div>;
        })}
      </div>
    );
  }

  const entries = Object.entries(changes).filter(([key]) => key !== 'siteName');
  return entries.length
    ? <dl className="grid gap-1">{entries.map(([key, value]) => (
      <div className="flex flex-wrap gap-x-2 text-sm" key={key}>
        <dt className="font-semibold">{label(key)}</dt><dd className="m-0">{display(value)}</dd>
      </div>
    ))}</dl>
    : <span className="eyebrow">No additional details</span>;
}

export default function Audit() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/audit')
      .then(async response => {
        if (!response.ok) throw new Error('Administrator sign-in required');
        return response.json();
      })
      .then(setRows)
      .catch(caught => setError(caught instanceof Error ? caught.message : 'Audit history could not be loaded.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="content">
      <PageNavigation role="admin" active="/audit" />
      <h1 className="title" style={{ margin: '14px 0 22px' }}>Audit history</h1>
      <section className="card">
        {error && <p role="alert">{error}</p>}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>WHEN</th><th>ACTOR</th><th>ACTION</th><th>RECORD</th><th>WHAT CHANGED</th></tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row._id}>
                  <td>{new Date(row.createdAt).toLocaleString()}</td>
                  <td>{row.actor || '—'}</td>
                  <td>{row.action.replace(/[.-]/g, ' ')}</td>
                  <td>{row.entity}{row.entityId ? <><br /><span className="eyebrow">{row.entityId}</span></> : null}</td>
                  <td><ChangeDetails row={row} /></td>
                </tr>
              ))}
              {!loading && !error && !rows.length && <tr><td colSpan={5}>No audit events found.</td></tr>}
              {loading && <tr><td colSpan={5}>Loading audit history…</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
