'use client';

import Link from 'next/link';
import Image from 'next/image';
import greenFlowLogo from '@/lib/47955.png';
import shreeLogo from '@/lib/47871.png';
import { useEffect, useState } from 'react';
import { CircleHelp, Clock3, UserCheck, UserRound, UserX, type LucideIcon } from 'lucide-react';
import { LogoutButton } from '../logout-button';

type DashboardData = {
  companyId: 'green-flow-engineers' | 'shree-engineering';
  date: string;
  employees: number;
  present: number;
  notMarked: number;
  absent: number;
  half: number;
  siteSummary: { site: string; employees: number; present: number; absent: number; half: number; notMarked: number; monthlyOT: number }[];
  unassignedSiteEmployees: number;
};

type Profile = { name?: string; email?: string; role?: string } | null;
type Stat = { label: string; value: number; Icon: LucideIcon; color: string };
const localDay = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [profile, setProfile] = useState<Profile>(null);
  const [date, setDate] = useState(localDay);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    fetch('/api/profile')
      .then(response => response.ok ? response.json() : null)
      .then(setProfile);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    fetch(`/api/dashboard?date=${encodeURIComponent(date)}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(result => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [date, refreshKey]);

  const stats: Stat[] = data ? [
    { label: 'Active employees', value: data.employees, Icon: UserRound, color: 'violet' },
    { label: 'Present', value: data.present, Icon: UserCheck, color: 'teal' },
    { label: 'Not marked', value: data.notMarked, Icon: CircleHelp, color: 'amber' },
    { label: 'Absent', value: data.absent, Icon: UserX, color: 'pink' },
    { label: 'Half day', value: data.half, Icon: Clock3, color: 'blue' },
  ] : [];

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">R</span> Register</div>
        <nav className="nav">
          <Link className="active" href="/dashboard">Dashboard</Link>
          <Link href="/employees">Employees</Link>
          <Link href="/attendance">Attendance</Link>
          <Link href="/payroll">Payroll</Link>
          <Link href="/reports">Reports</Link>
          <Link href="/corrections">Corrections</Link>
          <Link href="/audit">Audit history</Link>
          <Link href="/settings">Settings</Link>
          <Link href="/backups">Backups</Link>
        </nav>
      </aside>
      <section className="main">
        <header className="topbar"><button className="button secondary desktop-refresh" disabled={loading} onClick={() => setRefreshKey(current => current + 1)}>Refresh</button><LogoutButton /></header>
        <div className="content">
          {profile?.role === 'admin' && data?.companyId && (
            <div style={{ marginBottom: 18 }}>
              <Image
                src={data.companyId === 'green-flow-engineers' ? greenFlowLogo : shreeLogo}
                alt={data.companyId === 'green-flow-engineers' ? 'Green Flow Engineers' : 'Shree Engineering'}
                width={450}
                height={140}
                priority
                style={{ display: 'block', width: 'auto', height: 64, maxWidth: 'min(100%, 360px)', objectFit: 'contain', objectPosition: 'left center' }}
              />
            </div>
          )}
          <h1 className="title">Welcome, {profile?.name || 'Admin'}</h1>
          <p className="eyebrow">Live figures from attendance and payroll records.</p>
          <div className="toolbar" style={{ marginTop: 18, marginBottom: 0 }}>
            <label className="metric-label">Attendance date
              <input className="input" type="date" value={date} disabled={loading} onChange={event => { if (event.target.value) setDate(event.target.value); }} />
            </label>
          </div>
          {data ? (
            <section className="dashboard-stats" aria-label={`Workforce summary for ${data.date}`}>
              {stats.map(({ label, value, Icon, color }) => (
                <article className="dashboard-stat card" key={label} title={label} aria-label={`${label}: ${value}`}>
                  <Icon className={`dashboard-stat-icon ${color}`} size={25} strokeWidth={2.2} aria-hidden="true" />
                  <span className="dashboard-stat-value">{value}</span>
                  <span className="sr-only">{label}</span>
                </article>
              ))}
            </section>
          ) : (
            <div className="dashboard-stats-loading" role="status">Loading attendance summary…</div>
          )}
          {data && (
            <section className="card" style={{ marginBottom: 20 }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="section-title !mb-1">Site attendance and reminders</h2>
                  <p className="eyebrow !m-0">Sites with unmarked attendance are highlighted for {data.date}.</p>
                </div>
                <Link className="button secondary" href="/attendance">Open attendance</Link>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>SITE</th><th>EMPLOYEES</th><th>PRESENT</th><th>ABSENT</th><th>HALF DAY</th><th>NOT MARKED</th><th>MONTHLY OT</th><th>ATTENDANCE</th></tr></thead>
                  <tbody>
                    {data.siteSummary.map(site => (
                      <tr key={site.site}>
                        <td><b>{site.site}</b></td><td>{site.employees}</td><td>{site.present}</td><td>{site.absent}</td>
                        <td>{site.half}</td><td>{site.notMarked}</td><td>{site.monthlyOT.toFixed(2)} h</td>
                        <td><Link className={`badge ${site.notMarked ? 'amber' : 'green'}`} href={`/attendance?siteName=${encodeURIComponent(site.site)}&date=${encodeURIComponent(data.date)}`}>
                          {site.notMarked ? `Mark ${site.notMarked} employees` : 'Marked'}
                        </Link></td>
                      </tr>
                    ))}
                    {!data.siteSummary.length && <tr><td colSpan={8}>No sites configured for this company.</td></tr>}
                  </tbody>
                </table>
              </div>
              {data.unassignedSiteEmployees > 0 && <p className="eyebrow">Assign a site to {data.unassignedSiteEmployees} active employee{data.unassignedSiteEmployees === 1 ? '' : 's'} to include them in site reminders.</p>}
            </section>
          )}
          <div className="grid section-grid">
            <article className="card">
              <h2 className="section-title">Attendance for {data?.date || date}</h2>
              {data && [
                ['Present', data.present, 'green'],
                ['Absent', data.absent, ''],
                ['Half day', data.half, 'amber'],
                ['Not marked', data.notMarked, ''],
              ].map(([label, count, color]) => (
                <div className="row" key={String(label)}>
                  <span>{label}</span>
                  <span className={`badge ${color}`}>{count} employees</span>
                </div>
              ))}
              <Link className="button" href="/attendance">Open Attendance Register</Link>
            </article>
            <article className="card">
              <h2 className="section-title">Administration</h2>
              <div className="row"><span>Manage the team</span><Link className="button secondary" href="/employees">Employees</Link></div>
              <div className="row"><span>Review pay and transactions</span><Link className="button secondary" href="/payroll">Payroll</Link></div>
              <div className="row"><span>Update company and policy</span><Link className="button secondary" href="/settings">Settings</Link></div>
            </article>
          </div>
        </div>
      </section>
    </main>
  );
}
