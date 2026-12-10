import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, AuditLog, Employee } from '@/lib/models';
import { invalidateReportCache } from '@/lib/report-cache';

function utcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({ date: z.coerce.date() }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Choose a valid attendance date' }, { status: 400 });
  await connectDB();
  const employee = await Employee.findById(session.user.id).select('_id employeeId companyId');
  if (!employee) return NextResponse.json({ error: 'Employee profile not found' }, { status: 404 });
  const date = utcDay(parsed.data.date);
  if (date > utcDay(new Date())) return NextResponse.json({ error: 'You cannot confirm attendance for a future date' }, { status: 400 });
  const nextDate = new Date(date);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const attendance = await Attendance.findOne({
    employee: employee._id,
    date: { $gte: date, $lt: nextDate },
  });
  if (!attendance || attendance.status === 'Not Marked') {
    return NextResponse.json({ error: 'There is no saved attendance to confirm for this date' }, { status: 404 });
  }
  if (attendance.employeeConfirmedAt) {
    return NextResponse.json({ confirmed: true, alreadyConfirmed: true });
  }
  attendance.employeeConfirmedAt = new Date();
  await attendance.save();
  await AuditLog.create({
    actor: employee.employeeId,
    action: 'attendance.employee-confirm',
    entity: 'Attendance',
    entityId: String(attendance._id),
    companyId: employee.companyId,
    changes: { date, status: attendance.status },
  });
  invalidateReportCache();
  return NextResponse.json({ confirmed: true, confirmedAt: attendance.employeeConfirmedAt });
}
