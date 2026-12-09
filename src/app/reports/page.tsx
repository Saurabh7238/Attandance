'use client';
import { useEffect, useState } from 'react';
import { PageNavigation } from '../page-navigation';
import { ReportsCharts } from '../dashboard/charts';
import { notify } from '@/lib/toast';

type TrendRow = {
  month: string;
  present: number;
  absent: number;
  half: number;
  otHours: number;
  paid: number;
  pending: number;
};

export default function Reports() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [employeeId, setEmployeeId] = useState('');
  const [siteName, setSiteName] = useState('');
  const [sites, setSites] = useState<string[]>([]);
  const [trend, setTrend] = useState<TrendRow[]>([]);
  const [loadingTrend, setLoadingTrend] = useState(true);
  const employee = employeeId ? `&employeeId=${encodeURIComponent(employeeId)}` : '';

  useEffect(() => {
    fetch('/api/sites')
      .then(async response => {
        if (!response.ok) throw new Error('Sites could not be loaded.');
        return response.json();
      })
      .then(data => setSites(data.sites))
      .catch(() => notify('We could not load site options for attendance reports.', 'error'));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoadingTrend(true);
    fetch(`/api/dashboard?trendMonth=${encodeURIComponent(month)}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Reports could not be loaded.');
        return response.json();
      })
      .then(data => {
        if (!controller.signal.aborted) setTrend(data.trend as TrendRow[]);
      })
      .catch(() => {
        if (!controller.signal.aborted) notify('We could not load the attendance, overtime, and payroll charts.', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingTrend(false);
      });
    return () => controller.abort();
  }, [month]);

  const site = siteName ? `&siteName=${encodeURIComponent(siteName)}` : '';
  const exports = [
    ['Monthly attendance Excel', `/api/reports/attendance?month=${month}${employee}${site}`],
    ['Monthly attendance PDF', `/api/reports/pdf?kind=attendance&month=${month}${employee}${site}`],
    ['Monthly payroll Excel', `/api/reports/payroll?month=${month}${site}`],
    ['Payroll PDF', `/api/reports/pdf?kind=payroll&month=${month}${site}`],
  ];

  return (
    <main className="content">
      <PageNavigation role="admin" active="/reports" />
      <h1 className="title" style={{ margin: '14px 0 5px' }}>Reports and exports</h1>
      <p className="eyebrow">Review attendance, overtime, and payroll trends, or download reports.</p>
      <div className="toolbar">
        <label className="metric-label">Month
          <input className="input" type="month" value={month} onChange={event => setMonth(event.target.value)} />
        </label>
        <input className="input" placeholder="Employee ID (optional)" value={employeeId} onChange={event => setEmployeeId(event.target.value)} />
        <label className="metric-label">Site
          <select className="input" value={siteName} onChange={event => setSiteName(event.target.value)}>
            <option value="">All sites</option>
            {sites.map(siteOption => <option key={siteOption} value={siteOption}>{siteOption}</option>)}
          </select>
        </label>
      </div>
      {loadingTrend ? <p className="card">Loading charts…</p> : trend.length > 0 && <ReportsCharts data={trend} />}
      <div className="grid cards" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
        {exports.map(([name, url]) => (
          <article className="card" key={name}>
            <h2 className="section-title">{name}</h2>
            <div className="action-list">
              <a className="button secondary" href={`${url}${url.includes('?') ? '&' : '?'}preview=1`} target="_blank" rel="noopener noreferrer">Preview</a>
              <a className="button" href={url}>Download</a>
            </div>
          </article>
        ))}
      </div>
      <p className="metric-note">Payroll downloads include salary information and require an administrator account. Employee exports only include the signed-in employee&apos;s attendance and OT hours.</p>
    </main>
  );
}
