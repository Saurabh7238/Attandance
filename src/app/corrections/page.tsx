'use client';

import { useEffect, useMemo, useState } from 'react';
import { PageNavigation } from '../page-navigation';
import { notify } from '@/lib/toast';
import { companies } from '@/lib/companies';

type RequestRow = {
  _id: string;
  companyId?: string;
  date: string;
  currentStatus: string;
  requestedStatus: string;
  reason: string;
  status: string;
  employee?: { employeeId?: string; name?: string; siteName?: string; companyId?: string };
};

const monthNow = () => new Date().toISOString().slice(0, 7);
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Corrections() {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [sites, setSites] = useState<string[]>([]);
  const [siteName, setSiteName] = useState('');
  const [month, setMonth] = useState(monthNow());
  const [selectedDate, setSelectedDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [profileWindowOpen, setProfileWindowOpen] = useState(true);
  const [windowBusy, setWindowBusy] = useState(false);
  const [selectedYear, selectedMonth] = month.split('-');
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: Math.max(0, currentYear - 2025) }, (_, index) => String(currentYear - index));
  const months = [
    ['01', 'January'], ['02', 'February'], ['03', 'March'], ['04', 'April'],
    ['05', 'May'], ['06', 'June'], ['07', 'July'], ['08', 'August'],
    ['09', 'September'], ['10', 'October'], ['11', 'November'], ['12', 'December'],
  ];

  async function load() {
    setLoading(true);
    try {
      const response = await fetch('/api/corrections', { cache: 'no-store' });
      if (!response.ok) {
        notify('Leave requests could not be loaded. Check your admin access.', 'error');
        return;
      }
      setRows(await response.json());
    } catch {
      notify('Could not reach the server. Leave requests were not loaded.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    fetch('/api/profile-window')
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (data) setProfileWindowOpen(data.open);
      })
      .catch(() => notify('Profile correction window status could not be loaded.', 'error'));
    const timer = window.setInterval(() => void load(), 15000);
    fetch('/api/sites')
      .then(async response => {
        if (!response.ok) throw new Error('Sites could not be loaded.');
        return response.json();
      })
      .then(data => setSites(data.sites))
      .catch(() => notify('Site filters could not be loaded.', 'error'));
    return () => window.clearInterval(timer);
  }, []);

  const monthRows = useMemo(() => rows.filter(row =>
    row.date.slice(0, 7) === month && (!siteName || row.employee?.siteName === siteName),
  ), [rows, month, siteName]);
  const requestsByDate = useMemo(() => {
    const groups = new Map<string, RequestRow[]>();
    for (const row of monthRows) {
      const key = row.date.slice(0, 10);
      groups.set(key, [...(groups.get(key) || []), row]);
    }
    return groups;
  }, [monthRows]);
  const calendar = useMemo(() => {
    const [year, selectedMonth] = month.split('-').map(Number);
    const count = new Date(year, selectedMonth, 0).getDate();
    const offset = new Date(year, selectedMonth - 1, 1).getDay();
    return [
      ...Array.from({ length: offset }, (_, index) => ({ key: `empty-${index}`, date: '', day: 0 })),
      ...Array.from({ length: count }, (_, index) => {
        const day = index + 1;
        return { key: `${month}-${String(day).padStart(2, '0')}`, date: `${month}-${String(day).padStart(2, '0')}`, day };
      }),
    ];
  }, [month]);
  const selectedRows = selectedDate ? requestsByDate.get(selectedDate) || [] : [];
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  async function decide(id: string, decision: 'Approved' | 'Rejected') {
    const note = decision === 'Rejected' ? prompt('Reason for rejecting this request?') || 'Please contact your administrator.' : '';
    try {
      const response = await fetch('/api/corrections', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision, reviewNote: note }),
      });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Could not review this request.', 'error');
        return;
      }
      notify('Request reviewed.');
      await load();
    } catch {
      notify('Could not reach the server. The request was not changed.', 'error');
    }
  }

  async function setProfileWindow(open: boolean) {
    setWindowBusy(true);
    try {
      const response = await fetch('/api/profile-window', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ open }),
      });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Profile correction window could not be changed.', 'error');
        return;
      }
      setProfileWindowOpen(data.open);
      notify(data.open ? 'Employee profile correction window opened.' : 'Employee profile correction window closed.');
    } catch {
      notify('Could not reach the server. The profile correction window was not changed.', 'error');
    } finally {
      setWindowBusy(false);
    }
  }

  return (
    <main className="content">
      <PageNavigation role="admin" active="/corrections" />
      <div className="flex flex-wrap items-center justify-between gap-3" style={{ margin: '14px 0 5px' }}>
        <h1 className="title">Leave and attendance requests</h1>
        <button className="button secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh requests'}
        </button>
      </div>
      <p className="eyebrow" style={{ marginBottom: 18 }}>Requests refresh automatically every 15 seconds.</p>
      <section className="card" style={{ marginBottom: 18 }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="eyebrow">EMPLOYEE PROFILE CORRECTIONS</span>
            <h2 className="section-title" style={{ margin: '6px 0 4px' }}>Personal and bank details window</h2>
            <p className="eyebrow" style={{ margin: 0 }}>{profileWindowOpen ? 'Employees can currently update their personal and bank details.' : 'Employee personal and bank details updates are currently closed.'}</p>
          </div>
          <button className={`button ${profileWindowOpen ? 'secondary' : ''}`} disabled={windowBusy} onClick={() => void setProfileWindow(!profileWindowOpen)}>
            {windowBusy ? 'Updating…' : profileWindowOpen ? 'Close window' : 'Open window'}
          </button>
        </div>
      </section>
      <div className="toolbar">
        <label className="metric-label">Month
          <select className="input" value={selectedMonth} onChange={event => { setMonth(`${selectedYear}-${event.target.value}`); setSelectedDate(''); }}>
            {months.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label className="metric-label">Year
          <select className="input" value={selectedYear} onChange={event => { setMonth(`${event.target.value}-${selectedMonth}`); setSelectedDate(''); }}>
            {years.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
        <label className="metric-label">Site
          <select className="input" value={siteName} onChange={event => { setSiteName(event.target.value); setSelectedDate(''); }}>
            <option value="">All sites</option>
            {sites.map(site => <option key={site} value={site}>{site}</option>)}
          </select>
        </label>
      </div>

      <section className="card">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title !mb-0">{monthLabel} request calendar</h2>
          <span className="badge">{monthRows.length} requests</span>
        </div>
        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {weekdays.map(day => <div key={day} className="py-2 text-center text-xs font-semibold text-slate-500">{day}</div>)}
          {calendar.map(cell => !cell.day ? <div key={cell.key} /> : (
            <button
              key={cell.key}
              type="button"
              onClick={() => setSelectedDate(cell.date === selectedDate ? '' : cell.date)}
              className={`min-h-[64px] rounded-xl border p-1 text-center sm:min-h-[76px] ${
                selectedDate === cell.date ? 'border-violet-500 bg-violet-100' : 'border-slate-100 bg-slate-50'
              }`}
              aria-pressed={selectedDate === cell.date}
              aria-label={requestsByDate.has(cell.date)
                ? `${cell.date}: ${requestsByDate.get(cell.date)?.map(row => row.status).join(', ')}`
                : cell.date}
            >
              <span className="block text-sm font-semibold text-slate-800">{cell.day}</span>
              {requestsByDate.has(cell.date) && (
                <span className="mt-1 flex flex-wrap justify-center gap-1">
                  {(['Pending', 'Approved', 'Rejected'] as const).map(status => {
                    const count = requestsByDate.get(cell.date)?.filter(row => row.status === status).length || 0;
                    if (!count) return null;
                    const color = status === 'Pending'
                      ? 'bg-amber-100 text-amber-800'
                      : status === 'Approved'
                        ? 'bg-green-100 text-green-800'
                        : 'bg-red-100 text-red-800';
                    const shortStatus = status === 'Pending' ? 'P' : status === 'Approved' ? 'A' : 'R';
                    return <span key={status} className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${color}`} title={`${count} ${status.toLowerCase()}`}>
                      {shortStatus} {count}
                    </span>;
                  })}
                </span>
              )}
            </button>
          ))}
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <h2 className="section-title">{selectedDate ? `Requests for ${new Date(`${selectedDate}T00:00:00`).toLocaleDateString()}` : 'Requests this month'}</h2>
        {(selectedDate ? selectedRows : monthRows).length ? (
          <div className="grid gap-3">
            {(selectedDate ? selectedRows : monthRows).map(row => {
              const companyId = row.companyId || row.employee?.companyId;
              const company = companies.find(item => item.id === companyId)?.name || 'Unassigned';
              return (
                <article className="rounded-xl border border-slate-100 p-4" key={row._id}>
                  <div className="grid gap-3">
                    <div className="grid min-w-0 gap-1">
                      <div className="flex items-start justify-between gap-3">
                        <strong className="min-w-0">{row.employee?.name || 'Employee'} ({row.employee?.employeeId || '—'})</strong>
                        <span className={`badge shrink-0 ${
                          row.status === 'Approved'
                            ? '!bg-green-100 !text-green-700'
                            : row.status === 'Rejected'
                              ? '!bg-red-100 !text-red-700'
                              : '!bg-amber-100 !text-amber-700'
                        }`}>{row.status}</span>
                      </div>
                      <span className="text-sm text-slate-600">{company} · {row.employee?.siteName || 'Unassigned site'}</span>
                      <span className="text-sm">{row.currentStatus} → <b>{row.requestedStatus}</b></span>
                      <span className="text-sm text-slate-600">Reason: {row.reason}</span>
                    </div>
                    {row.status === 'Pending' && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button className="button" onClick={() => void decide(row._id, 'Approved')}>Approve</button>
                        <button className="button secondary" onClick={() => void decide(row._id, 'Rejected')}>Reject</button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : <p className="eyebrow">{selectedDate ? 'No requests for this day.' : 'No requests for this month.'}</p>}
      </section>
    </main>
  );
}
