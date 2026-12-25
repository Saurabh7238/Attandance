'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { notify } from '@/lib/toast';
import { isOvertimeAllowed } from '@/lib/attendance-calc';

type Employee = { employeeId: string; name: string };
type Row = { employeeId: string; status: string; otHours?: number | ''; otReason?: string; arrivalTime: string; departureTime: string; employeeConfirmedAt?: string | null; remarks: string; manualOT?: boolean };
const localDay = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const draftKey = (date: string, site: string) => `register-attendance-${date}-${encodeURIComponent(site)}`;

export default function AttendancePage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [date, setDate] = useState(localDay());
  const [message, setMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false);
  const [sites, setSites] = useState<string[]>([]);
  const [siteName, setSiteName] = useState('');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('18:00');
  const [refreshKey, setRefreshKey] = useState(0);

  async function load(day: string, site: string, signal: AbortSignal) {
    setIsLoading(true);
    setEmployees([]);
    setRows({});
    setDirty(false);
    setMessage(`Loading attendance for ${site}…`);
    try {
      const attendanceResponse = await fetch(`/api/attendance?date=${day}&siteName=${encodeURIComponent(site)}&includeEmployees=1`, { signal });
      if (signal.aborted) return;
      if (!attendanceResponse.ok) {
        setEmployees([]);
        setRows({});
        setMessage('Attendance could not be loaded.');
        notify('Attendance for this site could not be loaded.', 'error');
        return;
      }
      const data = await attendanceResponse.json();
      const list: Employee[] = data.employees;
      const existing: any[] = data.attendance;
      setEmployees(list);
      const byDateAndEmployee = new Map(existing.map(record => [`${record.employee?.employeeId}:${String(record.date).slice(0, 10)}`, record]));
      const serverRows = Object.fromEntries(list.map(employee => {
        const old: any = byDateAndEmployee.get(`${employee.employeeId}:${day}`);
        return [employee.employeeId, {
          employeeId: employee.employeeId,
          status: old?.status || 'Not Marked',
          otHours: old?.otHours || undefined,
          otReason: old?.changeReason || '',
          arrivalTime: old?.arrivalTime || '',
          departureTime: old?.departureTime || '',
          employeeConfirmedAt: old?.employeeConfirmedAt || null,
          remarks: old?.remarks || '',
          manualOT: false,
        }];
      }));
      const key = draftKey(day, site);
      const draft = localStorage.getItem(key);
      if (draft) {
        try {
          setRows({ ...serverRows, ...JSON.parse(draft) });
          setDirty(true);
          setMessage('Recovered an unsaved draft for this site. Save to confirm it.');
          return;
        } catch {
          localStorage.removeItem(key);
        }
      }
      setRows(serverRows);
      setDirty(false);
      setMessage('');
    } catch {
      if (!signal.aborted) {
        setEmployees([]);
        setRows({});
        notify('Could not reach the server. Attendance was not loaded.', 'error');
        setMessage('Attendance could not be loaded.');
      }
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }

  useEffect(() => {
    fetch('/api/sites')
      .then(async response => {
        if (!response.ok) throw new Error('Sites could not be loaded.');
        return response.json();
      })
      .then(data => {
        setSites(data.sites);
        const params = new URLSearchParams(window.location.search);
        const requestedSite = params.get('siteName');
        const requestedDate = params.get('date');
        if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
          const parsed = new Date(`${requestedDate}T00:00:00Z`);
          if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === requestedDate) setDate(requestedDate);
        }
        setSiteName(current => current || (requestedSite && data.sites.includes(requestedSite) ? requestedSite : data.sites[0]) || '');
      })
      .catch(() => notify('Could not load sites. Attendance site selection is unavailable.', 'error'));
    fetch('/api/settings')
      .then(response => response.ok ? response.json() : null)
      .then(settings => {
        if (settings?.shiftStartTime) setShiftStart(settings.shiftStartTime);
        if (settings?.shiftEndTime) setShiftEnd(settings.shiftEndTime);
      });
  }, []);

  useEffect(() => {
    if (!siteName) return;
    const controller = new AbortController();
    void load(date, siteName, controller.signal);
    return () => controller.abort();
  }, [date, siteName, refreshKey]);

  useEffect(() => {
    if (dirty && Object.keys(rows).length && siteName) localStorage.setItem(draftKey(date, siteName), JSON.stringify(rows));
  }, [dirty, rows, date, siteName]);

  function change(employeeId: string, key: keyof Row, value: any) {
    setDirty(true);
    setRows(current => {
      const row = { ...current[employeeId], [key]: value };
      if (key === 'status' && !isOvertimeAllowed(String(value))) {
        row.manualOT = false;
        row.otHours = undefined;
        row.otReason = '';
      }
      return { ...current, [employeeId]: row };
    });
  }

  const visible = useMemo(
    () => employees.filter(employee => `${employee.name} ${employee.employeeId}`.toLowerCase().includes(query.toLowerCase())),
    [employees, query],
  );

  async function markAll(status: string) {
    if (isSaving || isLoading || !employees.length) return;
    const nextRows = {
      ...rows,
      ...Object.fromEntries(visible.map(employee => [
        employee.employeeId,
        { ...rows[employee.employeeId], status, manualOT: false, otHours: undefined, otReason: '' },
      ])),
    };
    setDirty(true);
    setRows(nextRows);
    await saveRows(nextRows);
  }

  async function saveRows(rowsToSave: Record<string, Row>) {
    if (isSaving || isLoading) return;
    if (!siteName) {
      notify('Choose a site before marking attendance.', 'error');
      return;
    }
    setIsSaving(true);
    const payload = employees.map(employee => {
      const row = rowsToSave[employee.employeeId];
      return {
        employeeId: employee.employeeId,
        date,
        status: row?.status || 'Not Marked',
        arrivalTime: row?.arrivalTime || '',
        departureTime: row?.departureTime || '',
        remarks: row?.remarks || '',
        ...(row?.manualOT ? { otHours: Math.round(Number(row.otHours || 0) * 4) / 4, otReason: row.otReason } : {}),
      };
    });
    try {
      const response = await fetch(`/api/attendance?siteName=${encodeURIComponent(siteName)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const data = await response.json();
        notify(data.error || 'Attendance could not be marked. Please try again.', 'error');
        return;
      }
      const result = await response.json();
      const push = result.pushNotifications;
      if (push?.requested && !push.enabled) {
        notify('Attendance saved, but phone notifications are not configured.', 'error');
      } else if (push?.requested && !push.subscriptions) {
        notify('Attendance saved. No employees have enabled phone notifications yet.');
      } else if (push?.requested && push.failed) {
        notify(`Attendance saved; phone notifications sent to ${push.sent} device(s), with ${push.failed} delivery failure(s).`, 'error');
      } else if (push?.requested && push.sent) {
        notify(`Attendance marked successfully. Notification sent to ${push.sent} device(s).`);
      } else {
        notify('Attendance marked successfully.');
      }
      localStorage.removeItem(draftKey(date, siteName));
      setDirty(false);
      setMessage('Attendance saved.');
      setRows(current => Object.fromEntries(employees.map(employee => [
        employee.employeeId,
        { ...current[employee.employeeId], employeeConfirmedAt: null, manualOT: false },
      ])));
    } catch {
      notify('We could not connect. Attendance was not marked.', 'error');
    } finally {
      setIsSaving(false);
    }
  }

  async function save() {
    await saveRows(rows);
  }

  const counts = Object.values(rows).reduce((summary, row) => {
    summary[row.status] = (summary[row.status] || 0) + 1;
    return summary;
  }, { Present: 0, Absent: 0, 'Half Day': 0, 'Not Marked': 0 } as Record<string, number>);

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">R</span> Register</div>
        <nav className="nav">
          <Link href="/dashboard">Dashboard</Link><Link href="/employees">Employees</Link>
          <Link className="active" href="/attendance">Attendance</Link><Link href="/payroll">Payroll</Link>
          <Link href="/reports">Reports</Link><Link href="/corrections">Corrections</Link>
          <Link href="/audit">Audit history</Link><Link href="/settings">Settings</Link><Link href="/backups">Backups</Link>
        </nav>
      </aside>
      <section className="main">
        <header className="topbar"><span className="eyebrow">WORKFORCE / ATTENDANCE</span></header>
        <div className="content">
          <h1 className="title">Daily attendance</h1>
          <div className="attendance-actions action-list">
            <button className="button secondary desktop-refresh" disabled={isLoading || isSaving} onClick={() => setRefreshKey(current => current + 1)}>Refresh</button>
            <Link href="/corrections" className="button secondary">Corrections</Link>
            <Link href="/dashboard" className="button secondary">Dashboard</Link>
          </div>
          <p className="eyebrow">Enter approved overtime for Present, Half Day, Weekly Off or Holiday. Adding a reason is optional.</p>
          <div className="toolbar">
            <label className="metric-label">Date
              <input className="input" type="date" value={date} disabled={isLoading || isSaving} onChange={event => { setDirty(false); setDate(event.target.value); }} />
            </label>
            <label className="metric-label">Site
              <select className="input" value={siteName} onChange={event => { setDirty(false); setSiteName(event.target.value); }} disabled={!sites.length || isLoading || isSaving}>
                {sites.map(site => <option key={site} value={site}>{site}</option>)}
              </select>
            </label>
            <input className="input" placeholder="Search employee" value={query} onChange={event => setQuery(event.target.value)} />
            <button className="button secondary" disabled={isLoading || isSaving} onClick={() => markAll('Present')}>Mark visible present</button>
            <button className="button secondary" disabled={isLoading || isSaving} onClick={() => { if (confirm('Mark all visible employees absent?')) markAll('Absent'); }}>Mark visible absent</button>
            <button className="button secondary" disabled={isLoading || isSaving} onClick={() => markAll('Not Marked')}>Mark visible not marked</button>
            <button className="button" disabled={isLoading || isSaving || !employees.length} onClick={save}>
              {isSaving ? 'Saving…' : isLoading ? 'Loading…' : 'Mark Attendance'}
            </button>
          </div>
          <div className="toolbar" style={{ marginTop: -8 }}>
            {Object.entries(counts).map(([label, count]) => <span key={label} className="badge">{label}: {count}</span>)}
            <span className="eyebrow">{dirty ? 'Unsaved draft · ' : ''}{message}</span>
          </div>
          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>DATE</th><th>EMPLOYEE</th><th>STATUS</th><th>EMPLOYEE CONFIRMATION</th><th>ARRIVAL</th><th>DEPARTURE</th><th>OT HOURS</th><th>REMARKS</th></tr></thead>
                <tbody>
                  {visible.map(employee => {
                    const row = rows[employee.employeeId];
                    return (
                      <tr key={employee.employeeId}>
                        <td>{date}</td>
                        <td><b>{employee.name}</b><br /><span className="eyebrow">{employee.employeeId}</span></td>
                        <td><select className="input" disabled={isLoading || isSaving} value={row?.status || 'Not Marked'} onChange={event => change(employee.employeeId, 'status', event.target.value)}>{['Not Marked', 'Present', 'Absent', 'Half Day', 'Leave', 'Weekly Off', 'Holiday'].map(status => <option key={status}>{status}</option>)}</select></td>
                        <td>{row?.employeeConfirmedAt ? <span className="badge green">Confirmed</span> : <span className="badge amber">Waiting</span>}</td>
                        <td>
                          <input className="input" aria-label={`${employee.name} arrival time`} type="time" disabled={isLoading || isSaving} value={row?.arrivalTime || ''} onChange={event => change(employee.employeeId, 'arrivalTime', event.target.value)} />
                          {row?.arrivalTime && row.arrivalTime > shiftStart && <small className="block text-rose-700">Late (after {shiftStart})</small>}
                        </td>
                        <td>
                          <input className="input" aria-label={`${employee.name} departure time`} type="time" disabled={isLoading || isSaving} value={row?.departureTime || ''} onChange={event => change(employee.employeeId, 'departureTime', event.target.value)} />
                          {row?.departureTime && row.departureTime < shiftEnd && <small className="block text-amber-700">Early (before {shiftEnd})</small>}
                        </td>
                        <td>
                          <input className="input attendance-ot-hours" aria-label={`${employee.name} overtime hours`} type="number" min="0" max="24" step=".25" disabled={isLoading || isSaving || !isOvertimeAllowed(row?.status || 'Not Marked')} value={isOvertimeAllowed(row?.status || 'Not Marked') ? row?.otHours ?? '' : ''} onChange={event => { change(employee.employeeId, 'manualOT', true); change(employee.employeeId, 'otHours', event.target.value === '' ? '' : Number(event.target.value)); }} />
                          <input className="input" aria-label={`${employee.name} overtime reason (optional)`} placeholder="Optional OT reason" disabled={isLoading || isSaving || !isOvertimeAllowed(row?.status || 'Not Marked')} value={row?.otReason || ''} onChange={event => change(employee.employeeId, 'otReason', event.target.value)} style={{ marginTop: 4 }} />
                        </td>
                        <td><input className="input" disabled={isLoading || isSaving} value={row?.remarks || ''} onChange={event => change(employee.employeeId, 'remarks', event.target.value)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!visible.length && <p style={{ padding: 30, textAlign: 'center' }}>{isLoading ? 'Loading employees…' : siteName ? 'No active employees assigned to this site.' : 'Choose a site to view employees.'}</p>}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
