import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, AuditLog, Employee, Payroll } from '@/lib/models';
import { assignmentForDate, employeeAssignments } from '@/lib/employee-assignments';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { siteBelongsToCompany } from '@/lib/sites';
import { invalidateReportCache } from '@/lib/report-cache';

const transferForm = z.object({
  companyId: z.string().refine(isCompanyId, 'Choose a company'),
  siteName: z.string().trim().min(1).max(100),
  effectiveFrom: z.coerce.date(),
  dailySalaryPaise: z.number().int().nonnegative(),
});

type Context = { params: Promise<{ employeeId: string }> };

export async function POST(request: Request, context: Context) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = transferForm.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid company, site, transfer date, and salary.', details: parsed.error.flatten() }, { status: 400 });

  await connectDB();
  const { employeeId } = await context.params;
  const sourceCompanyId = selectedCompanyId(request);
  const employee: any = await Employee.findOne({ employeeId, companyId: sourceCompanyId, deletedAt: null });
  if (!employee) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });

  const assignments = employeeAssignments(employee);
  const currentAssignment = assignments.slice().sort((left, right) =>
    new Date(right.effectiveFrom).getTime() - new Date(left.effectiveFrom).getTime(),
  )[0];
  if (!currentAssignment || currentAssignment.companyId !== sourceCompanyId) {
    return NextResponse.json({ error: 'The employee is not currently assigned to the selected company.' }, { status: 409 });
  }
  const effectiveFrom = new Date(Date.UTC(
    parsed.data.effectiveFrom.getUTCFullYear(),
    parsed.data.effectiveFrom.getUTCMonth(),
    parsed.data.effectiveFrom.getUTCDate(),
  ));
  if (effectiveFrom <= new Date(Date.UTC(
    new Date(currentAssignment.effectiveFrom).getUTCFullYear(),
    new Date(currentAssignment.effectiveFrom).getUTCMonth(),
    new Date(currentAssignment.effectiveFrom).getUTCDate(),
  ))) {
    return NextResponse.json({ error: 'Transfer date must be after the current assignment start date.' }, { status: 400 });
  }
  if (!await siteBelongsToCompany(parsed.data.companyId, parsed.data.siteName)) {
    return NextResponse.json({ error: 'Choose a site belonging to the new company.' }, { status: 400 });
  }

  const attendanceAfterTransfer = await Attendance.exists({
    employee: employee._id,
    date: { $gte: effectiveFrom },
  });
  if (attendanceAfterTransfer) {
    return NextResponse.json({ error: 'Attendance already exists on or after this date. Choose a future transfer date or resolve those records first.' }, { status: 409 });
  }
  const transferMonth = `${effectiveFrom.getUTCFullYear()}-${String(effectiveFrom.getUTCMonth() + 1).padStart(2, '0')}`;
  const finalizedPayroll = await Payroll.exists({
    employee: employee._id,
    month: { $gte: transferMonth },
    finalizedAt: { $exists: true, $ne: null },
  });
  if (finalizedPayroll) {
    return NextResponse.json({ error: 'A finalized payroll exists for this or a later month. Reopen it before transferring the employee.' }, { status: 409 });
  }

  const assignmentOnTransferDate = assignmentForDate(employee, effectiveFrom);
  if (!assignmentOnTransferDate) return NextResponse.json({ error: 'No assignment is active on the transfer date.' }, { status: 409 });
  const endDate = new Date(effectiveFrom);
  endDate.setUTCDate(endDate.getUTCDate() - 1);
  if (employee.assignments?.length) {
    const activeAssignment = employee.assignments.id(
      (currentAssignment as any)._id,
    ) || employee.assignments.find((assignment: any) =>
      assignment.companyId === currentAssignment.companyId
      && assignment.siteName === currentAssignment.siteName
      && !assignment.effectiveTo,
    );
    if (!activeAssignment) return NextResponse.json({ error: 'The active assignment could not be updated.' }, { status: 409 });
    activeAssignment.effectiveTo = endDate;
  } else {
    employee.assignments = [{
      companyId: currentAssignment.companyId,
      siteName: currentAssignment.siteName,
      effectiveFrom: currentAssignment.effectiveFrom,
      effectiveTo: endDate,
    }];
  }
  employee.assignments.push({
    companyId: parsed.data.companyId,
    siteName: parsed.data.siteName,
    effectiveFrom,
  });

  employee.rates = employee.rates || [];
  for (const rate of employee.rates) {
    if (!rate.companyId) rate.companyId = sourceCompanyId;
  }
  const transferDateRate = employee.rates.find((rate: any) =>
    rate.companyId === parsed.data.companyId
    && new Date(rate.effectiveFrom).getTime() === effectiveFrom.getTime(),
  );
  if (transferDateRate && transferDateRate.dailySalaryPaise !== parsed.data.dailySalaryPaise) {
    return NextResponse.json({ error: 'A different salary rate already exists for the new company on the transfer date.' }, { status: 409 });
  }
  const otRatePaise = Math.round(parsed.data.dailySalaryPaise / 8);
  if (!transferDateRate) {
    employee.rates.push({
      companyId: parsed.data.companyId,
      dailySalaryPaise: parsed.data.dailySalaryPaise,
      otRatePaise,
      effectiveFrom,
    });
  }
  employee.companyId = parsed.data.companyId;
  employee.siteName = parsed.data.siteName;
  employee.dailySalaryPaise = parsed.data.dailySalaryPaise;
  employee.otRatePaise = otRatePaise;

  await employee.save();
  await Payroll.updateMany(
    { employee: employee._id, companyId: { $exists: false }, month: { $lte: transferMonth } },
    { $set: { companyId: sourceCompanyId } },
  );
  const { SalaryTransaction } = await import('@/lib/models');
  await SalaryTransaction.updateMany(
    {
      employee: employee._id,
      companyId: { $exists: false },
      $or: [
        { date: { $lt: effectiveFrom } },
        { date: { $exists: false }, month: { $lte: transferMonth } },
      ],
    },
    { $set: { companyId: sourceCompanyId } },
  );
  await AuditLog.create({
    actor: session.user.email || session.user.id,
    action: 'employee.transfer',
    entity: 'Employee',
    entityId: String(employee._id),
    companyId: parsed.data.companyId,
    changes: {
      employeeId,
      from: { companyId: currentAssignment.companyId, siteName: currentAssignment.siteName },
      to: { companyId: parsed.data.companyId, siteName: parsed.data.siteName },
      effectiveFrom,
      dailySalaryPaise: parsed.data.dailySalaryPaise,
    },
  });
  invalidateReportCache();
  return NextResponse.json({ transferred: true, employeeId, effectiveFrom });
}
