'use client';

import { useEffect, useMemo, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { PageNavigation } from '../page-navigation';

type AttendanceDay = {
  date: string;
  status: string;
  otHours: number;
};

const currentMonth = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function MyOvertime() {
  const [month, setMonth] = useState(currentMonth());
  const [rows, setRows] = useState<AttendanceDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/attendance?month=${month}`)
      .then(async response => {
        if (!response.ok) throw new Error('Overtime records could not be loaded.');
        return response.json();
      })
      .then((data: AttendanceDay[]) => {
        if (active) setRows(data);
      })
      .catch(() => {
        if (active) setError('Could not load your overtime records. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [month]);

  const calendar = useMemo(() => {
    const [year, selectedMonth] = month.split('-').map(Number);
    const daysInMonth = new Date(year, selectedMonth, 0).getDate();
    const firstWeekday = new Date(year, selectedMonth - 1, 1).getDay();
    const byDate = new Map(rows.map(row => [row.date.slice(0, 10), row]));
    return [
      ...Array.from({ length: firstWeekday }, (_, index) => ({ key: `empty-${index}`, day: null, record: null })),
      ...Array.from({ length: daysInMonth }, (_, index) => {
        const day = index + 1;
        const date = `${month}-${String(day).padStart(2, '0')}`;
        return { key: date, day, record: byDate.get(date) || null };
      }),
    ];
  }, [month, rows]);

  const total = rows.reduce((hours, row) => hours + (row.otHours || 0), 0);
  const daysWithOvertime = rows.filter(row => row.otHours > 0).length;
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <main className="content">
      <PageNavigation role="employee" active="/my-overtime" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="title">My overtime</h1>
          <p className="eyebrow">See your recorded overtime for each day of the month.</p>
        </div>
        <label className="metric-label">Choose month
          <input className="input" type="month" value={month} onChange={event => setMonth(event.target.value)} />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" style={{ margin: '22px 0' }}>
        <article className="card">
          <div className="metric-label">Total overtime this month</div>
          <div className="metric">{total.toFixed(2)} <small>hours</small></div>
        </article>
        <article className="card">
          <div className="metric-label">Days with overtime</div>
          <div className="metric">{daysWithOvertime}</div>
        </article>
      </div>

      <section className="card" aria-label={`Overtime calendar for ${monthLabel}`}>
        <div className="mb-5 flex items-center gap-2">
          <Clock3 size={20} className="text-violet-600" aria-hidden="true" />
          <h2 className="section-title !mb-0">{monthLabel}</h2>
        </div>
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {weekdays.map(day => (
            <div key={day} className="py-2 text-center text-xs font-semibold text-slate-500 sm:text-sm">{day}</div>
          ))}
          {calendar.map(cell => cell.day === null ? (
            <div key={cell.key} aria-hidden="true" />
          ) : (
            <div
              key={cell.key}
              className={`flex min-h-[68px] min-w-0 flex-col items-center justify-center rounded-xl border p-1 text-center sm:min-h-[82px] ${
                (cell.record?.otHours || 0) > 0
                  ? 'border-violet-200 bg-violet-50 text-violet-950'
                  : 'border-slate-100 bg-slate-50 text-slate-500'
              }`}
              aria-label={`${cell.key}: ${cell.record?.otHours || 0} overtime hours${cell.record ? `, ${cell.record.status}` : ', no attendance recorded'}`}
            >
              <span className="text-xs font-semibold sm:text-sm">{cell.day}</span>
              <span className={`mt-1 text-[10px] leading-tight sm:text-xs ${(cell.record?.otHours || 0) > 0 ? 'font-bold text-violet-700' : ''}`}>
                {(cell.record?.otHours || 0).toFixed(2)} h OT
              </span>
            </div>
          ))}
        </div>
        {loading && <p className="mt-4 text-sm text-slate-500" role="status">Loading overtime…</p>}
        {error && <p className="mt-4 text-sm text-rose-700" role="alert">{error}</p>}
        {!loading && !error && !daysWithOvertime && <p className="mt-4 text-sm text-slate-500">No overtime recorded this month.</p>}
      </section>
      <p className="metric-note" style={{ marginTop: 15 }}>This calendar shows only your recorded overtime hours.</p>
    </main>
  );
}
