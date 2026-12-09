import { Setting } from '@/lib/models';
import { companyName, companySettingKey, defaultCompanyId, type CompanyId } from '@/lib/companies';

type CompanySettings = { companyName?: unknown };
type SettingsDocument = { value?: CompanySettings } | null;

export async function companyDisplayName(companyId: CompanyId) {
  let setting = await Setting.findOne({ key: companySettingKey('application', companyId) })
    .select('value')
    .lean() as SettingsDocument;
  if (!setting && companyId === defaultCompanyId) {
    setting = await Setting.findOne({ key: 'application' }).select('value').lean() as SettingsDocument;
  }
  const configuredName = setting?.value?.companyName;
  return typeof configuredName === 'string' && configuredName.trim()
    ? configuredName.trim()
    : companyName(companyId);
}
