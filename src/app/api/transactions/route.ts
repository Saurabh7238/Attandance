import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, Payroll, SalaryTransaction, AuditLog } from '@/lib/models';

const input = z.object({
  employeeId: z.string().min(1), month: z.string().regex(/^\d{4}-\d{2}$/),
  kind: z.enum(['Bonus','Advance','Deduction','Payment']), amountPaise: z.number().int().positive(),
  date: z.coerce.date().optional(), method: z.string().max(40).optional(), remarks: z.string().max(500).optional()
});

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const month = new URL(req.url).searchParams.get('month');
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  await connectDB();
  const rows = await SalaryTransaction.find({ month }).populate('employee','employeeId name').sort({ createdAt: -1 }).lean();
  return NextResponse.json(rows);
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = input.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid transaction', details: parsed.error.flatten() }, { status: 400 });
  await connectDB();
  const employee = await Employee.findOne({ employeeId: parsed.data.employeeId, deletedAt: null });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  const payroll = await Payroll.findOne({ employee: employee._id, month: parsed.data.month });
  if (parsed.data.kind === 'Payment' && (!payroll || !payroll.finalizedAt)) return NextResponse.json({ error: 'Finalize payroll before recording a payment' }, { status: 409 });
  if (payroll?.finalizedAt && parsed.data.kind !== 'Payment') return NextResponse.json({ error: 'Reopen finalized payroll before changing salary adjustments' }, { status: 409 });
  if (parsed.data.kind === 'Payment' && payroll) {
    const prior = await SalaryTransaction.aggregate([{ $match: { employee: employee._id, month: parsed.data.month, kind: 'Payment' } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
    if ((prior[0]?.total || 0) + parsed.data.amountPaise > payroll.totalPaise) return NextResponse.json({ error: 'Payment exceeds the finalized payroll balance' }, { status: 400 });
  }
  const transaction = await SalaryTransaction.create({ ...parsed.data, employee: employee._id, createdBy: session.user.email || session.user.id });
  if (parsed.data.kind === 'Payment' && payroll) {
    const paid = await SalaryTransaction.aggregate([{ $match: { employee: employee._id, month: parsed.data.month, kind: 'Payment' } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
    payroll.status = paid[0]?.total >= payroll.totalPaise ? 'Paid' : 'Partially Paid';
    await payroll.save();
  }
  await AuditLog.create({ actor: session.user.email || session.user.id, action: 'salary-transaction.create', entity: 'SalaryTransaction', entityId: String(transaction._id), changes: { ...parsed.data, employeeId: employee.employeeId } });
  return NextResponse.json({ created: true, id: String(transaction._id) }, { status: 201 });
}
