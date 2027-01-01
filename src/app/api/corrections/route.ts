import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, AuditLog, CorrectionRequest, Employee } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';
import { assignmentForDate } from '@/lib/employee-assignments';

const requestSchema = z.object({
  date: z.coerce.date(),
  requestedStatus: z.enum(['Present', 'Absent', 'Half Day', 'Leave', 'Weekly Off', 'Holiday']),
  reason: z.string().trim().min(5).max(500),
});

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await connectDB();
  if (session.user.role === 'admin') {
    const companyId = selectedCompanyId(req);
    const [employees, unassignedEmployees] = await Promise.all([
      Employee.find({ companyId }).select('_id').lean(),
      Employee.find({ $or: [{ companyId: null }, { companyId: { $exists: false } }] }).select('_id').lean(),
    ]);
    const requests: any[] = await CorrectionRequest.find({
      $or: [
        { companyId },
        { companyId: { $exists: false }, employee: { $in: employees.map(employee => employee._id) } },
        { companyId: { $exists: false }, employee: { $in: unassignedEmployees.map(employee => employee._id) } },
      ],
    })
      .populate('employee', 'employeeId name siteName companyId assignments')
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json(requests.map(request => {
      if (!request.employee) return request;
      const assignment = assignmentForDate(request.employee, request.date);
      return {
        ...request,
        employee: {
          ...request.employee,
          siteName: assignment?.siteName || request.employee.siteName,
          companyId: request.companyId || assignment?.companyId || request.employee.companyId,
        },
      };
    }));
  }
  const employee = await Employee.findById(session.user.id).select('_id');
  if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const requests: any[] = await CorrectionRequest.find({ employee: employee._id })
    .select('-reviewedBy')
    .sort({ createdAt: -1 })
    .lean();
  const attendance = requests.length
    ? await Attendance.find({
      employee: employee._id,
      date: { $in: requests.map(request => request.date) },
    }).select('date status otHours').lean()
    : [];
  const attendanceByDate = new Map(attendance.map((record: any) => [
    new Date(record.date).toISOString().slice(0, 10),
    record,
  ]));
  return NextResponse.json(requests.map(request => {
    const record = attendanceByDate.get(new Date(request.date).toISOString().slice(0, 10));
    return {
      ...request,
      ...(record ? { resultingStatus: record.status, resultingOtHours: record.otHours || 0 } : {}),
    };
  }));
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = requestSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid correction request', details: parsed.error.flatten() }, { status: 400 });
  await connectDB();
  const employee: any = await Employee.findById(session.user.id);
  if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const date = new Date(Date.UTC(parsed.data.date.getUTCFullYear(), parsed.data.date.getUTCMonth(), parsed.data.date.getUTCDate()));
  if (date < new Date(Date.UTC(employee.joiningDate.getUTCFullYear(), employee.joiningDate.getUTCMonth(), employee.joiningDate.getUTCDate()))) {
    return NextResponse.json({ error: 'Date is before your joining date' }, { status: 400 });
  }
  const assignment = assignmentForDate(employee, date);
  if (!assignment || !isCompanyId(assignment.companyId)) {
    return NextResponse.json({ error: 'There is no company assignment for this date. Please contact your administrator.' }, { status: 409 });
  }
  const record = await Attendance.findOne({ employee: employee._id, date }).select('status');
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const [item] = await CorrectionRequest.create([{
        employee: employee._id,
        companyId: assignment.companyId,
        date,
        currentStatus: record?.status || 'Not Marked',
        requestedStatus: parsed.data.requestedStatus,
        reason: parsed.data.reason,
      }], { session: dbSession });
      await AuditLog.create([{
        actor: employee.employeeId,
        action: 'attendance-correction.request',
        entity: 'CorrectionRequest',
        entityId: String(item._id),
        companyId: assignment.companyId,
      }], { session: dbSession });
    });
  } finally {
    await dbSession.endSession();
  }
  invalidateReportCache();
  return NextResponse.json({ created: true }, { status: 201 });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({
    id: z.string().min(1),
    decision: z.enum(['Approved', 'Rejected']),
    reviewNote: z.string().max(500).optional(),
  }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid review' }, { status: 400 });
  await connectDB();
  const companyId = selectedCompanyId(req);
  const [employees, unassignedEmployees] = await Promise.all([
    Employee.find({ companyId }).select('_id').lean(),
    Employee.find({ $or: [{ companyId: null }, { companyId: { $exists: false } }] }).select('_id').lean(),
  ]);
  const correctionFilter = {
    _id: parsed.data.id,
    $or: [
      { companyId },
      { companyId: { $exists: false }, employee: { $in: employees.map(employee => employee._id) } },
      { companyId: { $exists: false }, employee: { $in: unassignedEmployees.map(employee => employee._id) } },
    ],
  };
  const dbSession = await mongoose.startSession();
  let reviewed = false;
  try {
    await dbSession.withTransaction(async () => {
      const correction: any = await CorrectionRequest.findOne(correctionFilter)
        .populate('employee', 'employeeId name companyId siteName joiningDate assignments')
        .session(dbSession);
      if (!correction || correction.status !== 'Pending') return;

      correction.status = parsed.data.decision;
      correction.reviewNote = parsed.data.reviewNote;
      correction.reviewedBy = session.user.email || session.user.id;
      correction.reviewedAt = new Date();
      await correction.save({ session: dbSession });

      let attendanceChange: Record<string, unknown> | undefined;
      if (correction.status === 'Approved') {
        const old = await Attendance.findOne({ employee: correction.employee._id, date: correction.date })
          .session(dbSession)
          .lean() as any;
        const resetHours = ['Absent', 'Leave', 'Weekly Off', 'Holiday'].includes(correction.requestedStatus);
        attendanceChange = {
          status: { from: old?.status || 'Not Marked', to: correction.requestedStatus },
          otHours: { from: Number(old?.otHours) || 0, to: resetHours ? 0 : Number(old?.otHours) || 0 },
        };
        await Attendance.findOneAndUpdate(
          { employee: correction.employee._id, date: correction.date },
          {
            $set: {
              status: correction.requestedStatus,
              companyId: correction.companyId || assignmentForDate(correction.employee, correction.date)?.companyId,
              siteName: assignmentForDate(correction.employee, correction.date)?.siteName || correction.employee.siteName,
              employeeConfirmedAt: null,
              changedBy: correction.reviewedBy,
              changeReason: `Approved correction: ${correction.reason}`,
              ...(resetHours ? { otHours: 0 } : {}),
            },
            $setOnInsert: { employee: correction.employee._id, date: correction.date },
            ...(old ? { $push: { history: {
              status: old.status,
              workplaceHours: old.workplaceHours,
              otHours: old.otHours,
              changedBy: old.changedBy,
              changedAt: old.updatedAt,
              reason: 'Correction request approval',
            } } } : {}),
          },
          { upsert: true, session: dbSession },
        );
      }

      await AuditLog.create([{
        actor: session.user.email || session.user.id,
        action: `attendance-correction.${parsed.data.decision.toLowerCase()}`,
        entity: 'CorrectionRequest',
        entityId: String(correction._id),
        companyId: correction.companyId || correction.employee.companyId,
        changes: {
          employeeName: correction.employee.name,
          employeeId: correction.employee.employeeId,
          date: correction.date,
          request: { from: correction.currentStatus, to: correction.requestedStatus },
          decision: parsed.data.decision,
          ...(attendanceChange ? { attendance: attendanceChange } : {}),
          ...(parsed.data.reviewNote ? { reviewNote: parsed.data.reviewNote } : {}),
        },
      }], { session: dbSession });
      reviewed = true;
    });
  } finally {
    await dbSession.endSession();
  }
  if (!reviewed) return NextResponse.json({ error: 'Pending request not found' }, { status: 404 });
  invalidateReportCache();
  return NextResponse.json({ reviewed: true });
}
