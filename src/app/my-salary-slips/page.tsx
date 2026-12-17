'use client';

import { useEffect, useState } from 'react';
import { PageNavigation } from '../page-navigation';

type SalarySlip = {
  month: string;
  status: string;
  finalizedAt: string;
  totalPaise: number;
};

export default function MySalarySlips() {
  const [employeeId, setEmployeeId] = useState('');
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [slips, setSlips] = useState<SalarySlip[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/my-salary-slips', { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error((await response.json()).error || 'Salary slips could not be loaded.');
        return response.json();
      })
      .then(data => {
        setAllowed(data.allowed);
        setEmployeeId(data.employeeId || '');
        setSlips(data.slips || []);
      })
      .catch((reason: Error) => setError(reason.message))
  }, []);

  return (
    <main className="content">
      <PageNavigation role="employee" active="/my-salary-slips" />
      <h1 className="title">My salary slips</h1>
      <p className="eyebrow">View finalized salary slips approved by your administrator.</p>

      {allowed === null && <section className="card" role="status">Loading salary slips…</section>}
      {error && <section className="card notice" role="alert">{error}</section>}
      {allowed === false && <section className="card">Salary slips are not currently enabled for your account.</section>}
      {allowed && !slips.length && <section className="card">No finalized salary slips are available.</section>}
      {allowed && slips.length > 0 && (
        <section className="card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>PAY PERIOD</th><th>STATUS</th><th>FINALIZED</th><th>ACTION</th></tr>
              </thead>
              <tbody>
                {slips.map(slip => (
                  <tr key={slip.month}>
                    <td>{new Date(`${slip.month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</td>
                    <td><span className={`badge ${slip.status === 'Paid' ? 'green' : slip.status === 'Partially Paid' ? 'amber' : ''}`}>{slip.status}</span></td>
                    <td>{new Date(slip.finalizedAt).toLocaleDateString()}</td>
                    <td>
                      <a
                        className="button secondary"
                        href={`/api/reports/pdf?kind=payroll&month=${slip.month}&employeeId=${encodeURIComponent(employeeId)}&slip=1`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        View slip
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
