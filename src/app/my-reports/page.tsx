'use client';
import { useState } from 'react';
import { PageNavigation } from '../page-navigation';
import { MonthYearSelector } from '../month-year-selector';

export default function MyReports() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));

  return (
    <main className="content">
      <PageNavigation role="employee" active="/my-reports" />
      <h1 className="title">My reports</h1>
      <div className="toolbar">
        <MonthYearSelector value={month} onChange={setMonth} />
      </div>
      <section className="grid cards" style={{ gridTemplateColumns: 'repeat(2,1fr)' }}>
        <article className="card">
          <h2 className="section-title">Attendance spreadsheet</h2>
          <a className="button" href={`/api/reports/attendance?month=${month}`}>Download Excel</a>
        </article>
        <article className="card">
          <h2 className="section-title">Attendance PDF</h2>
          <a className="button" href={`/api/reports/pdf?kind=attendance&month=${month}`}>Download PDF</a>
        </article>
      </section>
      <p className="metric-note">Exports contain only your attendance and overtime hours.</p>
    </main>
  );
}
