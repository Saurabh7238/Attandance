'use client';

import {
  getAvailableYears,
  MONTH_OPTIONS,
  withSelectedMonth,
  withSelectedYear,
} from '@/lib/month-year-selector';

type MonthYearSelectorProps = {
  value: string;
  onChange: (value: string) => void;
};

export function MonthYearSelector({ value, onChange }: MonthYearSelectorProps) {
  const [year, month] = value.split('-');
  const years = getAvailableYears(new Date().getFullYear());

  return (
    <>
      <label className="metric-label">Month
        <select className="input" value={month} onChange={event => onChange(withSelectedMonth(value, event.target.value))}>
          {MONTH_OPTIONS.map(([monthValue, name]) => <option key={monthValue} value={monthValue}>{name}</option>)}
        </select>
      </label>
      <label className="metric-label">Year
        <select className="input" value={year} onChange={event => onChange(withSelectedYear(value, event.target.value))}>
          {years.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
    </>
  );
}
