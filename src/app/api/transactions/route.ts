import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, Payroll, SalaryTransaction, AuditLog, Setting } from '@/lib/models';
import { companySettingKey, selectedCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';
import { getMonthlyPayrollRegister } from '@/lib/payroll-register';
import { generateSalarySlipPdf } from '@/lib/salary-slip-pdf';
import { emailPaymentPayslip } from '@/lib/payment-email';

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
  const companyEmployees = await Employee.find({ companyId: selectedCompanyId(req) }).select('_id').lean();
  const rows = await SalaryTransaction.find({ month, employee: { $in: companyEmployees.map(employee => employee._id) } }).populate('employee','employeeId name').sort({ createdAt: -1 }).lean();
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
  const employee = await Employee.findOne({ employeeId: parsed.data.employeeId, companyId, deletedAt: null });
  if (!employee) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
  const payroll = await Payroll.findOne({ employee: employee._id, month: parsed.data.month });
  if (parsed.data.kind === 'Payment' && (!payroll || !payroll.finalizedAt)) return NextResponse.json({ error: 'Finalize payroll before recording a payment' }, { status: 409 });
  if (payroll?.finalizedAt && parsed.data.kind !== 'Payment') return NextResponse.json({ error: 'Reopen finalized payroll before changing salary adjustments' }, { status: 409 });
  if (parsed.data.kind === 'Payment' && payroll) {
    const prior = await SalaryTransaction.aggregate([{ $match: { employee: employee._id, month: parsed.data.month, kind: 'Payment' } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
    if ((prior[0]?.total || 0) + parsed.data.amountPaise > payroll.totalPaise) return NextResponse.json({ error: 'Payment exceeds the finalized payroll balance' }, { status: 400 });
  }
  const transaction = await SalaryTransaction.create({ ...parsed.data, date: transactionDate, employee: employee._id, createdBy: session.user.email || session.user.id });
  if (parsed.data.kind === 'Payment' && payroll) {
    const paid = await SalaryTransaction.aggregate([{ $match: { employee: employee._id, month: parsed.data.month, kind: 'Payment' } }, { $group: { _id: null, total: { $sum: '$amountPaise' } } }]);
    payroll.status = paid[0]?.total >= payroll.totalPaise ? 'Paid' : 'Partially Paid';
    await payroll.save();
  }
  await AuditLog.create({ actor: session.user.email || session.user.id, action: 'salary-transaction.create', entity: 'SalaryTransaction', entityId: String(transaction._id), companyId, changes: { ...parsed.data, employeeId: employee.employeeId } });
  invalidateReportCache();
  let paymentEmail: { sent: boolean; reason?: string } | undefined;
  if (parsed.data.kind === 'Payment') {
    let settingsDoc = await Setting.findOne({ key: companySettingKey('application', companyId) }).lean() as any;
    if (!settingsDoc && companyId === 'green-flow-engineers') {
      settingsDoc = await Setting.findOne({ key: 'application' }).lean() as any;
    }
    if ((settingsDoc?.value?.emailPaymentPayslips ?? true) === false) {
      paymentEmail = { sent: false, reason: 'disabled' };
    } else if (!employee.email) {
      paymentEmail = { sent: false, reason: 'no_employee_email' };
    } else {
      try {
        const { rows } = await getMonthlyPayrollRegister(companyId, parsed.data.month, null, employee.employeeId);
        const row = rows[0];
        if (!row) throw new Error('Payroll row not found');
        const pdf = generateSalarySlipPdf(parsed.data.month, row, companyId);
        paymentEmail = await emailPaymentPayslip({
          companyId,
          to: employee.email,
          employeeName: employee.name,
          employeeId: employee.employeeId,
          month: parsed.data.month,
          amountPaise: parsed.data.amountPaise,
          paymentDate: transactionDate,
          method: parsed.data.method,
          pdf,
        });
      } catch {
        paymentEmail = { sent: false, reason: 'send_failed' };
      }
    }
  }
  return NextResponse.json({ created: true, id: String(transaction._id), ...(paymentEmail ? { paymentEmail } : {}) }, { status: 201 });
}
