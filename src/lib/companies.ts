export const companies = [
  { id: 'green-flow-engineers', name: 'Green Flow Engineers' },
  { id: 'shree-engineering', name: 'Shree Engineering' },
] as const;

export type CompanyId = (typeof companies)[number]['id'];
export const defaultCompanyId: CompanyId = companies[0].id;

export function isCompanyId(value: unknown): value is CompanyId {
  return companies.some(company => company.id === value);
}

export function selectedCompanyId(request: Request): CompanyId {
  const cookie = request.headers.get('cookie')?.split(';')
    .map(value => value.trim())
    .find(value => value.startsWith('rosterly-company='));
  const raw = cookie?.slice('rosterly-company='.length);
  if (raw) {
    try {
      const value = decodeURIComponent(raw);
      if (isCompanyId(value)) return value;
    } catch {
      return defaultCompanyId;
    }
  }
  return defaultCompanyId;
}

export function companySettingKey(key: string, companyId: CompanyId) {
  return `${key}:${companyId}`;
}

export function companyName(companyId: CompanyId) {
  return companies.find(company => company.id === companyId)!.name;
}
