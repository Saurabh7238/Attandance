import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, AuditLog, Employee } from '@/lib/models';
import { invalidateReportCache } from '@/lib/report-cache';
import { assignmentForDate } from '@/lib/employee-assignments';

function utcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({ date: z.coerce.date() }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Choose a valid attendance date' }, { status: 400 });
  await connectDB();
  const employee: any = await Employee.findById(session.user.id).select('_id employeeId companyId siteName joiningDate assignments');
  if (!employee) return NextResponse.json({ error: 'Employee profile not found' }, { status: 404 });
  const date = utcDay(parsed.data.date);
  if (date > utcDay(new Date())) return NextResponse.json({ error: 'You cannot confirm attendance for a future date' }, { status: 400 });
  const nextDate = new Date(date);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const dbSession = await mongoose.startSession();
  let outcome: { error: string } | { alreadyConfirmed: true } | { confirmedAt: Date };
  try {
    outcome = await dbSession.withTransaction(async () => {
      const attendance = await Attendance.findOne({
        employee: employee._id,
        date: { $gte: date, $lt: nextDate },
      }).session(dbSession);
      if (!attendance || attendance.status === 'Not Marked') {
        return { error: 'There is no saved attendance to confirm for this date' };
      }
      if (attendance.employeeConfirmedAt) return { alreadyConfirmed: true as const };

      const companyId = attendance.companyId || assignmentForDate(employee, date)?.companyId || employee.companyId;
      attendance.employeeConfirmedAt = new Date();
      await attendance.save({ session: dbSession });
      await AuditLog.create([{
        actor: employee.employeeId,
        action: 'attendance.employee-confirm',
        entity: 'Attendance',
        entityId: String(attendance._id),
        companyId,
        changes: { date, status: attendance.status },
      }], { session: dbSession });
      return { confirmedAt: attendance.employeeConfirmedAt };
    });
  } finally {
    await dbSession.endSession();
  }
  if ('error' in outcome) return NextResponse.json({ error: outcome.error }, { status: 404 });
  if ('alreadyConfirmed' in outcome) return NextResponse.json({ confirmed: true, alreadyConfirmed: true });
  invalidateReportCache();
  return NextResponse.json({ confirmed: true, confirmedAt: outcome.confirmedAt });
}
