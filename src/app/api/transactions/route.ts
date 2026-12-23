import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, Payroll, SalaryTransaction, AuditLog } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';
import { assignmentForDate, assignmentOverlaps, transactionBelongsToCompany } from '@/lib/employee-assignments';

const input = z.object({
  employeeId: z.string().min(1), month: z.string().regex(/^\d{4}-\d{2}$/),
  kind: z.enum(['Bonus','Advance','Deduction','Payment']), amountPaise: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(100).optional(),
  date: z.coerce.date().optional(), method: z.string().max(40).optional(), remarks: z.string().max(500).optional()
});

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const month = new URL(req.url).searchParams.get('month');
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  await connectDB();
  const companyId = selectedCompanyId(req);
  const [year, selectedMonth] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
  const end = new Date(Date.UTC(year, selectedMonth, 1));
  const candidates: any[] = await Employee.find({ status: 'Active', deletedAt: null })
    .select('_id employeeId name companyId siteName joiningDate leavingDate assignments')
    .lean();
  const companyEmployees = candidates.filter(employee => assignmentOverlaps(employee, companyId, start, end));
  const employeeById = new Map(companyEmployees.map(employee => [String(employee._id), employee]));
  const allRows = await SalaryTransaction.find({ month, employee: { $in: companyEmployees.map(employee => employee._id) } })
    .populate('employee','employeeId name')
    .sort({ createdAt: -1 })
    .lean();
  const rows = allRows.filter((transaction: any) =>
    transactionBelongsToCompany(employeeById.get(String(transaction.employee?._id || transaction.employee)), transaction, companyId),
  );
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = input.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid transaction', details: parsed.error.flatten() }, { status: 400 });
  const companyId = selectedCompanyId(req);
  await connectDB();
  const transactionDate = parsed.data.date || new Date();
  const transactionMonth = `${transactionDate.getUTCFullYear()}-${String(transactionDate.getUTCMonth() + 1).padStart(2, '0')}`;
  if (transactionMonth !== parsed.data.month) {
    return NextResponse.json({ error: 'Transaction date must be in the selected payroll month.' }, { status: 400 });
  }
  const employee: any = await Employee.findOne({
    employeeId: parsed.data.employeeId,
    deletedAt: null,
    $or: [{ companyId }, { 'assignments.companyId': companyId }],
  });
  if (!employee) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
  if (parsed.data.idempotencyKey) {
    const existing: any = await SalaryTransaction.findOne({
      idempotencyKey: parsed.data.idempotencyKey,
      companyId,
      employee: employee._id,
      month: parsed.data.month,
    }).lean();
    if (existing) return NextResponse.json({ created: true, duplicate: true, id: String(existing._id) }, { status: 200 });
  }
  const assignment = assignmentForDate(employee, transactionDate);
  if (!assignment || assignment.companyId !== companyId) {
    return NextResponse.json({ error: 'Transaction date is outside this company assignment.' }, { status: 400 });
  }
  const payroll = await Payroll.findOne({
    employee: employee._id,
    month: parsed.data.month,
    $or: [{ companyId }, { companyId: { $exists: false } }],
  });
  if (parsed.data.kind === 'Payment' && (!payroll || !payroll.finalizedAt)) return NextResponse.json({ error: 'Finalize payroll before recording a payment' }, { status: 409 });
  if (payroll?.finalizedAt && parsed.data.kind !== 'Payment') return NextResponse.json({ error: 'Reopen finalized payroll before changing salary adjustments' }, { status: 409 });
  if (parsed.data.kind === 'Payment' && payroll) {
    const prior = await SalaryTransaction.aggregate([{ $match: { employee: employee._id, month: parsed.data.month, kind: 'Payment', $or: [{ companyId }, { companyId: { $exists: false } }] } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
    if ((prior[0]?.total || 0) + parsed.data.amountPaise > payroll.totalPaise) return NextResponse.json({ error: 'Payment exceeds the finalized payroll balance' }, { status: 400 });
  }
  const transaction = await SalaryTransaction.create({ ...parsed.data, date: transactionDate, employee: employee._id, companyId, createdBy: session.user.email || session.user.id });
  if (parsed.data.kind === 'Payment' && payroll) {
    const paid = await SalaryTransaction.aggregate([{ $match: { employee: employee._id, month: parsed.data.month, kind: 'Payment', $or: [{ companyId }, { companyId: { $exists: false } }] } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
    payroll.status = paid[0]?.total >= payroll.totalPaise ? 'Paid' : 'Partially Paid';
    await payroll.save();
  }
  await AuditLog.create({ actor: session.user.email || session.user.id, action: 'salary-transaction.create', entity: 'SalaryTransaction', entityId: String(transaction._id), companyId, changes: { ...parsed.data, employeeId: employee.employeeId } });
  invalidateReportCache();
  return NextResponse.json({ created: true, id: String(transaction._id) }, { status: 201 });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({
    id: z.string().min(1),
    month: z.string().regex(/^\d{4}-\d{2}$/),
    amountPaise: z.number().int().positive(),
    date: z.coerce.date(),
    method: z.string().max(40).optional(),
    remarks: z.string().max(500).optional(),
  }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid transaction', details: parsed.error.flatten() }, { status: 400 });

  const companyId = selectedCompanyId(req);
  await connectDB();
  const transaction: any = await SalaryTransaction.findOne({
    _id: parsed.data.id,
    $or: [{ companyId }, { companyId: { $exists: false } }],
  });
  if (!transaction) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });
  if (transaction.month !== parsed.data.month) {
    return NextResponse.json({ error: 'Transaction month cannot be changed.' }, { status: 400 });
  }

  const transactionMonth = `${parsed.data.date.getUTCFullYear()}-${String(parsed.data.date.getUTCMonth() + 1).padStart(2, '0')}`;
  if (transactionMonth !== parsed.data.month) {
    return NextResponse.json({ error: 'Transaction date must be in the selected payroll month.' }, { status: 400 });
  }

  const employee: any = await Employee.findById(transaction.employee).lean();
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  const assignment = assignmentForDate(employee, parsed.data.date);
  if (!assignment || assignment.companyId !== companyId) {
    return NextResponse.json({ error: 'Transaction date is outside this company assignment.' }, { status: 400 });
  }

  const payroll: any = await Payroll.findOne({
    employee: employee._id,
    month: parsed.data.month,
    $or: [{ companyId }, { companyId: { $exists: false } }],
  });
  if (transaction.kind === 'Payment' && (!payroll || !payroll.finalizedAt)) {
    return NextResponse.json({ error: 'Finalize payroll before editing a payment' }, { status: 409 });
  }
  if (payroll?.finalizedAt && transaction.kind !== 'Payment') {
    return NextResponse.json({ error: 'Reopen finalized payroll before editing salary adjustments' }, { status: 409 });
  }
  if (transaction.kind === 'Payment' && payroll) {
    const prior = await SalaryTransaction.aggregate([
      {
        $match: {
          employee: employee._id,
          month: parsed.data.month,
          kind: 'Payment',
          companyId,
          _id: { $ne: transaction._id },
        },
      },
      { $group: { _id: null, total: { $sum: '$amountPaise' } } },
    ]);
    if ((prior[0]?.total || 0) + parsed.data.amountPaise > payroll.totalPaise) {
      return NextResponse.json({ error: 'Payment exceeds the finalized payroll balance' }, { status: 400 });
    }
  }

  transaction.date = parsed.data.date;
  transaction.amountPaise = parsed.data.amountPaise;
  transaction.method = parsed.data.method || '';
  transaction.remarks = parsed.data.remarks || '';
  await transaction.save();

  if (transaction.kind === 'Payment' && payroll) {
    const paid = await SalaryTransaction.aggregate([
      { $match: { employee: employee._id, month: parsed.data.month, kind: 'Payment', companyId } },
      { $group: { _id: null, total: { $sum: '$amountPaise' } } },
    ]);
    payroll.status = paid[0]?.total >= payroll.totalPaise ? 'Paid' : 'Partially Paid';
    await payroll.save();
  }

  await AuditLog.create({
    actor: session.user.email || session.user.id,
    action: 'salary-transaction.update',
    entity: 'SalaryTransaction',
    entityId: String(transaction._id),
    companyId,
    changes: parsed.data,
  });
  invalidateReportCache();
  return NextResponse.json({ updated: true });
}

export async function DELETE(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({
    id: z.string().min(1),
    month: z.string().regex(/^\d{4}-\d{2}$/),
  }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid transaction', details: parsed.error.flatten() }, { status: 400 });

  const companyId = selectedCompanyId(req);
  await connectDB();
  const transaction: any = await SalaryTransaction.findOne({
    _id: parsed.data.id,
    month: parsed.data.month,
    $or: [{ companyId }, { companyId: { $exists: false } }],
  });
  if (!transaction) return NextResponse.json({ error: 'Transaction not found' }, { status: 404 });

  const payroll: any = await Payroll.findOne({
    employee: transaction.employee,
    month: parsed.data.month,
    $or: [{ companyId }, { companyId: { $exists: false } }],
  });
  if (transaction.kind === 'Payment') {
    if (!payroll || !payroll.finalizedAt) {
      return NextResponse.json({ error: 'Finalize payroll before deleting a payment' }, { status: 409 });
    }
  } else if (payroll?.finalizedAt) {
    return NextResponse.json({ error: 'Reopen finalized payroll before deleting salary adjustments' }, { status: 409 });
  }

  await SalaryTransaction.deleteOne({ _id: transaction._id });

  if (transaction.kind === 'Payment' && payroll) {
    const paid = await SalaryTransaction.aggregate([
      { $match: { employee: transaction.employee, month: parsed.data.month, kind: 'Payment', companyId } },
      { $group: { _id: null, total: { $sum: '$amountPaise' } } },
    ]);
    const paidTotal = paid[0]?.total || 0;
    payroll.status = paidTotal >= payroll.totalPaise ? 'Paid' : paidTotal > 0 ? 'Partially Paid' : 'Pending';
    await payroll.save();
  }

  await AuditLog.create({
    actor: session.user.email || session.user.id,
    action: 'salary-transaction.delete',
    entity: 'SalaryTransaction',
    entityId: String(transaction._id),
    companyId,
    changes: {
      month: parsed.data.month,
      kind: transaction.kind,
      amountPaise: transaction.amountPaise,
      date: transaction.date,
      method: transaction.method,
      remarks: transaction.remarks,
    },
  });
  invalidateReportCache();
  return NextResponse.json({ deleted: true });
}
