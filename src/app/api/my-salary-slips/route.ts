import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, Payroll, Setting } from '@/lib/models';
import { companies, companySettingKey } from '@/lib/companies';

const noStoreHeaders = { headers: { 'Cache-Control': 'private, no-store, max-age=0' } };

export async function GET() {
  const session = await auth();
  if (session?.user?.role !== 'employee') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, ...noStoreHeaders });
  }

  await connectDB();
  const employee = await Employee.findById(session.user.id).select('employeeId companyId').lean() as any;
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404, ...noStoreHeaders });

  const settingKeys = [...companies.map(company => companySettingKey('application', company.id)), 'application'];
  const settings = await Setting.find({ key: { $in: settingKeys } }).select('key value').lean() as any[];
  const companySetting = settings.find(setting => setting.key === companySettingKey('application', employee.companyId));
  const legacySetting = employee.companyId === 'green-flow-engineers'
    ? settings.find(setting => setting.key === 'application')
    : null;
  const allowed = (companySetting || legacySetting)?.value?.showEmployeeSalarySlips === true;

  if (!allowed) {
    return NextResponse.json({ allowed: false, slips: [] }, noStoreHeaders);
  }

  const payrolls = await Payroll.find({
    employee: employee._id,
    finalizedAt: { $exists: true, $ne: null },
  }).select('month status finalizedAt totalPaise').sort({ month: -1 }).lean() as any[];

  return NextResponse.json({
    allowed: true,
    employeeId: employee.employeeId,
    slips: payrolls.map(payroll => ({
      month: payroll.month,
      status: payroll.status,
      finalizedAt: payroll.finalizedAt,
      totalPaise: payroll.totalPaise,
    })),
  }, noStoreHeaders);
}
