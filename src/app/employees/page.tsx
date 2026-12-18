'use client';
import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Eye, Pencil, Trash2 } from 'lucide-react';
import { copyText } from '@/lib/copy-text';
import { notify } from '@/lib/toast';
import { companies } from '@/lib/companies';

type Rate = { _id: string; dailySalaryPaise: number; otRatePaise: number; effectiveFrom: string };
type Employee = {
  employeeId: string;
  name: string;
  mobile: string;
  joiningDate: string;
  dailySalaryPaise: number;
  otRatePaise: number;
  status: string;
  deletedAt?: string | null;
  companyId?: string;
  siteName?: string;
  assignments?: { companyId: string; siteName: string; effectiveFrom: string; effectiveTo?: string | null }[];
  designation?: string;
  email?: string;
  aadhaar?: string;
  bankAccountNumber?: string;
  bankAccountHolderName?: string;
  bankName?: string;
  bankBranch?: string;
  ifscCode?: string;
  rates?: Rate[];
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
const otherSite = '__other';

export default function Employees() {
  const [items, setItems] = useState<Employee[]>([]), [q, setQ] = useState(''), [status, setStatus] = useState('All');
  const [message, setMessage] = useState(''), [resetCredentials, setResetCredentials] = useState('');
  const [selected, setSelected] = useState<Employee | null>(null), [rates, setRates] = useState<Rate[]>([]);
  const [viewOnly, setViewOnly] = useState(false);
  const [rateId, setRateId] = useState(''), [daily, setDaily] = useState(''), [effectiveFrom, setEffectiveFrom] = useState(today());
  const [transferCompanyId, setTransferCompanyId] = useState(''), [transferSiteOptions, setTransferSiteOptions] = useState<string[]>([]), [transferSiteName, setTransferSiteName] = useState(''), [transferNewSite, setTransferNewSite] = useState(''), [transferDate, setTransferDate] = useState(today()), [transferDailySalary, setTransferDailySalary] = useState('');
  const [busy, setBusy] = useState(false);
  const [directoryFresh, setDirectoryFresh] = useState(false);
  async function load() { setDirectoryFresh(false); try { const r = await fetch(status === 'Deleted' ? '/api/employees?deleted=1' : '/api/employees'); if (r.ok) { setItems(await r.json()); setDirectoryFresh(true); setMessage(''); } else { setMessage('Sign in as an administrator to load employees.'); notify('Sign in as an administrator to load employees.', 'error'); } } catch { setMessage('Employee list could not be loaded.'); notify('Could not reach the server. Employee list was not loaded.', 'error'); } }
  useEffect(() => { load(); }, [status]);
  const rows = useMemo(() => items.filter(e => (status === 'All' || (status === 'Deleted' ? Boolean(e.deletedAt) : !e.deletedAt && e.status === status)) && `${e.name} ${e.employeeId} ${e.mobile}`.toLowerCase().includes(q.toLowerCase())), [items, status, q]);
  async function openEmployee(e: Employee, mode: 'view' | 'edit' = 'edit') {
    setViewOnly(mode === 'view');
    setSelected(e); setRateId(''); setDaily((e.dailySalaryPaise / 100).toFixed(2)); setEffectiveFrom(today());
    setTransferCompanyId(e.companyId || '');
    setTransferSiteName('');
    setTransferNewSite('');
    setTransferDate(today());
    setTransferDailySalary((e.dailySalaryPaise / 100).toFixed(2));
    setTransferSiteOptions([]);
    try {
      const r = await fetch(`/api/employees/${e.employeeId}/rates`);
      if (!r.ok) { notify('Salary history could not be loaded.', 'error'); setRates(e.rates || []); return; }
      setRates(await r.json());
    } catch {
      notify('Could not reach the server. Salary history was not loaded.', 'error');
      setRates(e.rates || []);
    }
  }
  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setBusy(true);
    const f = new FormData(event.currentTarget);
    try {
      const r = await fetch('/api/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: selected.employeeId,
          name: f.get('name'),
          mobile: f.get('mobile'),
          email: f.get('email'),
          aadhaar: f.get('aadhaar'),
          bankAccountNumber: f.get('bankAccountNumber'),
          bankAccountHolderName: f.get('bankAccountHolderName'),
          bankName: f.get('bankName'),
          bankBranch: f.get('bankBranch'),
          ifscCode: String(f.get('ifscCode') || '').toUpperCase(),
          designation: f.get('designation'),
          status: f.get('status'),
        }),
      });
      const data = await r.json();
      if (!r.ok) { notify(data.error || 'Employee update failed.', 'error'); return; }
      notify('Employee details saved.');
      setSelected(null);
      if (f.get('status') === 'Deleted') setStatus('Deleted');
      else await load();
    } catch {
      notify('Could not reach the server. Employee details were not saved.', 'error');
    } finally { setBusy(false); }
  }
  async function loadTransferSites(companyId: string) {
    setTransferCompanyId(companyId);
    setTransferSiteName('');
    setTransferNewSite('');
    if (!companyId) {
      setTransferSiteOptions([]);
      return;
    }
    try {
      const response = await fetch(`/api/sites?companyId=${encodeURIComponent(companyId)}`);
      if (!response.ok) throw new Error('Site list could not be loaded.');
      setTransferSiteOptions((await response.json()).sites);
    } catch {
      notify('Site list could not be loaded.', 'error');
      setTransferSiteOptions([]);
    }
  }
  async function transferEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    try {
      let siteName = transferSiteName;
      if (transferSiteName === otherSite) {
        const response = await fetch('/api/sites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ companyId: transferCompanyId, name: transferNewSite }),
        });
        const siteData = await response.json();
        if (!response.ok) {
          notify(siteData.error || 'Site could not be added.', 'error');
          return;
        }
        siteName = siteData.siteName;
      }
      const response = await fetch(`/api/employees/${selected.employeeId}/transfer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId: transferCompanyId,
          siteName,
          effectiveFrom: transferDate,
          dailySalaryPaise: Math.round(Number(transferDailySalary) * 100),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Employee transfer failed.', 'error');
        return;
      }
      notify('Employee transferred. Company, site, and salary apply from the effective date.');
      setSelected(null);
      await load();
    } catch {
      notify('Could not reach the server. Employee was not transferred.', 'error');
    } finally {
      setBusy(false);
    }
  }
  async function saveRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return; setBusy(true);
    const url = `/api/employees/${selected.employeeId}/rates${rateId ? `?rateId=${encodeURIComponent(rateId)}` : ''}`;
    try {
      const r = await fetch(url, { method: rateId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dailySalaryPaise: Math.round(Number(daily) * 100), effectiveFrom }) });
      const data = await r.json();
      if (!r.ok) { notify(data.error || 'Salary rate could not be saved.', 'error'); return; }
      setRates(data.rates); setRateId(''); setDaily((data.rates.slice().sort((a: Rate, b: Rate) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime())[0].dailySalaryPaise / 100).toFixed(2));
      setEffectiveFrom(today()); notify('Salary rate saved.'); await load();
    } catch {
      notify('Could not reach the server. The salary rate was not saved.', 'error');
    } finally { setBusy(false); }
  }
  function editRate(rate: Rate) { setRateId(rate._id); setDaily((rate.dailySalaryPaise / 100).toFixed(2)); setEffectiveFrom(new Date(rate.effectiveFrom).toISOString().slice(0, 10)); }
  async function deleteRate(rate: Rate) {
    if (!selected || !confirm(`Delete the salary rate effective ${new Date(rate.effectiveFrom).toLocaleDateString()}?`)) return;
    try {
      const r = await fetch(`/api/employees/${selected.employeeId}/rates?rateId=${encodeURIComponent(rate._id)}`, { method: 'DELETE' }); const data = await r.json();
      if (!r.ok) { notify(data.error || 'Salary rate could not be deleted.', 'error'); return; }
      setRates(data.rates); notify('Salary rate deleted.'); await load();
    } catch {
      notify('Could not reach the server. The salary rate was not deleted.', 'error');
    }
  }
  async function deleteEmployee(employeeId: string) {
    if (!confirm(`Mark ${employeeId} as deleted? Their attendance and payroll history will be kept and visible in the Deleted filter.`)) return;
    try {
      const response = await fetch('/api/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeId, status: 'Deleted' }),
      });
      const data = await response.json();
      if (!response.ok) { notify(data.error || 'Employee could not be marked deleted.', 'error'); return; }
      notify('Employee marked deleted. Their records were kept.');
      setStatus('Deleted');
    } catch {
      notify('Could not reach the server. Employee status was not changed.', 'error');
    }
  }
  async function reset(employeeId: string) { if (!confirm(`Reset the password for ${employeeId}?`)) return; try { const r = await fetch(`/api/employees/${employeeId}/reset-password`, { method: 'POST' }); const d = await r.json(); if (!r.ok) { notify(d.error || 'Password reset failed.', 'error'); return; } const credentials = `${d.employeeId} / ${d.password}`; setResetCredentials(credentials); try { await copyText(credentials); notify('New credentials copied. They are also shown below.'); } catch { notify('Clipboard is unavailable. Copy the new credentials shown below.', 'error'); } } catch { notify('Could not reach the server. The password was not reset.', 'error'); } }
  async function copyReset() { try { await copyText(resetCredentials); notify('Credentials copied.'); } catch { notify('Clipboard is unavailable. Select the credentials below and copy them manually.', 'error'); } }

  return <main className="shell"><aside className="sidebar"><div className="brand"><span className="brand-mark">R</span> Register</div><nav className="nav"><Link href="/dashboard">Dashboard</Link><Link className="active" href="/employees">Employees</Link><Link href="/attendance">Attendance</Link><Link href="/payroll">Payroll</Link><Link href="/reports">Reports</Link><Link href="/corrections">Corrections</Link><Link href="/audit">Audit history</Link><Link href="/settings">Settings</Link><Link href="/backups">Backups</Link></nav></aside>
    <section className="main"><header className="topbar"><span className="eyebrow">WORKFORCE / EMPLOYEES</span><Link href="/dashboard" className="button secondary">Dashboard</Link></header><div className="content">
      <div className="employee-heading"><div><span className="eyebrow">TEAM MANAGEMENT</span><h1 className="title">Employee directory</h1><p className="eyebrow">Manage employee details and dated pay rates.</p></div><div className="action-list"><Link className="button secondary" href="/employees/import">Import employees</Link><Link className="button" href="/employees/new">＋ Add employee</Link></div></div>
      <div className="toolbar"><input className="input" placeholder="Search name or employee ID" value={q} onChange={e => setQ(e.target.value)} /><select className="input" value={status} onChange={e => setStatus(e.target.value)}><option>All</option><option>Active</option><option>Inactive</option><option>Deleted</option></select><a className="button secondary" href="/api/employees/details-pdf">Download all employee details (PDF)</a><a className="button secondary" href="/api/employees/details-xlsx">Download all employee details (Excel)</a></div>
      {resetCredentials && <section className="card credentials-card"><b>New employee credentials</b><p><code>{resetCredentials}</code></p><button className="button secondary" onClick={copyReset}>Copy credentials</button></section>}
      <div className="card"><div className="table-wrap"><table className="table"><thead><tr><th>EMPLOYEE</th><th>COMPANY</th><th>SITE</th><th>MOBILE</th><th>JOINED</th><th>DAILY RATE</th><th>OT RATE (DAILY / 8)</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{rows.map(e => <tr key={e.employeeId}><td><b>{e.name}</b><br /><span className="eyebrow">{e.employeeId}{e.designation ? ` · ${e.designation}` : ''}</span></td><td>{companies.find(company => company.id === e.companyId)?.name || <span className="badge amber">Unassigned</span>}</td><td>{e.siteName || <span className="badge amber">Unassigned</span>}</td><td>{e.mobile}</td><td>{new Date(e.joiningDate).toLocaleDateString()}</td><td><span className="salary-chip">{inr(e.dailySalaryPaise)}<small> / day</small></span></td><td>{inr(Math.round(e.dailySalaryPaise / 8))}<small> / hour</small></td><td><span className={`badge ${e.deletedAt ? 'rose' : e.status === 'Active' ? 'green' : 'rose'}`}>{e.deletedAt ? 'Deleted' : e.status}</span></td><td><div className="action-list employee-row-actions"><button className="icon-button view" type="button" onClick={() => openEmployee(e, 'view')} disabled={!directoryFresh} aria-label={`View details for ${e.name}`} title="View details"><Eye size={17} aria-hidden="true" /></button>{!e.deletedAt && <><button className="icon-button edit" type="button" onClick={() => openEmployee(e)} disabled={!directoryFresh} aria-label={`Edit ${e.name}`} title="Edit employee"><Pencil size={17} aria-hidden="true" /></button><button className="button secondary employee-reset-action" onClick={() => reset(e.employeeId)} disabled={!directoryFresh}>Reset password</button></>}<button className="icon-button delete" type="button" onClick={() => deleteEmployee(e.employeeId)} disabled={!directoryFresh} aria-label={`Delete ${e.name} permanently`} title="Delete permanently"><Trash2 size={17} aria-hidden="true" /></button></div></td></tr>)}</tbody></table>{!rows.length && <p style={{ padding: 28, textAlign: 'center', color: '#738099' }}>{message || 'No employees match this filter.'}</p>}</div></div>
      {selected && viewOnly && <section className="employee-print-sheet">
        <h1>Employee details</h1>
        <h2>{selected.name}</h2>
        <section><h3>Personal details</h3><dl>
          <div><dt>Employee ID</dt><dd>{selected.employeeId}</dd></div>
          <div><dt>Mobile</dt><dd>{selected.mobile || '-'}</dd></div>
          <div><dt>Email</dt><dd>{selected.email || '-'}</dd></div>
          <div><dt>Aadhaar number</dt><dd>{selected.aadhaar || '-'}</dd></div>
          <div><dt>Designation</dt><dd>{selected.designation || '-'}</dd></div>
          <div><dt>Joined</dt><dd>{new Date(selected.joiningDate).toLocaleDateString()}</dd></div>
          <div><dt>Status</dt><dd>{selected.deletedAt ? 'Deleted' : selected.status}</dd></div>
        </dl></section>
        <section><h3>Bank details</h3><dl>
          <div><dt>Account number</dt><dd>{selected.bankAccountNumber || '-'}</dd></div>
          <div><dt>Account holder</dt><dd>{selected.bankAccountHolderName || '-'}</dd></div>
          <div><dt>Bank</dt><dd>{selected.bankName || '-'}</dd></div>
          <div><dt>Branch</dt><dd>{selected.bankBranch || '-'}</dd></div>
          <div><dt>IFSC code</dt><dd>{selected.ifscCode || '-'}</dd></div>
        </dl></section>
      </section>}
      {selected && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setSelected(null); }}><section className="salary-modal" role="dialog" aria-modal="true" aria-labelledby="employee-modal-title"><div className="modal-head"><div><span className="eyebrow">{selected.employeeId}</span><h2 id="employee-modal-title" className="section-title">{viewOnly ? 'Personal & bank details' : 'Employee & salary settings'}</h2></div><div className="action-list">{viewOnly && <button className="button" type="button" onClick={() => window.print()}>Print details</button>}<button className="button secondary" onClick={() => setSelected(null)}>Close</button></div></div>
        {viewOnly ? <div className="employee-details-view">
          <section className="details-section"><span className="eyebrow">PERSONAL DETAILS</span><h3>{selected.name}</h3><div className="details-grid"><div><span>Employee ID</span><b>{selected.employeeId}</b></div><div><span>Mobile</span><b>{selected.mobile || '—'}</b></div><div><span>Email</span><b>{selected.email || '—'}</b></div><div><span>Aadhar number</span><b>{selected.aadhaar || '—'}</b></div><div><span>Designation</span><b>{selected.designation || '—'}</b></div><div><span>Joined</span><b>{new Date(selected.joiningDate).toLocaleDateString()}</b></div><div><span>Status</span><b>{selected.deletedAt ? 'Deleted' : selected.status}</b></div></div></section>
          <section className="details-section"><span className="eyebrow">BANK DETAILS</span><div className="details-grid"><div><span>Account number</span><b>{selected.bankAccountNumber || '—'}</b></div><div><span>Account holder name</span><b>{selected.bankAccountHolderName || '—'}</b></div><div><span>Bank name</span><b>{selected.bankName || '—'}</b></div><div><span>Branch</span><b>{selected.bankBranch || '—'}</b></div><div><span>IFSC code</span><b>{selected.ifscCode || '—'}</b></div></div></section>
          <section className="details-section"><span className="eyebrow">ASSIGNMENT HISTORY</span>{(selected.assignments || []).slice().sort((left, right) => new Date(right.effectiveFrom).getTime() - new Date(left.effectiveFrom).getTime()).map((assignment, index) => <div className="row" key={`${assignment.companyId}-${assignment.effectiveFrom}-${index}`}><span><b>{companies.find(company => company.id === assignment.companyId)?.name || assignment.companyId}</b><small className="block eyebrow">{assignment.siteName}</small></span><span>{new Date(assignment.effectiveFrom).toLocaleDateString()} – {assignment.effectiveTo ? new Date(assignment.effectiveTo).toLocaleDateString() : 'Current'}</span></div>)}{!selected.assignments?.length && <div className="details-grid"><div><span>Company</span><b>{companies.find(company => company.id === selected.companyId)?.name || 'Unassigned'}</b></div><div><span>Site</span><b>{selected.siteName || 'Unassigned'}</b></div></div>}</section>
          <section className="details-section"><span className="eyebrow">PAY & SALARY DETAILS</span><div className="details-grid"><div><span>Daily salary</span><b>{inr(selected.dailySalaryPaise)}</b></div><div><span>OT per hour</span><b>{inr(selected.otRatePaise)}</b></div></div>{rates.length > 0 && <div className="salary-history-view">{rates.map(rate => <div key={rate._id}><span>Effective {new Date(rate.effectiveFrom).toLocaleDateString()}</span><b>{inr(rate.dailySalaryPaise)} / day · {inr(rate.otRatePaise)} / hour</b></div>)}</div>}</section>
        </div> : <>
        <form className="modal-form" onSubmit={saveProfile}>
          <h3 className="section-title" style={{ gridColumn: '1/-1', margin: '8px 0 0' }}>Personal details</h3>
          <label className="metric-label">Full name<input className="input" name="name" defaultValue={selected.name} required /></label>
          <label className="metric-label">Mobile<input className="input" name="mobile" defaultValue={selected.mobile} required /></label>
          <label className="metric-label">Email<input className="input" name="email" type="email" defaultValue={selected.email || ''} /></label>
          <label className="metric-label">Aadhar number<input className="input" name="aadhaar" inputMode="numeric" pattern="[0-9]{12}" defaultValue={selected.aadhaar || ''} maxLength={12} placeholder="12 digits" /></label>
          <label className="metric-label">Designation<input className="input" name="designation" defaultValue={selected.designation || ''} /></label>
          <label className="metric-label">Status<select className="input" name="status" defaultValue={selected.status}><option value="Active">Active</option><option value="Inactive">Inactive</option><option value="Deleted">Deleted</option></select></label>
          <h3 className="section-title" style={{ gridColumn: '1/-1', margin: '8px 0 0' }}>Bank details</h3>
          <label className="metric-label">Account number<input className="input" name="bankAccountNumber" inputMode="numeric" pattern="[0-9]{6,18}" defaultValue={selected.bankAccountNumber || ''} minLength={6} maxLength={18} /></label>
          <label className="metric-label">Account holder name<input className="input" name="bankAccountHolderName" defaultValue={selected.bankAccountHolderName || ''} maxLength={120} /></label>
          <label className="metric-label">Bank name<input className="input" name="bankName" defaultValue={selected.bankName || ''} maxLength={120} /></label>
          <label className="metric-label">Branch<input className="input" name="bankBranch" defaultValue={selected.bankBranch || ''} maxLength={120} /></label>
          <label className="metric-label">IFSC code<input className="input" name="ifscCode" pattern="[A-Z]{4}0[A-Z0-9]{6}" defaultValue={selected.ifscCode || ''} onInput={event => { event.currentTarget.value = event.currentTarget.value.toUpperCase(); }} minLength={11} maxLength={11} placeholder="11 characters" /></label>
          <h3 className="section-title" style={{ gridColumn: '1/-1', margin: '8px 0 0' }}>Current assignment</h3>
          <p className="metric-note" style={{ gridColumn: '1/-1' }}>Company and site changes must use the dated transfer form below so existing attendance and payroll keep their original assignment.</p>
          <div className="metric-label">Company <b>{companies.find(company => company.id === selected.companyId)?.name || 'Unassigned'}</b></div>
          <div className="metric-label">Site <b>{selected.siteName || 'Unassigned'}</b></div>
          <button className="button" disabled={busy}>Save employee details</button>
        </form>
        <div className="rate-panel"><div className="rate-panel-title"><div><span className="eyebrow">PAY HISTORY</span><h3 className="section-title">Salary rates</h3></div><span className="badge blue">{rates.length} records</span></div><div className="rate-history">{rates.map(rate => <div className="rate-item" key={rate._id}><div><b>{inr(rate.dailySalaryPaise)} <small>/ day</small></b><span>{inr(Math.round(rate.dailySalaryPaise / 8))} / OT hour (daily / 8)</span></div><div><span className="eyebrow">Effective {new Date(rate.effectiveFrom).toLocaleDateString()}</span><div className="action-list"><button className="button tiny secondary" type="button" onClick={() => editRate(rate)}>Edit</button><button className="button tiny danger" type="button" onClick={() => deleteRate(rate)}>Delete</button></div></div></div>)}{!rates.length && <p className="eyebrow">No salary history found.</p>}</div></div>
        <form className="rate-form" onSubmit={saveRate}><h4>{rateId ? 'Update salary rate' : 'Add a salary rate'}</h4><label className="metric-label">Daily salary (INR)<input className="input" type="number" min="0" step=".01" value={daily} onChange={e => setDaily(e.target.value)} required /></label><p className="metric-note">OT pay per hour is daily salary divided by 8.</p><label className="metric-label">Effective from<input className="input" type="date" value={effectiveFrom} onChange={e => setEffectiveFrom(e.target.value)} required /></label><div className="action-list"><button className="button" disabled={busy}>{rateId ? 'Save rate changes' : 'Add salary rate'}</button>{rateId && <button className="button secondary" type="button" onClick={() => { setRateId(''); setEffectiveFrom(today()); }}>Cancel edit</button>}</div></form>
        <form className="rate-form" onSubmit={transferEmployee}>
          <h4>Transfer employee and set new salary</h4>
          <p className="metric-note">The current assignment ends the day before the effective date. The new company, site, and daily salary apply from that date. Employee ID and login stay the same.</p>
          <label className="metric-label">New company<select className="input" value={transferCompanyId} onChange={event => void loadTransferSites(event.target.value)} required><option value="">Choose company</option>{companies.map(company=><option key={company.id} value={company.id}>{company.name}</option>)}</select></label>
          <label className="metric-label">New site<select className="input" value={transferSiteName} onChange={event => setTransferSiteName(event.target.value)} required disabled={!transferCompanyId}><option value="">Choose site</option>{transferSiteOptions.map(site=><option key={site} value={site}>{site}</option>)}<option value={otherSite}>Other — add a site</option></select></label>
          {transferSiteName === otherSite && <label className="metric-label">New site name<input className="input" value={transferNewSite} onChange={event => setTransferNewSite(event.target.value)} required maxLength={100} /></label>}
          <label className="metric-label">Effective from<input className="input" type="date" value={transferDate} onChange={event => setTransferDate(event.target.value)} required /></label>
          <label className="metric-label">New daily salary (INR)<input className="input" type="number" min="0" step=".01" value={transferDailySalary} onChange={event => setTransferDailySalary(event.target.value)} required /></label>
          <div className="action-list"><button className="button" disabled={busy || !transferSiteName || transferSiteName === otherSite && !transferNewSite}>Transfer and save salary</button></div>
        </form>
        </>}
      </section></div>}
    </div></section></main>;
}
