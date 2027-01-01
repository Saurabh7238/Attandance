export const MONTH_OPTIONS = [
  ['01', 'January'], ['02', 'February'], ['03', 'March'], ['04', 'April'],
  ['05', 'May'], ['06', 'June'], ['07', 'July'], ['08', 'August'],
  ['09', 'September'], ['10', 'October'], ['11', 'November'], ['12', 'December'],
] as const;

export function getAvailableYears(currentYear: number) {
  return Array.from({ length: Math.max(0, currentYear - 2025) }, (_, index) => String(currentYear - index));
}

export function withSelectedMonth(value: string, month: string) {
  const [year] = value.split('-');
  return `${year}-${month}`;
}

export function withSelectedYear(value: string, year: string) {
  const [, month] = value.split('-');
  return `${year}-${month}`;
}
