import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, Payroll, SalaryTransaction, AuditLog } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';
import { assignmentForDate, assignmentOverlaps, transactionBelongsToCompany } from '@/lib/employee-assignments';
import { monthSchema } from '@/lib/month-validation';
import { paymentExceedsPayroll } from '@/lib/payment-validation';

const input = z.object({
  employeeId: z.string().min(1),
  month: monthSchema,
  kind: z.enum(['Bonus', 'Advance', 'Deduction', 'Payment']),
  amountPaise: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(100).optional(),
  date: z.coerce.date().optional(),
  method: z.string().max(40).optional(),
  remarks: z.string().max(500).optional(),
});

function isDuplicateKeyError(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'code' in error && error.code === 11000;
}

function paymentFilter(employeeId: unknown, month: string, companyId: string, excludingId?: unknown) {
  return {
    employee: employeeId,
    month,
    kind: 'Payment',
    $or: [{ companyId }, { companyId: { $exists: false } }],
    ...(excludingId ? { _id: { $ne: excludingId } } : {}),
  };
}

async function paidTotal(
  employeeId: unknown,
  month: string,
  companyId: string,
  session: mongoose.ClientSession,
  excludingId?: unknown,
) {
  const rows = await SalaryTransaction.aggregate([
    { $match: paymentFilter(employeeId, month, companyId, excludingId) },
    { $group: { _id: null, total: { $sum: '$amountPaise' } } },
  ]).session(session);
  return Number(rows[0]?.total || 0);
}

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const month = new URL(req.url).searchParams.get('month');
  if (!monthSchema.safeParse(month).success) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  await connectDB();
  const companyId = selectedCompanyId(req);
  const [year, selectedMonth] = month!.split('-').map(Number);
  const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
  const end = new Date(Date.UTC(year, selectedMonth, 1));
  const candidates: any[] = await Employee.find({ status: 'Active', deletedAt: null })
    .select('_id employeeId name companyId siteName joiningDate leavingDate assignments')
    .lean();
  const companyEmployees = candidates.filter(employee => assignmentOverlaps(employee, companyId, start, end));
  const employeeById = new Map(companyEmployees.map(employee => [String(employee._id), employee]));
  const allRows = await SalaryTransaction.find({ month, employee: { $in: companyEmployees.map(employee => employee._id) } })
    .populate('employee', 'employeeId name')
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
  const assignment = assignmentForDate(employee, transactionDate);
  if (!assignment || assignment.companyId !== companyId) {
    return NextResponse.json({ error: 'Transaction date is outside this company assignment.' }, { status: 400 });
  }

  const dbSession = await mongoose.startSession();
  let outcome: { error: string; status: number } | { duplicate: true; id: string } | { created: true; id: string };
  try {
    outcome = await dbSession.withTransaction(async () => {
      if (parsed.data.idempotencyKey) {
        const existing: any = await SalaryTransaction.findOne({
          idempotencyKey: parsed.data.idempotencyKey,
          companyId,
          employee: employee._id,
          month: parsed.data.month,
        }).session(dbSession).lean();
        if (existing) return { duplicate: true as const, id: String(existing._id) };
      }

      const payroll: any = await Payroll.findOne({
        employee: employee._id,
        month: parsed.data.month,
        $or: [{ companyId }, { companyId: { $exists: false } }],
      }).session(dbSession);
      if (parsed.data.kind === 'Payment' && (!payroll || !payroll.finalizedAt)) {
        return { error: 'Finalize payroll before recording a payment', status: 409 };
      }
      if (payroll?.finalizedAt && parsed.data.kind !== 'Payment') {
        return { error: 'Reopen finalized payroll before changing salary adjustments', status: 409 };
      }
      if (parsed.data.kind === 'Payment' && payroll) {
        const priorTotal = await paidTotal(employee._id, parsed.data.month, companyId, dbSession);
        if (paymentExceedsPayroll(priorTotal, parsed.data.amountPaise, Number(payroll.totalPaise))) {
          return { error: 'Payment exceeds the finalized payroll balance', status: 400 };
        }
      }

      const [transaction] = await SalaryTransaction.create([{
        ...parsed.data,
        date: transactionDate,
        employee: employee._id,
        companyId,
        createdBy: session.user.email || session.user.id,
      }], { session: dbSession });

      if (parsed.data.kind === 'Payment' && payroll) {
        const paid = await paidTotal(employee._id, parsed.data.month, companyId, dbSession);
        payroll.status = paid >= payroll.totalPaise ? 'Paid' : 'Partially Paid';
        payroll.markModified('status');
        await payroll.save({ session: dbSession });
      }

      await AuditLog.create([{
        actor: session.user.email || session.user.id,
        action: 'salary-transaction.create',
        entity: 'SalaryTransaction',
        entityId: String(transaction._id),
        companyId,
        changes: {
          created: {
            kind: transaction.kind,
            amountPaise: transaction.amountPaise,
            date: transaction.date,
            method: transaction.method || '',
            remarks: transaction.remarks || '',
          },
          employeeId: employee.employeeId,
        },
      }], { session: dbSession });

      return { created: true as const, id: String(transaction._id) };
    });
  } catch (error) {
    if (parsed.data.idempotencyKey && isDuplicateKeyError(error)) {
      const existing: any = await SalaryTransaction.findOne({
        idempotencyKey: parsed.data.idempotencyKey,
        companyId,
        employee: employee._id,
        month: parsed.data.month,
      }).lean();
      if (existing) return NextResponse.json({ created: true, duplicate: true, id: String(existing._id) });
    }
    throw error;
  } finally {
    await dbSession.endSession();
  }

  if ('error' in outcome) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  if ('duplicate' in outcome) return NextResponse.json({ created: true, duplicate: true, id: outcome.id });
  invalidateReportCache();
  return NextResponse.json({ created: true, id: outcome.id }, { status: 201 });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({
    id: z.string().min(1),
    month: monthSchema,
    amountPaise: z.number().int().positive(),
    date: z.coerce.date(),
    method: z.string().max(40).optional(),
    remarks: z.string().max(500).optional(),
  }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid transaction', details: parsed.error.flatten() }, { status: 400 });

  const companyId = selectedCompanyId(req);
  await connectDB();
  const dbSession = await mongoose.startSession();
  let outcome: { error: string; status: number } | { updated: true };
  try {
    outcome = await dbSession.withTransaction(async () => {
      const transaction: any = await SalaryTransaction.findOne({
        _id: parsed.data.id,
        $or: [{ companyId }, { companyId: { $exists: false } }],
      }).session(dbSession);
      if (!transaction) return { error: 'Transaction not found', status: 404 };
      if (transaction.month !== parsed.data.month) {
        return { error: 'Transaction month cannot be changed.', status: 400 };
      }

      const transactionMonth = `${parsed.data.date.getUTCFullYear()}-${String(parsed.data.date.getUTCMonth() + 1).padStart(2, '0')}`;
      if (transactionMonth !== parsed.data.month) {
        return { error: 'Transaction date must be in the selected payroll month.', status: 400 };
      }

      const employee: any = await Employee.findById(transaction.employee).session(dbSession).lean();
      if (!employee) return { error: 'Employee not found', status: 404 };
      const assignment = assignmentForDate(employee, parsed.data.date);
      if (!assignment || assignment.companyId !== companyId) {
        return { error: 'Transaction date is outside this company assignment.', status: 400 };
      }

      const payroll: any = await Payroll.findOne({
        employee: employee._id,
        month: parsed.data.month,
        $or: [{ companyId }, { companyId: { $exists: false } }],
      }).session(dbSession);
      if (transaction.kind === 'Payment' && (!payroll || !payroll.finalizedAt)) {
        return { error: 'Finalize payroll before editing a payment', status: 409 };
      }
      if (payroll?.finalizedAt && transaction.kind !== 'Payment') {
        return { error: 'Reopen finalized payroll before editing salary adjustments', status: 409 };
      }
      if (transaction.kind === 'Payment' && payroll) {
        const priorTotal = await paidTotal(employee._id, parsed.data.month, companyId, dbSession, transaction._id);
        if (paymentExceedsPayroll(priorTotal, parsed.data.amountPaise, Number(payroll.totalPaise))) {
          return { error: 'Payment exceeds the finalized payroll balance', status: 400 };
        }
      }

      const before = {
        amountPaise: transaction.amountPaise,
        date: transaction.date,
        method: transaction.method || '',
        remarks: transaction.remarks || '',
      };
      transaction.date = parsed.data.date;
      transaction.amountPaise = parsed.data.amountPaise;
      transaction.method = parsed.data.method || '';
      transaction.remarks = parsed.data.remarks || '';
      await transaction.save({ session: dbSession });

      if (transaction.kind === 'Payment' && payroll) {
        const paid = await paidTotal(employee._id, parsed.data.month, companyId, dbSession);
        payroll.status = paid >= payroll.totalPaise ? 'Paid' : 'Partially Paid';
        payroll.markModified('status');
        await payroll.save({ session: dbSession });
      }

      await AuditLog.create([{
        actor: session.user.email || session.user.id,
        action: 'salary-transaction.update',
        entity: 'SalaryTransaction',
        entityId: String(transaction._id),
        companyId,
        changes: {
          amountPaise: { from: before.amountPaise, to: transaction.amountPaise },
          date: { from: before.date, to: transaction.date },
          method: { from: before.method, to: transaction.method },
          remarks: { from: before.remarks, to: transaction.remarks },
        },
      }], { session: dbSession });
      return { updated: true as const };
    });
  } finally {
    await dbSession.endSession();
  }

  if ('error' in outcome) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  invalidateReportCache();
  return NextResponse.json({ updated: true });
}

export async function DELETE(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({
    id: z.string().min(1),
    month: monthSchema,
  }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid transaction', details: parsed.error.flatten() }, { status: 400 });

  const companyId = selectedCompanyId(req);
  await connectDB();
  const dbSession = await mongoose.startSession();
  let outcome: { error: string; status: number } | { deleted: true };
  try {
    outcome = await dbSession.withTransaction(async () => {
      const transaction: any = await SalaryTransaction.findOne({
        _id: parsed.data.id,
        month: parsed.data.month,
        $or: [{ companyId }, { companyId: { $exists: false } }],
      }).session(dbSession);
      if (!transaction) return { error: 'Transaction not found', status: 404 };

      const payroll: any = await Payroll.findOne({
        employee: transaction.employee,
        month: parsed.data.month,
        $or: [{ companyId }, { companyId: { $exists: false } }],
      }).session(dbSession);
      if (transaction.kind === 'Payment') {
        if (!payroll || !payroll.finalizedAt) {
          return { error: 'Finalize payroll before deleting a payment', status: 409 };
        }
      } else if (payroll?.finalizedAt) {
        return { error: 'Reopen finalized payroll before deleting salary adjustments', status: 409 };
      }

      const removed = {
        kind: transaction.kind,
        amountPaise: transaction.amountPaise,
        date: transaction.date,
        method: transaction.method || '',
        remarks: transaction.remarks || '',
      };
      await transaction.deleteOne({ session: dbSession });

      if (transaction.kind === 'Payment' && payroll) {
        const paid = await paidTotal(transaction.employee, parsed.data.month, companyId, dbSession);
        payroll.status = paid >= payroll.totalPaise ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Pending';
        payroll.markModified('status');
        await payroll.save({ session: dbSession });
      }

      await AuditLog.create([{
        actor: session.user.email || session.user.id,
        action: 'salary-transaction.delete',
        entity: 'SalaryTransaction',
        entityId: String(transaction._id),
        companyId,
        changes: { deleted: removed },
      }], { session: dbSession });
      return { deleted: true as const };
    });
  } finally {
    await dbSession.endSession();
  }

  if ('error' in outcome) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  invalidateReportCache();
  return NextResponse.json({ deleted: true });
}
