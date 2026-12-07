import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, AuditLog, Setting } from '@/lib/models';
import { companies, companySettingKey, isCompanyId } from '@/lib/companies';

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.user.role === 'admin') {
    return NextResponse.json({ name: session.user.name, email: session.user.email, role: 'admin' });
  }

  await connectDB();
  const settingKeys = [...companies.map(company => companySettingKey('application', company.id)), 'application'];
  const [employee, settings] = await Promise.all([
    Employee.findById(session.user.id)
      .select('employeeId name mobile email designation joiningDate status dailySalaryPaise otRatePaise companyId')
      .lean() as any,
    Setting.find({ key: { $in: settingKeys } }).select('key value').lean() as any,
  ]);
  if (!employee) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });

  const companySetting = isCompanyId(employee.companyId)
    ? settings.find((setting: any) => setting.key === companySettingKey('application', employee.companyId))
    : null;
  const legacySetting = employee.companyId === 'green-flow-engineers'
    ? settings.find((setting: any) => setting.key === 'application')
    : null;
  const showPayRates = (companySetting || legacySetting)?.value?.showEmployeePayRates === true;

  return NextResponse.json({
    employeeId: employee.employeeId,
    name: employee.name,
    mobile: employee.mobile,
    email: employee.email,
    designation: employee.designation,
    joiningDate: employee.joiningDate,
    status: employee.status,
    showPayRates,
    ...(showPayRates ? { dailySalaryPaise: employee.dailySalaryPaise, otRatePaise: Math.round(employee.dailySalaryPaise / 8) } : {}),
  });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(12).max(128),
  }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'New password must contain at least 12 characters' }, { status: 400 });

  await connectDB();
  const employee = await Employee.findById(session.user.id).select('+passwordHash');
  if (!employee || !await bcrypt.compare(parsed.data.currentPassword, employee.passwordHash)) {
    return NextResponse.json({ error: 'Current password is incorrect' }, { status: 400 });
  }
  employee.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
  await employee.save();
  await AuditLog.create({
    actor: employee.employeeId,
    action: 'employee.password-change',
    entity: 'Employee',
    entityId: String(employee._id),
    companyId: employee.companyId,
  });
  return NextResponse.json({ changed: true });
}
