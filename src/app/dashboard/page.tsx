'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CircleHelp, Clock3, UserCheck, UserRound, UserX, type LucideIcon } from 'lucide-react';
import { LogoutButton } from '../logout-button';

type DashboardData = {
  employees: number;
  present: number;
  notMarked: number;
  absent: number;
  half: number;
};

type Profile = { name?: string; email?: string } | null;
type Stat = { label: string; value: number; Icon: LucideIcon; color: string };

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [profile, setProfile] = useState<Profile>(null);

  useEffect(() => {
    fetch('/api/dashboard')
      .then(response => response.ok ? response.json() : null)
      .then(setData);
    fetch('/api/profile')
      .then(response => response.ok ? response.json() : null)
      .then(setProfile);
  }, []);

  const stats: Stat[] = data ? [
    { label: 'Active employees', value: data.employees, Icon: UserRound, color: 'violet' },
    { label: 'Present today', value: data.present, Icon: UserCheck, color: 'teal' },
    { label: 'Not marked', value: data.notMarked, Icon: CircleHelp, color: 'amber' },
    { label: 'Absent today', value: data.absent, Icon: UserX, color: 'pink' },
    { label: 'Half day', value: data.half, Icon: Clock3, color: 'blue' },
  ] : [];

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">R</span> Rosterly</div>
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
        <header className="topbar"><LogoutButton /></header>
        <div className="content">
          <h1 className="title">Welcome, {profile?.name || 'Admin'}</h1>
          <p className="eyebrow">Live figures from attendance and payroll records.</p>
          {data ? (
            <section className="dashboard-stats" aria-label="Today's workforce summary">
              {stats.map(({ label, value, Icon, color }) => (
                <article className="dashboard-stat card" key={label} title={label} aria-label={`${label}: ${value}`}>
                  <Icon className={`dashboard-stat-icon ${color}`} size={25} strokeWidth={2.2} aria-hidden="true" />
                  <span className="dashboard-stat-value">{value}</span>
                  <span className="sr-only">{label}</span>
                </article>
              ))}
            </section>
          ) : (
            <div className="dashboard-stats-loading" role="status">Loading today&apos;s summary…</div>
          )}
          <div className="grid section-grid">
            <article className="card">
              <h2 className="section-title">Today&apos;s attendance</h2>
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
