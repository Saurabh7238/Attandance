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
  otHours: 'Overtime',
  arrivalTime: 'Arrival time',
  departureTime: 'Departure time',
  remarks: 'Remarks',
  siteName: 'Site',
  date: 'Date',
  amountPaise: 'Amount (paise)',
  method: 'Transfer method',
};

function fieldLabel(value: string) {
  return fieldLabels[value] || value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]/g, ' ');
}

function valueText(value: unknown) {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toLocaleString();
  return JSON.stringify(value);
}

function timestamp(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
}

function actionLabel(action: string) {
  const labels: Record<string, string> = {
    'attendance.bulk-save': 'Admin updated attendance',
    'attendance.employee-confirm': 'Employee confirmed attendance',
    'attendance-correction.request': 'Employee requested an attendance change',
    'attendance-correction.approved': 'Admin approved an attendance change',
    'attendance-correction.rejected': 'Admin rejected an attendance change',
  };
  return labels[action] || action.replace(/[.-]/g, ' ').replace(/\b\w/g, character => character.toUpperCase());
}

function AttendanceChangeRow({ row }: { row: Record<string, any> }) {
  const changes = row.changes || {};
  const differences = Object.entries(changes);
  const oldStatus = row.previousStatus;
  const statusChanged = Boolean(row.status && (oldStatus ? row.status !== oldStatus : row.status !== 'Not Marked'));

  return (
    <article className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <strong>{row.employeeName || 'Employee'} ({row.employeeId || 'ID unavailable'})</strong>
        <span className="text-sm text-slate-600">{row.date ? dateLabel(row.date) : ''}</span>
      </div>
      {differences.length > 0 ? (
        <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
          {differences.map(([field, change]: [string, any]) => (
            <li key={field}>
              <strong>{fieldLabel(field)}:</strong> {valueText(change.from)} <span aria-label="changed to">→</span> <strong>{valueText(change.to)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
          {statusChanged && oldStatus && <li><strong>Status changed:</strong> {oldStatus} <span aria-label="changed to">→</span> <strong>{row.status}</strong></li>}
          {statusChanged && !oldStatus && <li><strong>Attendance marked:</strong> {row.status}</li>}
          {row.otHours > 0 && <li><strong>Overtime recorded:</strong> {row.otHours} hours</li>}
          {row.arrivalTime && <li><strong>Arrival:</strong> {row.arrivalTime}</li>}
          {row.departureTime && <li><strong>Departure:</strong> {row.departureTime}</li>}
          {row.reason && <li><strong>Reason:</strong> {row.reason}</li>}
          {!statusChanged && !row.status && !row.otHours && !row.arrivalTime && !row.departureTime && !row.reason && (
            <li className="text-slate-500">This older log did not save field-level changes.</li>
          )}
        </ul>
      )}
      {row.reason && differences.length > 0 && <p className="mt-2 text-sm text-slate-600">Reason: {row.reason}</p>}
    </article>
  );
}

function AttendanceBulkDetails({ rows }: { rows: Record<string, any>[] }) {
  const meaningfulRows = rows.filter(row =>
    Object.keys(row.changes || {}).length > 0
    || row.status && row.status !== 'Not Marked'
    || row.otHours > 0
    || row.arrivalTime
    || row.departureTime
    || row.reason,
  );

  if (!meaningfulRows.length) {
    return <p className="text-sm text-slate-600">No attendance changes were recorded in this save.</p>;
  }

  return (
    <div className="grid gap-3">
      <p className="m-0 text-sm font-semibold">{meaningfulRows.length} employee record{meaningfulRows.length === 1 ? '' : 's'} changed</p>
      {meaningfulRows.map((row, index) => (
        <AttendanceChangeRow key={`${row.employeeId}-${row.date}-${index}`} row={row} />
      ))}
    </div>
  );
}

function AuditDetails({ row }: { row: AuditRow }) {
  const changes = row.changes || {};
  if (Array.isArray(changes.rows)) return <AttendanceBulkDetails rows={changes.rows} />;

  if (changes.employeeId && changes.request) {
    return (
      <div className="grid gap-2 text-sm">
        <strong>{changes.employeeName || 'Employee'} ({changes.employeeId})</strong>
        <span><strong>Date:</strong> {changes.date ? dateLabel(changes.date) : '—'}</span>
        <span><strong>Requested:</strong> {valueText(changes.request.from)} <span aria-label="changed to">→</span> <strong>{valueText(changes.request.to)}</strong></span>
        <span><strong>Decision:</strong> {changes.decision || 'Request submitted'}</span>
        {changes.reviewNote && <span><strong>Admin note:</strong> {changes.reviewNote}</span>}
      </div>
    );
  }

  if (changes.employeeId && row.action === 'attendance.employee-confirm') {
    return (
      <div className="grid gap-1 text-sm">
        <strong>{changes.employeeName || 'Employee'} ({changes.employeeId})</strong>
        <span><strong>Date:</strong> {valueText(changes.date)}</span>
        <span><strong>Confirmed status:</strong> {valueText(changes.status)}</span>
      </div>
    );
  }

  if (changes.previous && changes.updated && typeof changes.previous === 'object' && typeof changes.updated === 'object') {
    const fields = [...new Set([...Object.keys(changes.previous), ...Object.keys(changes.updated)])];
    const changedFields = fields.filter(field => JSON.stringify(changes.previous[field]) !== JSON.stringify(changes.updated[field]));
    return changedFields.length ? (
      <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
        {changedFields.map(field => (
          <li key={field}><strong>{fieldLabel(field)}:</strong> {valueText(changes.previous[field])} <span aria-label="changed to">→</span> <strong>{valueText(changes.updated[field])}</strong></li>
        ))}
      </ul>
    ) : <span className="text-sm text-slate-600">No field values changed.</span>;
  }

  const entries = Object.entries(changes).filter(([key]) => key !== 'siteName');
  return entries.length ? (
    <dl className="m-0 grid gap-1 text-sm">
      {entries.map(([key, value]) => (
        <div className="flex flex-wrap gap-x-2" key={key}>
          <dt className="font-semibold">{fieldLabel(key)}:</dt>
          <dd className="m-0">{valueText(value)}</dd>
        </div>
      ))}
    </dl>
  ) : <span className="text-sm text-slate-600">No extra details recorded.</span>;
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

  const attendanceByDate = new Map<string, { event: AuditRow; records: Record<string, any>[] }[]>();
  for (const event of rows.filter(row => row.action === 'attendance.bulk-save')) {
    for (const record of event.changes?.rows || []) {
      const date = String(record.date || event.createdAt).slice(0, 10);
      const dateEvents = attendanceByDate.get(date) || [];
      let saveEvent = dateEvents.find(item => item.event._id === event._id);
      if (!saveEvent) {
        saveEvent = { event, records: [] };
        dateEvents.push(saveEvent);
      }
      saveEvent.records.push(record);
      attendanceByDate.set(date, dateEvents);
    }
  }
  const attendanceDates = [...attendanceByDate.keys()].sort((left, right) => right.localeCompare(left));
  const otherEvents = rows.filter(row => row.action !== 'attendance.bulk-save');

  return (
    <main className="content">
      <PageNavigation role="admin" active="/audit" />
      <h1 className="title" style={{ margin: '14px 0 8px' }}>Audit history</h1>
      <p className="eyebrow">Who did what, when, and which employee record changed.</p>
      {error && <section className="card" role="alert">{error}</section>}
      {loading && <section className="card" role="status">Loading audit history…</section>}
      {!loading && !error && !rows.length && <section className="card">No audit events found.</section>}
      <section className="grid gap-3" style={{ marginTop: 18 }}>
        {attendanceDates.map(date => {
          const events = attendanceByDate.get(date) || [];
          const changedEmployees = events.reduce((total, event) => total + event.records.filter(record =>
            Object.keys(record.changes || {}).length > 0
            || record.status && record.status !== 'Not Marked'
            || record.otHours > 0
            || record.arrivalTime
            || record.departureTime
            || record.reason,
          ).length, 0);
          return (
            <details className="card" key={date}>
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 font-semibold">
                <span>Attendance saved for {dateLabel(`${date}T00:00:00.000Z`)}</span>
                <span className="badge">{changedEmployees} employee update{changedEmployees === 1 ? '' : 's'}</span>
              </summary>
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4">
                {events.map(({ event, records }) => (
                  <section className="grid gap-2" key={event._id}>
                    <p className="m-0 text-sm text-slate-600">
                      Saved by <strong>{event.actor || 'Unknown admin'}</strong> · {timestamp(event.createdAt)}
                    </p>
                    <AttendanceBulkDetails rows={records} />
                  </section>
                ))}
              </div>
            </details>
          );
        })}
        {otherEvents.map(row => (
          <article className="card grid gap-3" key={row._id}>
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid gap-1">
                <h2 className="m-0 text-base font-bold">{actionLabel(row.action)}</h2>
                <span className="text-sm text-slate-600">{timestamp(row.createdAt)}</span>
              </div>
              <span className="badge">{row.entity}</span>
            </header>
            <div className="grid gap-1 border-t border-slate-100 pt-3 text-sm sm:grid-cols-2">
              <span><strong>Admin / actor:</strong> {row.actor || '—'}</span>
              {row.entityId && <span><strong>Record reference:</strong> {row.entityId}</span>}
            </div>
            <div className="grid gap-2 border-t border-slate-100 pt-3">
              <h3 className="m-0 text-sm font-bold">Details</h3>
              <AuditDetails row={row} />
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
