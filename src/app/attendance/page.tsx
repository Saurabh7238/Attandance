'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck2 } from 'lucide-react';
import { notify } from '@/lib/toast';
import { isOvertimeAllowed } from '@/lib/attendance-calc';

type Employee = { employeeId: string; name: string };
type Row = { employeeId: string; status: string; otHours?: number | ''; otReason?: string; arrivalTime: string; departureTime: string; employeeConfirmedAt?: string | null; remarks: string; manualOT?: boolean };
const localDay = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const draftKey = (date: string, site: string) => `rosterly-attendance-${date}-${encodeURIComponent(site)}`;

export default function AttendancePage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [date, setDate] = useState(localDay());
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [dirty, setDirty] = useState(false);
  const [sites, setSites] = useState<string[]>([]);
  const [siteName, setSiteName] = useState('');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('18:00');

  async function load(day: string, site: string) {
    const employeeResponse = await fetch(`/api/employees?active=1&siteName=${encodeURIComponent(site)}`);
    if (!employeeResponse.ok) {
      setMessage('Sign in as an administrator to load employees.');
      notify('Sign in as an administrator to load employees.', 'error');
      return;
    }
    const list: Employee[] = await employeeResponse.json();
    setEmployees(list);
    const attendanceResponse = await fetch(`/api/attendance?month=${day.slice(0, 7)}&siteName=${encodeURIComponent(site)}`);
    if (!attendanceResponse.ok) {
      notify('Attendance for this site could not be loaded.', 'error');
      return;
    }
    const existing: any[] = await attendanceResponse.json();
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
  }

  useEffect(() => {
    fetch('/api/sites')
      .then(async response => {
        if (!response.ok) throw new Error('Sites could not be loaded.');
        return response.json();
      })
      .then(data => {
        setSites(data.sites);
        const requestedSite = new URLSearchParams(window.location.search).get('siteName');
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
    if (siteName) void load(date, siteName);
  }, [date, siteName]);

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

  function markAll(status: string) {
    setDirty(true);
    setRows(current => ({
      ...current,
      ...Object.fromEntries(visible.map(employee => [
        employee.employeeId,
        { ...current[employee.employeeId], status, manualOT: false, otHours: undefined, otReason: '' },
      ])),
    }));
  }

  async function save() {
    if (!siteName) {
      notify('Choose a site before marking attendance.', 'error');
      return;
    }
    const missingOTReason = employees.find(employee => {
      const row = rows[employee.employeeId];
      return row?.manualOT && isOvertimeAllowed(row.status) && Number(row.otHours || 0) > 0 && !row.otReason?.trim();
    });
    if (missingOTReason) {
      notify(`Add a reason for ${missingOTReason.name}'s positive OT hours.`, 'error');
      return;
    }
    const payload = employees.map(employee => {
      const row = rows[employee.employeeId];
      return {
        employeeId: employee.employeeId,
        date,
        status: row?.status || 'Not Marked',
        arrivalTime: row?.arrivalTime || '',
        departureTime: row?.departureTime || '',
        remarks: row?.remarks || '',
        ...(row?.manualOT ? { otHours: Number(row.otHours || 0), otReason: row.otReason } : {}),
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
      notify('Attendance marked successfully.');
      localStorage.removeItem(draftKey(date, siteName));
      setDirty(false);
      setMessage('');
      await load(date, siteName);
    } catch {
      notify('We could not connect. Attendance was not marked.', 'error');
    }
  }

  const counts = Object.values(rows).reduce((summary, row) => {
    summary[row.status] = (summary[row.status] || 0) + 1;
    return summary;
  }, { Present: 0, Absent: 0, 'Half Day': 0, 'Not Marked': 0 } as Record<string, number>);

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">R</span> Rosterly</div>
        <nav className="nav">
          <Link href="/dashboard">Dashboard</Link><Link href="/employees">Employees</Link>
          <Link className="active" href="/attendance">Attendance</Link><Link href="/payroll">Payroll</Link>
          <Link href="/reports">Reports</Link><Link href="/corrections">Corrections</Link>
          <Link href="/audit">Audit history</Link><Link href="/settings">Settings</Link><Link href="/backups">Backups</Link>
        </nav>
      </aside>
      <section className="main">
        <header className="topbar"><span className="eyebrow">WORKFORCE / ATTENDANCE</span><Link href="/dashboard" className="button secondary">Dashboard</Link></header>
        <div className="content">
          <h1 className="title">Daily attendance</h1>
          <p className="eyebrow flex w-full min-w-0 max-w-full items-start gap-2">
            <CalendarCheck2 className="mt-0.5 shrink-0" size={16} aria-hidden="true" />
            <span className="min-w-0 break-words">Record who is present for the selected date and site. Not marked means no attendance has been saved yet.</span>
          </p>
          <p className="eyebrow">Enter approved overtime for Present, Half Day, Weekly Off or Holiday. Include a reason for any positive OT entry.</p>
          <div className="toolbar">
            <label className="metric-label">Date
              <input className="input" type="date" value={date} onChange={event => { setDirty(false); setDate(event.target.value); }} />
            </label>
            <label className="metric-label">Site
              <select className="input" value={siteName} onChange={event => { setDirty(false); setSiteName(event.target.value); }} disabled={!sites.length}>
                {sites.map(site => <option key={site} value={site}>{site}</option>)}
              </select>
            </label>
            <input className="input" placeholder="Search employee" value={query} onChange={event => setQuery(event.target.value)} />
            <button className="button secondary" onClick={() => markAll('Present')}>Mark visible present</button>
            <button className="button secondary" onClick={() => { if (confirm('Mark all visible employees absent?')) markAll('Absent'); }}>Mark visible absent</button>
            <button className="button" onClick={save}>Mark Attendance</button>
          </div>
          <div className="toolbar" style={{ marginTop: -8 }}>
            {Object.entries(counts).map(([label, count]) => <span key={label} className="badge">{label}: {count}</span>)}
            <span className="eyebrow">{dirty ? 'Unsaved draft · ' : ''}{message}</span>
          </div>
          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>EMPLOYEE</th><th>STATUS</th><th>EMPLOYEE CONFIRMATION</th><th>ARRIVAL</th><th>DEPARTURE</th><th>OT HOURS</th><th>REMARKS</th></tr></thead>
                <tbody>
                  {visible.map(employee => {
                    const row = rows[employee.employeeId];
                    return (
                      <tr key={employee.employeeId}>
                        <td><b>{employee.name}</b><br /><span className="eyebrow">{employee.employeeId}</span></td>
                        <td><select className="input" value={row?.status || 'Not Marked'} onChange={event => change(employee.employeeId, 'status', event.target.value)}>{['Not Marked', 'Present', 'Absent', 'Half Day', 'Leave', 'Weekly Off', 'Holiday'].map(status => <option key={status}>{status}</option>)}</select></td>
                        <td>{row?.employeeConfirmedAt ? <span className="badge green">Confirmed</span> : <span className="badge amber">Waiting</span>}</td>
                        <td>
                          <input className="input" aria-label={`${employee.name} arrival time`} type="time" value={row?.arrivalTime || ''} onChange={event => change(employee.employeeId, 'arrivalTime', event.target.value)} />
                          {row?.arrivalTime && row.arrivalTime > shiftStart && <small className="block text-rose-700">Late (after {shiftStart})</small>}
                        </td>
                        <td>
                          <input className="input" aria-label={`${employee.name} departure time`} type="time" value={row?.departureTime || ''} onChange={event => change(employee.employeeId, 'departureTime', event.target.value)} />
                          {row?.departureTime && row.departureTime < shiftEnd && <small className="block text-amber-700">Early (before {shiftEnd})</small>}
                        </td>
                        <td>
                          <input className="input" aria-label={`${employee.name} overtime hours`} type="number" min="0" max="24" step=".25" disabled={!isOvertimeAllowed(row?.status || 'Not Marked')} value={isOvertimeAllowed(row?.status || 'Not Marked') ? row?.otHours ?? '' : ''} onChange={event => { change(employee.employeeId, 'manualOT', true); change(employee.employeeId, 'otHours', event.target.value === '' ? '' : Number(event.target.value)); }} />
                          <input className="input" aria-label={`${employee.name} overtime reason`} placeholder="Reason for positive OT hours" disabled={!isOvertimeAllowed(row?.status || 'Not Marked')} value={row?.otReason || ''} onChange={event => change(employee.employeeId, 'otReason', event.target.value)} style={{ marginTop: 4 }} />
                        </td>
                        <td><input className="input" value={row?.remarks || ''} onChange={event => change(employee.employeeId, 'remarks', event.target.value)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!visible.length && <p style={{ padding: 30, textAlign: 'center' }}>{siteName ? 'No active employees assigned to this site.' : 'Choose a site to view employees.'}</p>}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
