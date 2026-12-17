'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { notify } from '@/lib/toast';
import { capitalizeWords } from '@/lib/text-format';
import { PasswordInput } from '../password-input';

type Profile = {
  employeeId: string;
  name: string;
  mobile: string;
  email?: string;
  aadhaar?: string;
  bankAccountNumber?: string;
  bankAccountHolderName?: string;
  bankName?: string;
  bankBranch?: string;
  ifscCode?: string;
  designation?: string;
  joiningDate: string;
  companyName: string;
  siteName: string;
  showPayRates: boolean;
  showSalarySlips: boolean;
  profileUpdatesOpen: boolean;
  dailySalaryPaise?: number;
  otRatePaise?: number;
};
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
  async function updateDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;
    const form = new FormData(event.currentTarget);
    const details = {
      name: String(form.get('name') || ''),
      mobile: String(form.get('mobile') || ''),
      email: String(form.get('email') || ''),
      aadhaar: String(form.get('aadhaar') || ''),
      bankAccountNumber: String(form.get('bankAccountNumber') || ''),
      bankAccountHolderName: String(form.get('bankAccountHolderName') || ''),
      bankName: capitalizeWords(String(form.get('bankName') || '')),
      bankBranch: String(form.get('bankBranch') || ''),
      ifscCode: String(form.get('ifscCode') || '').toUpperCase(),
    };
    try {
      const response = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(details),
      });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Personal details could not be updated.', 'error');
        return;
      }
      setProfile(current => current ? { ...current, ...details } : current);
      notify('Personal and bank details updated.');
    } catch {
      notify('Could not reach the server. Your details were not updated.', 'error');
    }
  }
  return <main className="shell"><aside className="sidebar"><div className="brand"><span className="brand-mark">R</span> Register</div><nav className="nav"><Link href="/my-attendance">My attendance</Link><Link href="/my-overtime">My overtime</Link><Link href="/my-reports">My reports</Link><Link href="/my-salary-slips">My salary slips</Link><Link className="active" href="/my-profile">My profile</Link></nav></aside><section className="main"><header className="topbar"><span className="eyebrow">MY WORKSPACE / PROFILE</span><Link href="/my-attendance" className="button secondary">My attendance</Link></header><div className="content" style={{ maxWidth: 1050 }}>
    <span className="eyebrow">ACCOUNT DETAILS</span><h1 className="title">My profile</h1><p className="eyebrow">Your personal and current pay information.</p>
    {profile ? <><section className="card profile-card"><div className="profile-intro"><span className="profile-avatar">{profile.name?.slice(0, 1).toUpperCase()}</span><div><h2>{profile.name}</h2><span className="badge blue">{profile.designation || 'Employee'} · {profile.employeeId}</span></div></div><div className="profile-details"><div><span>Current company</span><b>{profile.companyName || '—'}</b></div><div><span>Assigned site</span><b>{profile.siteName || 'Unassigned'}</b></div><div><span>Mobile</span><b>{profile.mobile}</b></div><div><span>Email</span><b>{profile.email || '—'}</b></div><div><span>Aadhar number</span><b>{profile.aadhaar || '—'}</b></div><div><span>Bank account</span><b>{profile.bankAccountNumber || '—'}</b></div><div><span>Account holder</span><b>{profile.bankAccountHolderName || '—'}</b></div><div><span>Bank / branch</span><b>{profile.bankName && profile.bankBranch ? `${profile.bankName} · ${profile.bankBranch}` : profile.bankName || profile.bankBranch || '—'}</b></div><div><span>IFSC code</span><b>{profile.ifscCode || '—'}</b></div><div><span>Joined</span><b>{new Date(profile.joiningDate).toLocaleDateString()}</b></div></div></section>
      {profile.showPayRates && <section className="grid profile-pay"><article className="card pay-daily"><span className="metric-label">Salary per day</span><strong>{money(profile.dailySalaryPaise || 0)}</strong><span className="metric-note">Your current approved daily rate</span></article><article className="card pay-ot"><span className="metric-label">OT pay per hour</span><strong>{money(profile.otRatePaise || 0)} <small>/ hour</small></strong><span className="metric-note">Calculated as daily salary divided by 8</span></article></section>}</> : loading ? <section className="card" role="status">Loading your profile…</section> : <section className="card notice" role="alert">{profileError || 'Your profile could not be loaded.'}</section>}
    {profile && <form onSubmit={updateDetails} className="card details-card"><div><span className="eyebrow">PERSONAL & BANK DETAILS</span><h2 className="section-title">Update your information</h2><p className={`metric-note ${profile.profileUpdatesOpen ? '' : 'text-rose-700'}`}>{profile.profileUpdatesOpen ? 'These details are visible to the administrator.' : 'The correction window is closed. Contact your administrator to update these details.'}</p></div><fieldset disabled={!profile.profileUpdatesOpen} className="details-grid"><label className="metric-label">Full name<input className="input" name="name" defaultValue={profile.name} required maxLength={120} /></label><label className="metric-label">Mobile number<input className="input" name="mobile" type="tel" defaultValue={profile.mobile} required minLength={7} maxLength={20} /></label><label className="metric-label">Email<input className="input" name="email" type="email" defaultValue={profile.email || ''} required maxLength={254} /></label><label className="metric-label">Aadhar number<input className="input" name="aadhaar" inputMode="numeric" pattern="[0-9]{12}" defaultValue={profile.aadhaar || ''} required maxLength={12} placeholder="12 digits" /></label><label className="metric-label">Bank account number<input className="input" name="bankAccountNumber" inputMode="numeric" pattern="[0-9]{6,18}" defaultValue={profile.bankAccountNumber || ''} required minLength={6} maxLength={18} /></label><label className="metric-label">Account holder name<input className="input" name="bankAccountHolderName" defaultValue={profile.bankAccountHolderName || ''} required maxLength={120} /></label><label className="metric-label">Bank name<input className="input" name="bankName" defaultValue={profile.bankName || ''} required maxLength={120} /></label><label className="metric-label">Branch<input className="input" name="bankBranch" defaultValue={profile.bankBranch || ''} required maxLength={120} /></label><label className="metric-label">IFSC code<input className="input" name="ifscCode" pattern="[A-Z]{4}0[A-Z0-9]{6}" defaultValue={profile.ifscCode || ''} onInput={event => { event.currentTarget.value = event.currentTarget.value.toUpperCase(); }} required minLength={11} maxLength={11} placeholder="11 characters" /></label></fieldset><div className="password-actions"><button className="button" disabled={!profile.profileUpdatesOpen}>Save personal & bank details</button></div></form>}
    <form onSubmit={change} className="card password-card"><div><span className="eyebrow">ACCOUNT SECURITY</span><h2 className="section-title">Change password</h2></div><PasswordInput autoComplete="current-password" placeholder="Current password" value={current} onChange={e => setCurrent(e.target.value)} required /><PasswordInput autoComplete="new-password" inputMode="numeric" pattern="[0-9]{6,14}" placeholder="New password (6–14 digits)" minLength={6} maxLength={14} value={next} onChange={e => setNext(e.target.value)} required /><div className="password-actions"><button className="button">Update password</button></div></form>
  </div></section></main>;
}
