import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Setting, AuditLog } from '@/lib/models';
import { companyName, companySettingKey, selectedCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';

const schema = z.object({
  companyName: z.string().trim().min(1).max(120),
  companyPhone: z.string().max(30).optional(),
  companyEmail: z.string().email().optional().or(z.literal('')),
  currency: z.string().length(3).default('INR'),
  dutyHours: z.number().min(1).max(24),
  lunchHours: z.number().min(0).max(5),
  otThresholdHours: z.number().min(0).max(24),
  shiftStartTime: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
  shiftEndTime: z.string().regex(/^\d{2}:\d{2}$/).default('18:00'),
  weeklyOffDays: z.array(z.number().int().min(0).max(6)).max(7),
  paidLeave: z.boolean(),
  paidHoliday: z.boolean(),
  paidWeeklyOff: z.boolean(),
  showEmployeePayRates: z.boolean().default(false),
  showEmployeeSalarySlips: z.boolean().default(false),
});

function defaultSettings(companyId: ReturnType<typeof selectedCompanyId>) {
  return {
    companyName: companyName(companyId),
    companyPhone: '',
    companyEmail: '',
    currency: 'INR',
    dutyHours: 8,
    lunchHours: 1,
    otThresholdHours: 9,
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    weeklyOffDays: [0],
    paidLeave: false,
    paidHoliday: false,
    paidWeeklyOff: false,
    showEmployeePayRates: false,
    showEmployeeSalarySlips: false,
  };
}

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = selectedCompanyId(req);
  await connectDB();
  const key = companySettingKey('application', companyId);
  let doc = await Setting.findOne({ key }).lean() as any;
  if (!doc && companyId === 'green-flow-engineers') {
    doc = await Setting.findOne({ key: 'application' }).lean() as any;
  }
  return NextResponse.json({ ...defaultSettings(companyId), ...(doc?.value || {}) });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid settings', details: parsed.error.flatten() }, { status: 400 });
  const companyId = selectedCompanyId(req);
  await connectDB();
  await Setting.findOneAndUpdate(
    { key: companySettingKey('application', companyId) },
    { $set: { value: parsed.data } },
    { upsert: true, new: true },
  );
  await Setting.findOneAndUpdate(
    { key: companySettingKey('attendancePolicy', companyId) },
    { $set: { value: { otThresholdHours: parsed.data.otThresholdHours, dutyHours: parsed.data.dutyHours, lunchHours: parsed.data.lunchHours, shiftStartTime: parsed.data.shiftStartTime, shiftEndTime: parsed.data.shiftEndTime } } },
    { upsert: true },
  );
  await AuditLog.create({ actor: session.user.email || session.user.id, action: 'settings.update', entity: 'Setting', companyId, changes: parsed.data });
  invalidateReportCache();
  return NextResponse.json({ saved: true, settings: parsed.data });
}
