'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type TrendRow = {
  month: string;
  present: number;
  absent: number;
  half: number;
  otHours: number;
  paid: number;
  pending: number;
};

const shortMonth = (value: string) => value.slice(5);

export function DashboardCharts({ data }: { data: TrendRow[] }) {
  return (
    <div className="grid" style={{ marginTop: 18 }}>
      <article className="card">
        <h2 className="section-title">Attendance trend</h2>
        <div style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="month" tickFormatter={shortMonth} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Legend />
              <Bar dataKey="present" name="Present" fill="#12a995" radius={[4, 4, 0, 0]} />
              <Bar dataKey="absent" name="Absent" fill="#ed6c89" radius={[4, 4, 0, 0]} />
              <Bar dataKey="half" name="Half day" fill="#f2a53c" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>
    </div>
  );
}

export function ReportsCharts({ data }: { data: TrendRow[] }) {
  return (
    <div className="grid section-grid reports-charts">
      <article className="card">
        <h2 className="section-title">Overtime hours</h2>
        <div style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="month" tickFormatter={shortMonth} />
              <YAxis />
              <Tooltip />
              <Line type="monotone" dataKey="otHours" name="OT hours" stroke="#7047eb" strokeWidth={3} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </article>
      <article className="card">
        <h2 className="section-title">Payroll summary</h2>
        <div style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="month" tickFormatter={shortMonth} />
              <YAxis tickFormatter={value => `₹${Math.round(value / 1000)}k`} />
              <Tooltip formatter={(value: number) => `₹${(value / 100).toLocaleString('en-IN')}`} />
              <Legend />
              <Bar dataKey="paid" name="Paid" fill="#12a995" radius={[4, 4, 0, 0]} />
              <Bar dataKey="pending" name="Pending" fill="#f2a53c" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>
    </div>
  );
}
