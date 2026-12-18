import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { AuditLog, Employee } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';
import { assignmentForDate } from '@/lib/employee-assignments';

const rateForm = z.object({
  dailySalaryPaise: z.number().int().nonnegative(),
  effectiveFrom: z.coerce.date(),
});
type Context = { params: Promise<{ employeeId: string }> };

async function employeeForAdmin(request: Request, context: Context) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { employeeId } = await context.params;
  await connectDB();
  const companyId = selectedCompanyId(request);
  const employee: any = await Employee.findOne({
    employeeId,
    deletedAt: null,
    $or: [{ companyId }, { 'assignments.companyId': companyId }],
  });
  if (!employee) return { response: NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 }) };
  for (const rate of employee.rates || []) {
    if (!rate.companyId) rate.companyId = employee.companyId;
  }
  return { employee, actor: session.user.email || session.user.id, companyId };
}

function latestRate(rates: any[]) {
  return [...rates].sort((a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime())[0];
}

function publicRates(rates: any[]) {
  return rates.map(rate => ({
    _id: String(rate._id),
    dailySalaryPaise: rate.dailySalaryPaise,
    otRatePaise: Math.round(rate.dailySalaryPaise / 8),
    effectiveFrom: rate.effectiveFrom,
  }));
}

export async function GET(request: Request, context: Context) {
  const result = await employeeForAdmin(request, context);
  if ('response' in result) return result.response;
  const rates = [...(result.employee.rates || [])]
    .filter((rate: any) => !rate.companyId || rate.companyId === result.companyId)
    .sort((a: any, b: any) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime());
  return NextResponse.json(publicRates(rates));
}

export async function POST(request: Request, context: Context) {
  const result = await employeeForAdmin(request, context);
  if ('response' in result) return result.response;
  const parsed = rateForm.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Enter valid salary rates and an effective date.' }, { status: 400 });
  const { employee, actor, companyId } = result;
  const effectiveFrom = new Date(Date.UTC(parsed.data.effectiveFrom.getUTCFullYear(), parsed.data.effectiveFrom.getUTCMonth(), parsed.data.effectiveFrom.getUTCDate()));
  if (assignmentForDate(employee, effectiveFrom)?.companyId !== companyId) return NextResponse.json({ error: 'The salary rate date must fall within this company assignment.' }, { status: 400 });
  if ((employee.rates || []).some((rate: any) => rate.companyId === companyId && new Date(rate.effectiveFrom).getTime() === effectiveFrom.getTime())) return NextResponse.json({ error: 'A salary rate already exists for that date.' }, { status: 409 });
  employee.rates = employee.rates || [];
  const otRatePaise = Math.round(parsed.data.dailySalaryPaise / 8);
  employee.rates.push({ companyId, dailySalaryPaise: parsed.data.dailySalaryPaise, otRatePaise, effectiveFrom });
  const companyRates = employee.rates.filter((rate: any) => rate.companyId === companyId);
  const latest = latestRate(companyRates as any[]);
  if (employee.companyId === companyId) {
    employee.dailySalaryPaise = latest.dailySalaryPaise;
    employee.otRatePaise = Math.round(latest.dailySalaryPaise / 8);
  }
  await employee.save();
  await AuditLog.create({ actor, action: 'employee.salary-rate.create', entity: 'Employee', entityId: String(employee._id), companyId, changes: parsed.data });
  invalidateReportCache();
  return NextResponse.json({ rates: publicRates(companyRates as any[]) }, { status: 201 });
}

export async function PATCH(request: Request, context: Context) {
  const result = await employeeForAdmin(request, context);
  if ('response' in result) return result.response;
  const parsed = rateForm.safeParse(await request.json());
  const rateId = new URL(request.url).searchParams.get('rateId');
  if (!rateId) return NextResponse.json({ error: 'rateId is required.' }, { status: 400 });
  if (!parsed.success) return NextResponse.json({ error: 'Enter valid salary rates and an effective date.' }, { status: 400 });
  const { employee, actor, companyId } = result;
  const rate = employee.rates?.id(rateId);
  if (!rate) return NextResponse.json({ error: 'Salary rate not found.' }, { status: 404 });
  const effectiveFrom = new Date(Date.UTC(parsed.data.effectiveFrom.getUTCFullYear(), parsed.data.effectiveFrom.getUTCMonth(), parsed.data.effectiveFrom.getUTCDate()));
  if (assignmentForDate(employee, effectiveFrom)?.companyId !== companyId) return NextResponse.json({ error: 'The salary rate date must fall within this company assignment.' }, { status: 400 });
  if ((employee.rates || []).some((item: any) => String(item._id) !== rateId && item.companyId === companyId && new Date(item.effectiveFrom).getTime() === effectiveFrom.getTime())) return NextResponse.json({ error: 'A salary rate already exists for that date.' }, { status: 409 });
  const previous = { dailySalaryPaise: rate.dailySalaryPaise, otRatePaise: rate.otRatePaise, effectiveFrom: rate.effectiveFrom };
  Object.assign(rate, parsed.data, {
    companyId,
    otRatePaise: Math.round(parsed.data.dailySalaryPaise / 8),
    effectiveFrom,
  });
  const companyRates = employee.rates.filter((item: any) => item.companyId === companyId);
  const latest = latestRate(companyRates as any[]);
  if (employee.companyId === companyId) {
    employee.dailySalaryPaise = latest.dailySalaryPaise;
    employee.otRatePaise = Math.round(latest.dailySalaryPaise / 8);
  }
  await employee.save();
  await AuditLog.create({ actor, action: 'employee.salary-rate.update', entity: 'Employee', entityId: String(employee._id), companyId, changes: { previous, updated: parsed.data } });
  invalidateReportCache();
  return NextResponse.json({ rates: publicRates(companyRates as any[]) });
}

export async function DELETE(request: Request, context: Context) {
  const result = await employeeForAdmin(request, context);
  if ('response' in result) return result.response;
  const rateId = new URL(request.url).searchParams.get('rateId');
  if (!rateId) return NextResponse.json({ error: 'rateId is required.' }, { status: 400 });
  const { employee, actor, companyId } = result;
  const rate = employee.rates?.id(rateId);
  if (!rate) return NextResponse.json({ error: 'Salary rate not found.' }, { status: 404 });
  if ((employee.rates?.length || 0) <= 1) return NextResponse.json({ error: 'An employee must keep at least one salary rate.' }, { status: 409 });
  const removed = { dailySalaryPaise: rate.dailySalaryPaise, otRatePaise: rate.otRatePaise, effectiveFrom: rate.effectiveFrom };
  employee.rates?.pull({ _id: rateId });
  const companyRates = employee.rates?.filter((item: any) => item.companyId === companyId) || [];
  if (!companyRates.length) return NextResponse.json({ error: 'An employee must keep at least one salary rate for this company.' }, { status: 409 });
  const latest = latestRate(companyRates as any[]);
  if (employee.companyId === companyId) {
    employee.dailySalaryPaise = latest.dailySalaryPaise;
    employee.otRatePaise = Math.round(latest.dailySalaryPaise / 8);
  }
  await employee.save();
  await AuditLog.create({ actor, action: 'employee.salary-rate.delete', entity: 'Employee', entityId: String(employee._id), companyId, changes: { removed } });
  invalidateReportCache();
  return NextResponse.json({ rates: publicRates(companyRates as any[]) });
}
