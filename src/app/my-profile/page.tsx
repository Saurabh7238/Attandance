'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { notify } from '@/lib/toast';
import { PasswordInput } from '../password-input';

type Profile = { employeeId: string; name: string; mobile: string; email?: string; designation?: string; joiningDate: string; showPayRates: boolean; dailySalaryPaise?: number; otRatePaise?: number };
const money = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

export default function MyProfile() {
  const [profile, setProfile] = useState<Profile | null>(null), [current, setCurrent] = useState(''), [next, setNext] = useState('');
  const [loading, setLoading] = useState(true), [profileError, setProfileError] = useState('');
  useEffect(() => {
    let active = true;
    fetch('/api/profile', { cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error('Profile could not be loaded.');
        return response.json();
      })
      .then(data => { if (active) setProfile(data); })
      .catch(() => { if (active) setProfileError('Your profile could not be loaded. Please try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const r = await fetch('/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: current, newPassword: next }) });
      if (!r.ok) { notify((await r.json()).error || 'Password could not be updated.', 'error'); return; }
      notify('Password updated.');
      setCurrent('');
      setNext('');
    } catch {
      notify('Could not reach the server. Your password was not changed.', 'error');
    }
  }
  return <main className="shell"><aside className="sidebar"><div className="brand"><span className="brand-mark">R</span> Register</div><nav className="nav"><Link href="/my-attendance">My attendance</Link><Link href="/my-overtime">My overtime</Link><Link href="/my-reports">My reports</Link><Link className="active" href="/my-profile">My profile</Link></nav></aside><section className="main"><header className="topbar"><span className="eyebrow">MY WORKSPACE / PROFILE</span><Link href="/my-attendance" className="button secondary">My attendance</Link></header><div className="content" style={{ maxWidth: 1050 }}>
    <span className="eyebrow">ACCOUNT DETAILS</span><h1 className="title">My profile</h1><p className="eyebrow">Your personal and current pay information.</p>
    {profile ? <><section className="card profile-card"><div className="profile-intro"><span className="profile-avatar">{profile.name?.slice(0, 1).toUpperCase()}</span><div><h2>{profile.name}</h2><span className="badge blue">{profile.designation || 'Employee'} · {profile.employeeId}</span></div></div><div className="profile-details"><div><span>Mobile</span><b>{profile.mobile}</b></div><div><span>Email</span><b>{profile.email || '—'}</b></div><div><span>Joined</span><b>{new Date(profile.joiningDate).toLocaleDateString()}</b></div></div></section>
      {profile.showPayRates && <section className="grid profile-pay"><article className="card pay-daily"><span className="metric-label">Salary per day</span><strong>{money(profile.dailySalaryPaise || 0)}</strong><span className="metric-note">Your current approved daily rate</span></article><article className="card pay-ot"><span className="metric-label">OT pay per hour</span><strong>{money(profile.otRatePaise || 0)} <small>/ hour</small></strong><span className="metric-note">Calculated as daily salary divided by 8</span></article></section>}</> : loading ? <section className="card" role="status">Loading your profile…</section> : <section className="card notice" role="alert">{profileError || 'Your profile could not be loaded.'}</section>}
    <form onSubmit={change} className="card password-card"><div><span className="eyebrow">ACCOUNT SECURITY</span><h2 className="section-title">Change password</h2></div><PasswordInput autoComplete="current-password" placeholder="Current password" value={current} onChange={e => setCurrent(e.target.value)} required /><PasswordInput autoComplete="new-password" placeholder="New password (12+ characters)" minLength={12} value={next} onChange={e => setNext(e.target.value)} required /><div className="password-actions"><button className="button">Update password</button></div></form>
  </div></section></main>;
}
