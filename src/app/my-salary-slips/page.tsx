'use client';

import { useEffect, useState } from 'react';
import { PageNavigation } from '../page-navigation';
import { companies } from '@/lib/companies';

type SalarySlip = {
  month: string;
  companyId: string;
  status: string;
  finalizedAt: string;
  totalPaise: number;
};

export default function MySalarySlips() {
  const [employeeId, setEmployeeId] = useState('');
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [slips, setSlips] = useState<SalarySlip[]>([]);
  const [selectedKey, setSelectedKey] = useState('');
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
        setSelectedKey(data.slips?.[0] ? `${data.slips[0].month}:${data.slips[0].companyId}` : '');
      })
      .catch((reason: Error) => setError(reason.message))
  }, []);

  const selectedSlip = slips.find(slip => `${slip.month}:${slip.companyId}` === selectedKey);
  const formatMonth = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const formatMoney = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <main className="content salary-slip-page">
      <PageNavigation role="employee" active="/my-salary-slips" />
      <h1 className="title">My salary slips</h1>
      <p className="eyebrow">Finalized payroll approved by your administrator.</p>

      {allowed === null && <section className="card" role="status">Loading salary slips…</section>}
      {error && <section className="card notice" role="alert">{error}</section>}
      {allowed === false && <section className="card">Salary slips are not currently enabled for your account.</section>}
      {allowed && !slips.length && <section className="card">No finalized salary slips are available.</section>}
      {allowed && slips.length > 0 && selectedSlip && (
        <section className="card salary-slip-summary" aria-label={`Salary slip for ${formatMonth(selectedSlip.month)}`}>
          <label className="metric-label" htmlFor="salary-slip-month">Pay period</label>
          <select
            className="input salary-slip-month"
            id="salary-slip-month"
            value={selectedKey}
            onChange={event => setSelectedKey(event.target.value)}
          >
            {slips.map(slip => <option key={`${slip.month}:${slip.companyId}`} value={`${slip.month}:${slip.companyId}`}>{formatMonth(slip.month)} · {companies.find(company => company.id === slip.companyId)?.name || slip.companyId}</option>)}
          </select>
          <div className="salary-slip-total">
            <span className="metric-label">Finalized salary after advances and deductions</span>
            <strong>{formatMoney(selectedSlip.totalPaise)}</strong>
          </div>
          <div className="salary-slip-meta">
            <div><span className="metric-label">Payment status</span><span className={`badge ${selectedSlip.status === 'Paid' ? 'green' : selectedSlip.status === 'Partially Paid' ? 'amber' : ''}`}>{selectedSlip.status}</span></div>
            <div><span className="metric-label">Finalized on</span><b>{new Date(selectedSlip.finalizedAt).toLocaleDateString()}</b></div>
          </div>
          <a
            className="button salary-slip-view"
            href={`/api/reports/pdf?kind=payroll&month=${selectedSlip.month}&employeeId=${encodeURIComponent(employeeId)}&companyId=${encodeURIComponent(selectedSlip.companyId)}&slip=1`}
          >
            View full salary slip
          </a>
        </section>
      )}
    </main>
  );
}
