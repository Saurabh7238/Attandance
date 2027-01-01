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
  const [downloading, setDownloading] = useState<string | null>(null);
  const employee = employeeId ? `&employeeId=${encodeURIComponent(employeeId)}` : '';
  const [selectedYear, selectedMonth] = month.split('-');
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: Math.max(0, currentYear - 2025) }, (_, index) => String(currentYear - index));
  const months = [
    ['01', 'January'], ['02', 'February'], ['03', 'March'], ['04', 'April'],
    ['05', 'May'], ['06', 'June'], ['07', 'July'], ['08', 'August'],
    ['09', 'September'], ['10', 'October'], ['11', 'November'], ['12', 'December'],
  ];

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

  async function downloadReport(name: string, url: string) {
    if (downloading) return;
    setDownloading(name);
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || `${name} could not be downloaded.`);
      }

      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1]
        || `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${blob.type.includes('pdf') ? 'pdf' : 'xlsx'}`;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      notify(error instanceof Error ? error.message : `${name} could not be downloaded.`, 'error');
    } finally {
      setDownloading(null);
    }
  }

  return (
    <main className="content">
      <PageNavigation role="admin" active="/reports" />
      <h1 className="title" style={{ margin: '14px 0 5px' }}>Reports and exports</h1>
      <p className="eyebrow">Review attendance, overtime, and payroll trends, or download reports.</p>
      <div className="toolbar">
        <label className="metric-label">Month
          <select className="input" value={selectedMonth} onChange={event => setMonth(`${selectedYear}-${event.target.value}`)}>
            {months.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label className="metric-label">Year
          <select className="input" value={selectedYear} onChange={event => setMonth(`${event.target.value}-${selectedMonth}`)}>
            {years.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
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
              <button
                className="button"
                type="button"
                disabled={downloading !== null}
                aria-busy={downloading === name}
                onClick={() => void downloadReport(name, url)}
              >
                {downloading === name
                  ? <span className="inline-flex items-center gap-2"><span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />Preparing…</span>
                  : 'Download'}
              </button>
            </div>
          </article>
        ))}
      </div>
      <p className="metric-note">Payroll downloads include salary information and require an administrator account. Employee exports only include the signed-in employee&apos;s attendance and OT hours.</p>
    </main>
  );
}
