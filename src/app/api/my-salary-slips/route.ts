import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, Payroll, Setting } from '@/lib/models';
import { companies, companySettingKey } from '@/lib/companies';
import { assignmentForDate, employeeAssignments } from '@/lib/employee-assignments';

const noStoreHeaders = { headers: { 'Cache-Control': 'private, no-store, max-age=0' } };

export async function GET() {
  const session = await auth();
  if (session?.user?.role !== 'employee') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, ...noStoreHeaders });
  }

  await connectDB();
  const employee = await Employee.findById(session.user.id).select('employeeId companyId siteName joiningDate assignments').lean() as any;
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404, ...noStoreHeaders });

  const settingKeys = [...companies.map(company => companySettingKey('application', company.id)), 'application'];
  const settings = await Setting.find({ key: { $in: settingKeys } }).select('key value').lean() as any[];
  const payrolls = await Payroll.find({
    employee: employee._id,
    finalizedAt: { $exists: true, $ne: null },
  }).select('month companyId status finalizedAt totalPaise').sort({ month: -1 }).lean() as any[];
  const assignments = employeeAssignments(employee);
  const allowedCompanies = new Set(assignments.map(assignment => assignment.companyId).filter(companyId => {
    const companySetting = settings.find(setting => setting.key === companySettingKey('application', companyId));
    const legacySetting = companyId === 'green-flow-engineers'
      ? settings.find(setting => setting.key === 'application')
      : null;
    return (companySetting || legacySetting)?.value?.showEmployeeSalarySlips === true;
  }));
  const slips = payrolls.flatMap(payroll => {
    const monthStart = new Date(`${payroll.month}-01T00:00:00.000Z`);
    const companyId = payroll.companyId || assignmentForDate(employee, monthStart)?.companyId;
    return companyId && allowedCompanies.has(companyId) ? [{ ...payroll, companyId }] : [];
  });

  return NextResponse.json({
    allowed: allowedCompanies.size > 0,
    employeeId: employee.employeeId,
    slips: slips.map(payroll => ({
      month: payroll.month,
      companyId: payroll.companyId,
      status: payroll.status,
      finalizedAt: payroll.finalizedAt,
      totalPaise: payroll.totalPaise,
    })),
  }, noStoreHeaders);
}
