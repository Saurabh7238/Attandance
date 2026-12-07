'use client';
import { useEffect, useState } from 'react';
import { PageNavigation } from '../page-navigation';
import { notify } from '@/lib/toast';
import { companies } from '@/lib/companies';

type RequestRow = {
  _id: string;
  companyId?: string;
  date: string;
  currentStatus: string;
  requestedStatus: string;
  reason: string;
  status: string;
  employee?: { employeeId?: string; name?: string; siteName?: string; companyId?: string };
};

export default function Corrections() {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const response = await fetch('/api/corrections', { cache: 'no-store' });
      if (!response.ok) {
        notify('Leave requests could not be loaded. Check your admin access.', 'error');
        return;
      }
      setRows(await response.json());
    } catch {
      notify('Could not reach the server. Leave requests were not loaded.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, []);

  async function decide(id: string, decision: 'Approved' | 'Rejected') {
    const note = decision === 'Rejected' ? prompt('Reason for rejecting this request?') || 'Please contact your administrator.' : '';
    try {
      const response = await fetch('/api/corrections', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision, reviewNote: note }),
      });
      const data = await response.json();
      if (!response.ok) {
        notify(data.error || 'Could not review this request.', 'error');
        return;
      }
      notify('Request reviewed.');
      await load();
    } catch {
      notify('Could not reach the server. The request was not changed.', 'error');
    }
  }

  return (
    <main className="content">
      <PageNavigation role="admin" active="/corrections" />
      <div className="flex flex-wrap items-center justify-between gap-3" style={{ margin: '14px 0 5px' }}>
        <h1 className="title">Leave and attendance requests</h1>
        <button className="button secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh requests'}
        </button>
      </div>
      <p className="eyebrow" style={{ marginBottom: 22 }}>Requests refresh automatically every 15 seconds. Unassigned employees&apos; requests are shown as Unassigned.</p>
      <section className="card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>EMPLOYEE</th><th>COMPANY</th><th>SITE</th><th>DATE</th><th>CURRENT</th><th>REQUESTED</th><th>REASON</th><th>STATUS</th><th>REVIEW</th></tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const companyId = row.companyId || row.employee?.companyId;
                const company = companies.find(item => item.id === companyId)?.name || 'Unassigned';
                return (
                  <tr key={row._id}>
                    <td>{row.employee?.name || 'Employee'} ({row.employee?.employeeId || '—'})</td>
                    <td>{company}</td>
                    <td>{row.employee?.siteName || 'Unassigned'}</td>
                    <td>{new Date(row.date).toLocaleDateString()}</td>
                    <td>{row.currentStatus}</td>
                    <td>{row.requestedStatus}</td>
                    <td>{row.reason}</td>
                    <td>{row.status}</td>
                    <td>{row.status === 'Pending' && <>
                      <button className="button" onClick={() => void decide(row._id, 'Approved')}>Approve</button>{' '}
                      <button className="button secondary" onClick={() => void decide(row._id, 'Rejected')}>Reject</button>
                    </>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <p style={{ padding: 25 }}>{loading ? 'Loading requests…' : 'No leave or attendance requests yet.'}</p>}
        </div>
      </section>
    </main>
  );
}
