'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { LogoutButton } from '../logout-button';
import { notify } from '@/lib/toast';
import { companies } from '@/lib/companies';
import { AttendancePushSetup } from '../attendance-push-setup';

type RecordRow = { date: string; status: string; otHours: number; remarks: string; arrivalTime?: string; departureTime?: string; employeeConfirmedAt?: string | null; companyId?: string | null; siteName?: string };
type Profile = { employeeId?: string; name?: string; assignments?: { companyId: string; siteName: string; effectiveFrom: string; effectiveTo?: string | null }[] } | null;
type RequestStatus = 'Present' | 'Absent' | 'Half Day' | 'Leave' | 'Weekly Off' | 'Holiday';
type CorrectionRequest = { _id: string; date: string; currentStatus: string; requestedStatus: string; reason: string; status: string; reviewNote?: string; resultingStatus?: string; resultingOtHours?: number };
type RequestDraft = { date: string; requestedStatus: RequestStatus; reason: string };

const monthNow = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const statusOptions: RequestStatus[] = ['Present', 'Absent', 'Half Day', 'Leave', 'Weekly Off', 'Holiday'];

export default function MyAttendance() {
  const [month, setMonth] = useState(monthNow());
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [attendanceError, setAttendanceError] = useState('');
  const [profile, setProfile] = useState<Profile>(null);
  const [companyFilter, setCompanyFilter] = useState('all');
  const [requests, setRequests] = useState<CorrectionRequest[]>([]);
  const [requestError, setRequestError] = useState('');
  const [form, setForm] = useState(false);
  const [confirmingDate, setConfirmingDate] = useState('');
  const [request, setRequest] = useState<RequestDraft>({ date: '', requestedStatus: 'Present', reason: '' });

  useEffect(() => {
    let active = true;
    const loadAttendance = async (initial = false) => {
      if (initial) setAttendanceLoading(true);
      try {
        const response = await fetch(`/api/attendance?month=${month}`, { cache: 'no-store' });
        if (!response.ok) throw new Error('Attendance could not be loaded.');
        const data: RecordRow[] = await response.json();
        if (active) {
          setRows(data);
          setAttendanceError('');
        }
      } catch {
        if (active) setAttendanceError('Attendance could not be loaded. Please try again.');
      } finally {
        if (active && initial) setAttendanceLoading(false);
      }
    };
    const loadRequests = async () => {
      try {
        const response = await fetch('/api/corrections', { cache: 'no-store' });
        if (!response.ok) throw new Error('Requests could not be loaded.');
        const data: CorrectionRequest[] = await response.json();
        if (active) {
          setRequests(data);
          setRequestError('');
        }
      } catch {
        if (active) setRequestError('Your requests could not be loaded. Please try again.');
      }
    };
    void loadAttendance(true);
    void loadRequests();
    fetch('/api/profile').then(response => response.ok ? response.json() : null).then(setProfile);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAttendance();
        void loadRequests();
      }
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [month]);

  useEffect(() => {
    const openLeaveRequest = () => {
      setRequest(current => ({ ...current, requestedStatus: 'Leave' }));
      setForm(true);
    };
    if (new URLSearchParams(window.location.search).get('section') === 'leave') openLeaveRequest();
    window.addEventListener('register:open-leave-request', openLeaveRequest);
    return () => window.removeEventListener('register:open-leave-request', openLeaveRequest);
  }, []);

  useEffect(() => {
    if (form) document.getElementById('leave-request')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [form]);

  const days = useMemo(() => {
    const [year, selectedMonth] = month.split('-').map(Number);
    const daysInMonth = new Date(year, selectedMonth, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, index) => {
      const date = new Date(Date.UTC(year, selectedMonth - 1, index + 1)).toISOString().slice(0, 10);
      const record = rows.find(row => row.date.slice(0, 10) === date);
      const status = record?.status || 'Not Marked';
      return { day: index + 1, date, status, record };
    });
  }, [month, rows]);

  const visibleRows = companyFilter === 'all' ? rows : rows.filter(row => row.companyId === companyFilter);
  const assignedCompanies = [...new Set((profile?.assignments || []).map(assignment => assignment.companyId))];
  const counts = visibleRows.reduce((totals, row) => {
    totals[row.status] = (totals[row.status] || 0) + 1;
    return totals;
  }, { Present: 0, Absent: 0, 'Half Day': 0, Leave: 0, 'Weekly Off': 0, Holiday: 0 } as Record<string, number>);
  const overtimeHours = visibleRows.reduce((total, row) => total + (row.otHours || 0), 0);
  const today = visibleRows.find(row => row.date.slice(0, 10) === new Date().toISOString().slice(0, 10));

  function statusClass(status: string) {
    if (status === 'Present') return 'present';
    if (status === 'Absent') return 'absent';
    if (status === 'Half Day') return 'half';
    if (status === 'Weekly Off') return 'off';
    if (status === 'Leave') return 'leave';
    if (status === 'Holiday') return 'holiday';
    return '';
  }

  async function sendRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const response = await fetch('/api/corrections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        const data = await response.json();
        notify(data.error || 'We could not send your request. Check the details and try again.', 'error');
        return;
      }
      notify(request.requestedStatus === 'Leave' ? 'Your leave request has been sent.' : 'Your attendance request has been sent.');
      setForm(false);
      setRequest({ date: '', requestedStatus: 'Present', reason: '' });
      fetch('/api/corrections').then(result => result.ok ? result.json() : []).then(setRequests);
    } catch {
      notify('We could not connect. Your request was not sent.', 'error');
    }
  }

  async function confirmAttendance(date: string) {
    setConfirmingDate(date);
    try {
      const response = await fetch('/api/attendance/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date }),
      });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Attendance could not be confirmed.', 'error');
        return;
      }
      setRows(current => current.map(row => row.date.slice(0, 10) === date
        ? { ...row, employeeConfirmedAt: data.confirmedAt || new Date().toISOString() }
        : row));
      notify(data.alreadyConfirmed ? 'Your attendance was already confirmed.' : 'Attendance confirmed.');
    } catch {
      notify('Could not reach the server. Attendance was not confirmed.', 'error');
    } finally {
      setConfirmingDate('');
    }
  }

  function openRequest(status: RequestStatus = 'Present') {
    setRequest(current => ({ ...current, requestedStatus: status }));
    setForm(true);
  }

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">R</span> Register</div>
        <nav className="nav" aria-label="Employee navigation">
          <Link className="active" href="/my-attendance">My attendance</Link>
          <Link href="/my-overtime">My overtime</Link>
          <Link href="/my-reports">My reports</Link>
          <Link href="/my-salary-slips">My salary slips</Link>
          <Link href="/my-profile">My profile</Link>
        </nav>
      </aside>
      <section className="main">
        <header className="topbar employee-home-topbar"><span className="eyebrow">MY WORKSPACE</span><AttendancePushSetup compact /><LogoutButton compact /></header>
        <div className="content">
          <div id="overview" className="eyebrow">{profile?.employeeId || 'EMPLOYEE'}</div>
          <h1 className="title">Welcome, {profile?.name || 'there'}</h1>
          <p className="eyebrow">Your attendance and hours only.</p>
          <div className="toolbar">
            <label className="metric-label">Month
              <input className="input" type="month" value={month} onChange={event => setMonth(event.target.value)} />
            </label>
            {assignedCompanies.length > 1 && <label className="metric-label">Company
              <select className="input" value={companyFilter} onChange={event => setCompanyFilter(event.target.value)}>
                <option value="all">All companies</option>
                {assignedCompanies.map(companyId => <option key={companyId} value={companyId}>{companies.find(company => company.id === companyId)?.name || companyId}</option>)}
              </select>
            </label>}
            <button type="button" className="button" aria-expanded={form} aria-controls="leave-request" onClick={() => openRequest()}>
              {form ? 'Request form opened' : 'Request leave or attendance change'}
            </button>
            <span className="eyebrow">Attendance and request decisions refresh every 15 seconds.</span>
          </div>

          <div className="grid cards">
            {[
              ['Today', today?.status || 'Not Marked'],
              ['Present days', counts.Present],
              ['Absent days', counts.Absent],
              ['Half days', counts['Half Day']],
              ['Leave / weekly off', `${counts.Leave} / ${counts['Weekly Off']}`],
              ['Monthly overtime', `${overtimeHours.toFixed(2)} h`],
            ].map(([label, value]) => (
              <article className="card" key={String(label)}>
                <div className="metric-label">{label}</div>
                <div className="metric" style={{ fontSize: 22 }}>{value}</div>
              </article>
            ))}
          </div>

          {form && (
            <form id="leave-request" className="card request-form" onSubmit={sendRequest}>
              <h2 className="section-title">{request.requestedStatus === 'Leave' ? 'Request leave' : 'Request an attendance change'}</h2>
              <label className="metric-label">Date
                <input className="input" type="date" value={request.date} onChange={event => setRequest({ ...request, date: event.target.value })} required />
              </label>
              <label className="metric-label">What should the day be marked as?
                <select className="input" value={request.requestedStatus} onChange={event => {
                  const selectedStatus = statusOptions.find(status => status === event.target.value);
                  if (selectedStatus) setRequest({ ...request, requestedStatus: selectedStatus });
                }}>
                  {statusOptions.map(status => <option key={status} value={status}>{status}</option>)}
                </select>
              </label>
              <label className="metric-label">Reason
                <input className="input" placeholder="Tell us why" value={request.reason} onChange={event => setRequest({ ...request, reason: event.target.value })} required minLength={5} />
              </label>
              <div className="action-list">
                <button className="button">{request.requestedStatus === 'Leave' ? 'Send leave request' : 'Send request'}</button>
                <button type="button" className="button secondary" onClick={() => setForm(false)}>Cancel</button>
              </div>
            </form>
          )}

          <section id="attendance-calendar" className="card">
            <h2 className="section-title">Attendance calendar</h2>
            <div className="calendar" aria-label={`Attendance for ${month}`}>
              {days.map(day => {
                const record = day.record && (companyFilter === 'all' || day.record.companyId === companyFilter) ? day.record : null;
                const status = record?.status || (day.record ? 'Not Marked' : day.status);
                const companyName = companies.find(company => company.id === record?.companyId)?.name;
                return <div key={day.day} title={`${day.date}: ${status}${companyName ? ` · ${companyName}` : ''}${record?.siteName ? ` · ${record.siteName}` : ''}`} className={`day ${statusClass(status)}`}>
                  {day.day}
                  <span style={{ fontSize: 12 }}>
                    {status === 'Not Marked' ? '' : status === 'Weekly Off' ? 'Off' : status === 'Present' ? 'P' : status === 'Absent' ? 'A' : status === 'Half Day' ? '½' : status === 'Leave' ? 'L' : 'H'}
                  </span>
                </div>;
              })}
            </div>
            <div className="toolbar">
              <span className="badge green">Present</span>
              <span className="badge" style={{ background: '#ffebeb', color: '#c34040' }}>Absent</span>
              <span className="badge amber">Half day</span>
              <span className="badge blue">Weekly off</span>
              <span className="badge">Not marked</span>
            </div>
          </section>

          <section className="card" style={{ marginTop: 18 }}>
            <h2 className="section-title">Review and confirm attendance</h2>
            <p className="eyebrow">Check each saved day for this month. Confirm it if the details are correct, or request a correction above.</p>
            {attendanceLoading
              ? <p role="status" className="eyebrow">Loading attendance…</p>
              : attendanceError
                ? <p role="alert" className="notice">{attendanceError}</p>
                : visibleRows.slice().reverse().map(row => (
              <div className="row" key={row.date}>
                <span>{new Date(row.date).toLocaleDateString()} · {row.status}<small className="block eyebrow">{companies.find(company => company.id === row.companyId)?.name || 'Company'}{row.siteName ? ` · ${row.siteName}` : ''}</small></span>
                <span className="flex flex-wrap items-center justify-end gap-2">
                  <span>{row.otHours} h overtime{row.arrivalTime ? ` · Arrived ${row.arrivalTime}` : ''}{row.departureTime ? ` · Left ${row.departureTime}` : ''}</span>
                  {row.employeeConfirmedAt
                    ? <span className="badge green">Confirmed</span>
                    : row.status !== 'Not Marked' && row.date.slice(0, 10) <= new Date().toISOString().slice(0, 10)
                      ? <button type="button" className="button secondary" disabled={confirmingDate === row.date.slice(0, 10)} onClick={() => void confirmAttendance(row.date.slice(0, 10))}>{confirmingDate === row.date.slice(0, 10) ? 'Confirming…' : 'Confirm attendance'}</button>
                      : null}
                </span>
              </div>
            ))}
            {!attendanceLoading && !attendanceError && !rows.length && <p className="eyebrow">No saved records for this month.</p>}
          </section>

          <section className="card" style={{ marginTop: 18 }}>
            <h2 className="section-title">My requests</h2>
            {requestError && <p role="alert" className="notice">{requestError}</p>}
            {requests.slice(0, 5).map(item => (
              <div className="row" key={item._id}>
                <span className="grid gap-1">
                  <span>{new Date(item.date).toLocaleDateString()} · {item.currentStatus} → {item.requestedStatus}</span>
                  <small className="eyebrow">Your reason: {item.reason}</small>
                  {item.reviewNote && <small className="eyebrow">Admin note: {item.reviewNote}</small>}
                  {item.status === 'Approved' && item.resultingStatus && (
                    <small className="eyebrow">Applied: {item.resultingStatus} · {item.resultingOtHours ?? 0} h overtime</small>
                  )}
                </span>
                <span className="badge">{item.status}</span>
              </div>
            ))}
            {!requests.length && <p className="eyebrow">You have no requests yet.</p>}
          </section>
        </div>
      </section>
    </main>
  );
}
