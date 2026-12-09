'use client';
import { FormEvent, useEffect, useState } from 'react';
import { copyText } from '@/lib/copy-text';
import { PageNavigation } from '../../page-navigation';
import { notify } from '@/lib/toast';
import { companies } from '@/lib/companies';

const otherSite = '__other';

export default function NewEmployee() {
  const [result, setResult] = useState<any>(null);
  const [companyId, setCompanyId] = useState('');
  const [sites, setSites] = useState<string[]>([]);
  const [sitesLoading, setSitesLoading] = useState(false);
  const [siteSelection, setSiteSelection] = useState('');
  const [newSiteName, setNewSiteName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!companyId) {
      setSites([]);
      return;
    }
    const controller = new AbortController();
    setSitesLoading(true);
    setSites([]);
    setSiteSelection('');
    fetch(`/api/sites?companyId=${encodeURIComponent(companyId)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Sites could not be loaded.');
        const data = await response.json();
        setSites(data.sites);
      })
      .catch(() => {
        if (!controller.signal.aborted) notify('Could not load sites for this company.', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setSitesLoading(false);
      });
    return () => controller.abort();
  }, [companyId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      let siteName = siteSelection;
      if (siteSelection === otherSite) {
        const name = newSiteName.trim();
        if (!name) {
          notify('Enter the new site name.', 'error');
          return;
        }
        try {
          const response = await fetch('/api/sites', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ companyId, name }),
          });
          const data = await response.json();
          if (!response.ok) {
            notify(data.error || 'The site could not be added.', 'error');
            return;
          }
          siteName = data.siteName;
          setSites(data.sites);
          setSiteSelection(siteName);
          setNewSiteName('');
        } catch {
          notify('Could not reach the server. The site was not added.', 'error');
          return;
        }
      }
      const body = {
        name: form.get('name'),
        mobile: form.get('mobile'),
        email: form.get('email'),
        designation: form.get('designation'),
        companyId,
        siteName,
        joiningDate: form.get('joiningDate'),
        dailySalaryPaise: Math.round(Number(form.get('dailySalary')) * 100),
      };
      try {
        const response = await fetch('/api/employees', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await response.json();
        if (!response.ok) notify(data.error || 'Unable to create employee.', 'error');
        else {
          setResult(data.credentials);
          notify('Employee created. Share the temporary password securely.');
        }
      } catch {
        notify('Could not reach the server. Check your connection and try again.', 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  async function copyCredentials() {
    const text = `${result.employeeId} / ${result.password}`;
    try {
      await copyText(text);
      notify('Credentials copied. Share them securely with the employee.');
    } catch {
      notify('Copy is unavailable here. Select the credentials above and copy them manually.', 'error');
    }
  }

  return (
    <main className="content" style={{ maxWidth: 760 }}>
      <PageNavigation role="admin" active="/employees" />
      <h1 className="title" style={{ margin: '15px 0 24px' }}>Add employee</h1>
      {result ? (
        <section className="card">
          <h2 className="section-title">Employee created</h2>
          <p>Share these credentials with the employee now. The password is shown once.</p>
          <p><b>{result.employeeId}</b><span> / </span><code>{result.password}</code></p>
          <button className="button" onClick={copyCredentials}>Copy credentials</button>
        </section>
      ) : (
        <form className="card" onSubmit={submit} aria-busy={busy} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 15 }}>
          {[
            ['name', 'Full name', 'text'],
            ['mobile', 'Mobile number', 'tel'],
            ['email', 'Email (optional)', 'email'],
            ['designation', 'Designation (optional)', 'text'],
            ['joiningDate', 'Joining date', 'date'],
            ['dailySalary', 'Daily salary (INR)', 'number'],
          ].map(([name, label, type]) => (
            <label className="metric-label" key={name}>
              {label}
              <input
                className="input"
                name={name}
                type={type}
                required={!['email', 'designation'].includes(name)}
                disabled={busy}
                min={type === 'number' ? 0 : undefined}
                step={type === 'number' ? '.01' : undefined}
                style={{ display: 'block', width: '100%', marginTop: 7 }}
              />
            </label>
          ))}
          <p className="metric-note" style={{ gridColumn: '1 / -1', margin: 0 }}>OT pay per hour is calculated automatically as daily salary divided by 8.</p>
          <label className="metric-label">
            Company
            <select
              className="input"
              name="companyId"
              value={companyId}
              disabled={busy}
              onChange={event => {
                setCompanyId(event.target.value);
                setSiteSelection('');
                setNewSiteName('');
                setSites([]);
                setSitesLoading(true);
              }}
              required
              style={{ display: 'block', width: '100%', marginTop: 7 }}
            >
              <option value="" disabled>Choose company</option>
              {companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
            </select>
          </label>
          <label className="metric-label">
            Site
            <select
              className="input"
              value={siteSelection}
              onChange={event => setSiteSelection(event.target.value)}
              required
              disabled={!companyId || sitesLoading || busy}
              style={{ display: 'block', width: '100%', marginTop: 7 }}
            >
              <option value="" disabled>{sitesLoading ? 'Loading sites…' : 'Choose site'}</option>
              {sites.map(site => <option key={site} value={site}>{site}</option>)}
              <option value={otherSite}>Other — add a site</option>
            </select>
          </label>
          {siteSelection === otherSite && (
            <label className="metric-label" style={{ gridColumn: '1 / -1' }}>
              New site name
              <input
                className="input"
                value={newSiteName}
                disabled={busy}
                onChange={event => setNewSiteName(event.target.value)}
                required
                maxLength={100}
                style={{ display: 'block', width: '100%', marginTop: 7 }}
              />
            </label>
          )}
          <div style={{ gridColumn: '1/-1', display: 'flex', gap: 12, alignItems: 'center' }}>
            <button className="button" disabled={busy || sitesLoading}>
              {busy ? 'Creating employee…' : 'Create employee'}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
