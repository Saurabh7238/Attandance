import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, AuditLog, Setting } from '@/lib/models';
import { companies, companyName, companySettingKey, isCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';
import { capitalizeWords } from '@/lib/text-format';
import { employeeAssignments } from '@/lib/employee-assignments';

const profileDetails = z.object({
  name: z.string().trim().min(1).max(120),
  mobile: z.string().trim().min(7).max(20),
  email: z.string().trim().email().max(254),
  aadhaar: z.string().trim().regex(/^\d{12}$/, 'Aadhar number must contain 12 digits'),
  bankAccountNumber: z.string().trim().regex(/^\d{6,18}$/, 'Account number must contain 6 to 18 digits'),
  bankAccountHolderName: z.string().trim().min(1).max(120),
  bankName: z.string().trim().min(1).max(120).transform(capitalizeWords),
  bankBranch: z.string().trim().min(1).max(120),
  ifscCode: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code'),
});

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
      .select('employeeId name mobile email aadhaar bankAccountNumber bankAccountHolderName bankName bankBranch ifscCode designation joiningDate status dailySalaryPaise otRatePaise companyId siteName leavingDate assignments')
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
  const showSalarySlips = (companySetting || legacySetting)?.value?.showEmployeeSalarySlips === true;
  const configuredCompanyName = (companySetting || legacySetting)?.value?.companyName;
  const currentCompanyName = typeof configuredCompanyName === 'string' && configuredCompanyName.trim()
    ? configuredCompanyName.trim()
    : isCompanyId(employee.companyId)
      ? companyName(employee.companyId)
      : 'Company';
  const profileWindow = await Setting.findOne({
    key: companySettingKey('profileCorrectionWindow', employee.companyId),
  }).select('value').lean() as any;
  const profileUpdatesOpen = profileWindow?.value?.open !== false;

  return NextResponse.json({
    employeeId: employee.employeeId,
    name: employee.name,
    mobile: employee.mobile,
    email: employee.email,
    aadhaar: employee.aadhaar,
    bankAccountNumber: employee.bankAccountNumber,
    bankAccountHolderName: employee.bankAccountHolderName,
    bankName: employee.bankName,
    bankBranch: employee.bankBranch,
    ifscCode: employee.ifscCode,
    companyName: currentCompanyName,
    siteName: employee.siteName || '',
    assignments: employeeAssignments(employee),
    profileComplete: Boolean(
      employee.name
      && employee.mobile
      && employee.email
      && employee.aadhaar
      && employee.bankAccountNumber
      && employee.bankAccountHolderName
      && employee.bankName
      && employee.bankBranch
      && employee.ifscCode
    ),
    designation: employee.designation,
    joiningDate: employee.joiningDate,
    status: employee.status,
    showPayRates,
    showSalarySlips,
    profileUpdatesOpen,
    ...(showPayRates ? { dailySalaryPaise: employee.dailySalaryPaise, otRatePaise: Math.round(employee.dailySalaryPaise / 8) } : {}),
  });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json();
  if (!('currentPassword' in body)) {
    const parsed = profileDetails.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Enter valid personal and bank details', details: parsed.error.flatten() }, { status: 400 });

    await connectDB();
    const employeeForWindow = await Employee.findById(session.user.id).select('companyId');
    if (!employeeForWindow) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    const profileWindow = await Setting.findOne({
      key: companySettingKey('profileCorrectionWindow', employeeForWindow.companyId),
    }).select('value').lean() as any;
    if (profileWindow?.value?.open === false) {
      return NextResponse.json({ error: 'The personal and bank details correction window is closed.' }, { status: 409 });
    }
    const employee = await Employee.findById(session.user.id);
    if (!employee) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    Object.assign(employee, parsed.data);
    await employee.save();
    await AuditLog.create({
      actor: employee.employeeId,
      action: 'employee.profile-update',
      entity: 'Employee',
      entityId: String(employee._id),
      companyId: employee.companyId,
      changes: { fields: Object.keys(parsed.data) },
    });
    invalidateReportCache();
    return NextResponse.json({ updated: true, profile: parsed.data });
  }

  const parsed = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().regex(/^\d{6,14}$/, 'Password must contain 6 to 14 digits'),
  }).safeParse(body);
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
  invalidateReportCache();
  return NextResponse.json({ changed: true });
}
