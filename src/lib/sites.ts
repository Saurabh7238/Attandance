import { Site } from '@/lib/models';
import type { CompanyId } from '@/lib/companies';

export const defaultSites: Record<CompanyId, string[]> = {
  'green-flow-engineers': ['Aramax', 'Uno Minda'],
  'shree-engineering': ['Bhilosha', 'Bhumi', 'Maral'],
};

export function normalizeSiteName(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export async function companySites(companyId: CompanyId) {
  const saved = await Site.find({ companyId }).select('name').sort({ name: 1 }).lean();
  const names = [...defaultSites[companyId], ...saved.map(site => site.name)];
  return names.filter((name, index) => names.findIndex(candidate => normalizeSiteName(candidate) === normalizeSiteName(name)) === index);
}

export async function siteBelongsToCompany(companyId: CompanyId, siteName: string) {
  const normalizedName = normalizeSiteName(siteName);
  return (await companySites(companyId)).some(name => normalizeSiteName(name) === normalizedName);
}
