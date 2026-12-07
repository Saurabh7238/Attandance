import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, AuditLog, CorrectionRequest, Employee } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';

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
    const employees = await Employee.find({ companyId: selectedCompanyId(req) }).select('_id').lean();
    return NextResponse.json(await CorrectionRequest.find({ employee: { $in: employees.map(employee => employee._id) } })
      .populate('employee', 'employeeId name')
      .sort({ createdAt: -1 })
      .lean());
  }
  const employee = await Employee.findById(session.user.id).select('_id');
  if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await CorrectionRequest.find({ employee: employee._id })
    .select('-reviewedBy -reviewNote')
    .sort({ createdAt: -1 })
    .lean());
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = requestSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid correction request', details: parsed.error.flatten() }, { status: 400 });
  await connectDB();
  const employee = await Employee.findById(session.user.id);
  if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const date = new Date(Date.UTC(parsed.data.date.getUTCFullYear(), parsed.data.date.getUTCMonth(), parsed.data.date.getUTCDate()));
  if (date < new Date(Date.UTC(employee.joiningDate.getUTCFullYear(), employee.joiningDate.getUTCMonth(), employee.joiningDate.getUTCDate()))) {
    return NextResponse.json({ error: 'Date is before your joining date' }, { status: 400 });
  }
  const record = await Attendance.findOne({ employee: employee._id, date }).select('status');
  const item = await CorrectionRequest.create({
    employee: employee._id,
    date,
    currentStatus: record?.status || 'Not Marked',
    requestedStatus: parsed.data.requestedStatus,
    reason: parsed.data.reason,
  });
  await AuditLog.create({
    actor: employee.employeeId,
    action: 'attendance-correction.request',
    entity: 'CorrectionRequest',
    entityId: String(item._id),
    companyId: employee.companyId,
  });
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
  const employees = await Employee.find({ companyId: selectedCompanyId(req) }).select('_id').lean();
  const correction: any = await CorrectionRequest.findOne({
    _id: parsed.data.id,
    employee: { $in: employees.map(employee => employee._id) },
  }).populate('employee', 'employeeId companyId');
  if (!correction || correction.status !== 'Pending') return NextResponse.json({ error: 'Pending request not found' }, { status: 404 });

  correction.status = parsed.data.decision;
  correction.reviewNote = parsed.data.reviewNote;
  correction.reviewedBy = session.user.email || session.user.id;
  correction.reviewedAt = new Date();
  await correction.save();

  if (correction.status === 'Approved') {
    const old = await Attendance.findOne({ employee: correction.employee._id, date: correction.date }).lean() as any;
    const resetHours = ['Absent', 'Leave', 'Weekly Off', 'Holiday'].includes(correction.requestedStatus);
    await Attendance.findOneAndUpdate(
      { employee: correction.employee._id, date: correction.date },
      {
        $set: {
          status: correction.requestedStatus,
          changedBy: correction.reviewedBy,
          changeReason: `Approved correction: ${correction.reason}`,
          ...(resetHours ? { workplaceHours: 0, otHours: 0 } : {}),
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
      { upsert: true },
    );
  }

  await AuditLog.create({
    actor: session.user.email || session.user.id,
    action: `attendance-correction.${parsed.data.decision.toLowerCase()}`,
    entity: 'CorrectionRequest',
    entityId: String(correction._id),
    companyId: correction.employee.companyId,
    changes: { reviewNote: parsed.data.reviewNote },
  });
  return NextResponse.json({ reviewed: true });
}
