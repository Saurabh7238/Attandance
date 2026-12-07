'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PageNavigation } from '../../page-navigation';
import { notify } from '@/lib/toast';
import { companies, defaultCompanyId, isCompanyId, type CompanyId } from '@/lib/companies';

type ImportResult = {
  imported: number;
  skipped: number;
  credentials: { rowNumber: number; employeeId: string; name: string; password: string }[];
  errors: { row: number; error: string }[];
};

export default function ImportEmployees() {
  const [companyId, setCompanyId] = useState<CompanyId>(defaultCompanyId);
  const [sites, setSites] = useState<string[]>([]);
  const [siteName, setSiteName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    const stored = document.cookie.split(';').map(value => value.trim()).find(value => value.startsWith('rosterly-company='))?.slice('rosterly-company='.length);
    if (stored) {
      try {
        const decoded = decodeURIComponent(stored);
        if (isCompanyId(decoded)) setCompanyId(decoded);
      } catch {
        setCompanyId(defaultCompanyId);
      }
    }
  }, []);

  useEffect(() => {
    fetch(`/api/sites?companyId=${encodeURIComponent(companyId)}`)
      .then(async response => {
        if (!response.ok) throw new Error('Sites could not be loaded.');
        return response.json();
      })
      .then(data => {
        setSites(data.sites);
        setSiteName(current => data.sites.includes(current) ? current : data.sites[0] || '');
      })
      .catch(() => notify('Could not load sites for the selected company.', 'error'));
  }, [companyId]);

  function downloadTemplate() {
    const csv = 'name,mobile,email,designation,joiningDate,dailySalary\nAsha Patel,9876543210,asha@example.com,Operator,2026-01-15,800\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rosterly-employee-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importFile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !siteName) {
      notify('Choose a file and site before importing.', 'error');
      return;
    }
    setBusy(true);
    setResult(null);
    const formData = new FormData();
    formData.set('file', file);
    formData.set('siteName', siteName);
    try {
      const response = await fetch('/api/employees/import', { method: 'POST', body: formData });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Employees could not be imported.', 'error');
        if (data.errors) setResult(data);
        return;
      }
      setResult(data);
      notify(`${data.imported} employee${data.imported === 1 ? '' : 's'} imported successfully.`);
      setFile(null);
      event.currentTarget.reset();
    } catch {
      notify('Could not reach the server. Employees were not imported.', 'error');
    } finally {
      setBusy(false);
    }
  }

  function downloadCredentials() {
    if (!result) return;
    const lines = ['Employee ID,Name,Temporary password', ...result.credentials.map(item =>
      [item.employeeId, item.name, item.password].map(value => `"${value.replaceAll('"', '""')}"`).join(','),
    )];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rosterly-new-employee-credentials.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  const selectedCompany = companies.find(company => company.id === companyId)?.name || 'Selected company';

  return (
    <main className="content" style={{ maxWidth: 900 }}>
      <PageNavigation role="admin" active="/employees" />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="title">Import employees</h1><p className="eyebrow">Add multiple employees from a CSV or Excel file.</p></div>
        <Link href="/employees" className="button secondary">Back to employees</Link>
      </div>
      <form className="card grid gap-4" onSubmit={importFile}>
        <p className="eyebrow !m-0">Company: <b>{selectedCompany}</b>. Change the company using the company menu before importing.</p>
        <label className="metric-label">Site for imported employees
          <select className="input mt-2 block w-full" value={siteName} onChange={event => setSiteName(event.target.value)} required>
            {sites.map(site => <option key={site} value={site}>{site}</option>)}
          </select>
        </label>
        <div className="grid gap-2">
          <label className="metric-label" htmlFor="employee-import-file">CSV or Excel file (.csv, .xlsx)</label>
          <input id="employee-import-file" className="input w-full" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={event => setFile(event.target.files?.[0] || null)} required />
        </div>
        <div className="rounded-xl bg-violet-50 p-4 text-sm leading-6 text-violet-950">
          Required columns: <b>name, mobile, joiningDate, dailySalary</b>. Optional columns: email, designation. Enter joining dates as YYYY-MM-DD and daily salary in INR. OT pay per hour is calculated as daily salary divided by 8. Import up to 200 rows per file.
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="button secondary" onClick={downloadTemplate}>Download CSV template</button>
          <button className="button" disabled={busy || !file}>{busy ? 'Importing…' : 'Import employees'}</button>
        </div>
      </form>

      {result && (
        <section className="card mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="section-title !mb-1">Import result</h2><p className="eyebrow !m-0">{result.imported} imported · {result.skipped} skipped</p></div>
            {!!result.credentials.length && <button className="button secondary" onClick={downloadCredentials}>Download temporary credentials</button>}
          </div>
          {!!result.credentials.length && (
            <div className="table-wrap mt-4">
              <table className="table">
                <thead><tr><th>FILE ROW</th><th>EMPLOYEE</th><th>TEMPORARY PASSWORD</th></tr></thead>
                <tbody>{result.credentials.map(item => <tr key={item.employeeId}><td>{item.rowNumber}</td><td>{item.name} ({item.employeeId})</td><td><code>{item.password}</code></td></tr>)}</tbody>
              </table>
            </div>
          )}
          {!!result.errors.length && (
            <div className="mt-4 grid gap-2">
              <h3 className="font-bold text-rose-800">Rows to fix</h3>
              {result.errors.map(item => <p className="m-0 text-sm text-rose-700" key={item.row}>Row {item.row}: {item.error}</p>)}
            </div>
          )}
          {!!result.credentials.length && <p className="metric-note mt-3">Save these temporary passwords securely. They are shown only for this import.</p>}
        </section>
      )}
    </main>
  );
}
