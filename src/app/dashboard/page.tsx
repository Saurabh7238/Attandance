import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { defaultCompanyId, isCompanyId, type CompanyId } from '@/lib/companies';
import DashboardClient from './dashboard-client';

export default async function DashboardPage() {
  const session = await auth();
  if (session?.user?.role !== 'admin') {
    redirect(session?.user?.role === 'employee' ? '/my-attendance' : '/login');
  }

  const cookieStore = await cookies();
  let selectedCompany = cookieStore.get('register-company')?.value;
  try {
    if (selectedCompany) selectedCompany = decodeURIComponent(selectedCompany);
  } catch {
    selectedCompany = undefined;
  }
  const companyId: CompanyId = isCompanyId(selectedCompany) ? selectedCompany : defaultCompanyId;

  return <DashboardClient companyId={companyId} adminName={session.user.name || 'Admin'} />;
}