import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, Attendance, Payroll, SalaryTransaction, AuditLog, Counter, CorrectionRequest } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { siteBelongsToCompany } from '@/lib/sites';
import { invalidateReportCache } from '@/lib/report-cache';
import { TEMPORARY_EMPLOYEE_PASSWORD } from '@/lib/employee-credentials';
import { capitalizeWords } from '@/lib/text-format';
import { assignmentOverlaps, employeeAssignments } from '@/lib/employee-assignments';
import { isValidMonth } from '@/lib/month-validation';

const form = z.object({ name: z.string().trim().min(1).max(120), mobile: z.string().trim().min(7).max(20), email: z.string().email().optional().or(z.literal('')), designation: z.string().max(80).optional(), companyId: z.string().refine(isCompanyId, 'Choose a company'), siteName: z.string().trim().min(1).max(100), joiningDate: z.coerce.date(), dailySalaryPaise: z.number().int().nonnegative() });
export async function GET(req:Request) {
  const session = await auth(); if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await connectDB();
  const search = new URL(req.url).searchParams;
  const activeOnly = search.get('active') === '1';
  const deletedOnly = search.get('deleted') === '1';
  const companyId = selectedCompanyId(req);
  const siteName = search.get('siteName');
  const month = search.get('month');
  if (month && !isValidMonth(month)) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  const rangeStart = month && isValidMonth(month)
    ? new Date(`${month}-01T00:00:00.000Z`)
    : new Date();
  const rangeEnd = month && isValidMonth(month)
    ? new Date(Date.UTC(rangeStart.getUTCFullYear(), rangeStart.getUTCMonth() + 1, 1))
    : new Date(rangeStart.getTime() + 24 * 60 * 60 * 1000);
  if (search.get('options') === '1') {
    const candidates = await Employee.find({
      status: 'Active',
      deletedAt: null,
    }).select('employeeId name mobile email designation dailySalaryPaise otRatePaise siteName companyId assignments rates joiningDate leavingDate').sort({ sequence: 1 }).lean() as any[];
    const employees = candidates.filter(employee =>
      assignmentOverlaps(employee, companyId, rangeStart, rangeEnd)
      && (!siteName || employeeAssignments(employee).some(assignment =>
        assignment.companyId === companyId
        && assignment.siteName === siteName
        && new Date(assignment.effectiveFrom) < rangeEnd
        && (!assignment.effectiveTo || new Date(assignment.effectiveTo) >= rangeStart),
      )),
    );
    return NextResponse.json(employees.map(employee => {
      const assignment = employeeAssignments(employee)
        .filter(item => item.companyId === companyId
          && (!siteName || item.siteName === siteName)
          && new Date(item.effectiveFrom) < rangeEnd
          && (!item.effectiveTo || new Date(item.effectiveTo) >= rangeStart))
        .sort((left, right) => new Date(right.effectiveFrom).getTime() - new Date(left.effectiveFrom).getTime())[0];
      const rates = (employee.rates || [])
        .filter((rate: any) => (!rate.companyId || rate.companyId === companyId) && new Date(rate.effectiveFrom) < rangeEnd)
        .sort((left: any, right: any) => new Date(right.effectiveFrom).getTime() - new Date(left.effectiveFrom).getTime());
      const dailySalaryPaise = rates[0]?.dailySalaryPaise ?? employee.dailySalaryPaise;
      return {
        ...employee,
        companyId,
        siteName: assignment?.siteName || '',
        dailySalaryPaise,
        otRatePaise: Math.round(dailySalaryPaise / 8),
      };
    }));
  }
  const candidates = await Employee.find({
    ...(deletedOnly ? { deletedAt: { $ne: null } } : { deletedAt: null }),
    ...(activeOnly ? { status: 'Active' } : {}),
  }).select('-passwordHash').sort({ sequence: 1 }).lean() as any[];
  const employees = candidates.filter(employee =>
    assignmentOverlaps(employee, companyId, rangeStart, rangeEnd)
    || (!employee.assignments?.length && (employee.companyId === companyId || !employee.companyId)),
  ).filter(employee =>
    !siteName || employeeAssignments(employee).some(assignment =>
      assignment.companyId === companyId && assignment.siteName === siteName,
    ),
  );
  return NextResponse.json(employees);
}
export async function POST(req: Request) {
  const session = await auth(); if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = form.safeParse(await req.json()); if (!parsed.success) return NextResponse.json({ error: 'Invalid employee details', details: parsed.error.flatten() }, { status: 400 });
  await connectDB();
  if (!isCompanyId(parsed.data.companyId) || !await siteBelongsToCompany(parsed.data.companyId, parsed.data.siteName)) return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  const last:any = await Employee.findOne().sort({ sequence: -1 }).select('sequence').lean();
  if (!(await Counter.exists({key:'employee'}))) { try { await Counter.create({key:'employee',value:Math.max(1000,last?.sequence??1000)}); } catch { /* another request initialized the counter */ } }
  const counter = await Counter.findOneAndUpdate({key:'employee'},{$inc:{value:1}},{upsert:true,new:true});
  const sequence = counter.value;
  const password = TEMPORARY_EMPLOYEE_PASSWORD;
  const { name, mobile, joiningDate, dailySalaryPaise } = parsed.data;
  const otRatePaise = Math.round(dailySalaryPaise / 8);
  const employee = await Employee.create({
    ...parsed.data,
    otRatePaise,
    email: parsed.data.email || undefined,
    sequence,
    employeeId: `EMP-${sequence}`,
    passwordHash: await bcrypt.hash(password, 12),
    assignments: [{ companyId: parsed.data.companyId, siteName: parsed.data.siteName, effectiveFrom: joiningDate }],
    rates: [{ companyId: parsed.data.companyId, dailySalaryPaise, otRatePaise, effectiveFrom: joiningDate }],
  });
  await AuditLog.create({ actor: session.user.email || session.user.id, action: 'employee.create', entity: 'Employee', entityId: String(employee._id), companyId: employee.companyId });
  invalidateReportCache();
  return NextResponse.json({ employee: { employeeId: employee.employeeId, name, mobile, joiningDate, status: employee.status, companyId: employee.companyId }, credentials: { employeeId: employee.employeeId, password } }, { status: 201 });
}

const updateForm = z.object({
  employeeId:z.string().min(1),
  name:z.string().trim().min(1).max(120).optional(),
  mobile:z.string().trim().min(7).max(20).optional(),
  email:z.string().email().optional().or(z.literal('')),
  aadhaar:z.string().trim().regex(/^\d{12}$/, 'Aadhar number must contain 12 digits').optional().or(z.literal('')),
  bankAccountNumber:z.string().trim().regex(/^\d{6,18}$/, 'Account number must contain 6 to 18 digits').optional().or(z.literal('')),
  bankAccountHolderName:z.string().trim().min(1).max(120).optional().or(z.literal('')),
  bankName:z.string().trim().min(1).max(120).transform(capitalizeWords).optional().or(z.literal('')),
  bankBranch:z.string().trim().min(1).max(120).optional().or(z.literal('')),
  ifscCode:z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC code').optional().or(z.literal('')),
  designation:z.string().max(80).optional(),
  companyId:z.string().refine(isCompanyId, 'Choose a company').optional(),
  siteName:z.string().trim().min(1).max(100).optional(),
  joiningDate:z.coerce.date().optional(),
  leavingDate:z.coerce.date().optional().nullable(),
  dailySalaryPaise:z.number().int().nonnegative().optional(),
  effectiveFrom:z.coerce.date().optional(),
  status:z.enum(['Active','Inactive','Deleted']).optional(),
});
export async function PATCH(req:Request){
  const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});
  const parsed=updateForm.safeParse(await req.json());if(!parsed.success)return NextResponse.json({error:'Invalid employee update',details:parsed.error.flatten()},{status:400});
  await connectDB();const {employeeId,...changes}=parsed.data;const employee=await Employee.findOne({employeeId,deletedAt:null});if(!employee)return NextResponse.json({error:'Employee not found'},{status:404});
  if ((changes.companyId && changes.companyId !== employee.companyId) || (changes.siteName && changes.siteName !== employee.siteName)) {
    return NextResponse.json({ error: 'Use Transfer employee to change company or site so history and payroll remain correct.' }, { status: 409 });
  }
  const targetCompanyId = changes.companyId || employee.companyId;
  if (changes.companyId && changes.companyId !== employee.companyId && !changes.siteName) return NextResponse.json({ error: 'Choose a site when changing the employee company' }, { status: 400 });
  if (changes.siteName && (!isCompanyId(targetCompanyId) || !await siteBelongsToCompany(targetCompanyId, changes.siteName))) return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  const previous={name:employee.name,mobile:employee.mobile,status:employee.status,companyId:employee.companyId,siteName:employee.siteName,dailySalaryPaise:employee.dailySalaryPaise,otRatePaise:employee.otRatePaise};
  const rateChanged=changes.dailySalaryPaise!==undefined&&changes.dailySalaryPaise!==employee.dailySalaryPaise;
  if(rateChanged){employee.rates=employee.rates||[];const rawEffective=changes.effectiveFrom||new Date();const effectiveFrom=new Date(Date.UTC(rawEffective.getUTCFullYear(),rawEffective.getUTCMonth(),rawEffective.getUTCDate()));if(employee.rates.some((r:any)=>new Date(r.effectiveFrom).getTime()===effectiveFrom.getTime()))return NextResponse.json({error:'A rate already exists for that effective date'},{status:409});const dailySalaryPaise=changes.dailySalaryPaise??employee.dailySalaryPaise;const otRatePaise=Math.round(dailySalaryPaise/8);employee.rates.push({dailySalaryPaise,otRatePaise,effectiveFrom});employee.dailySalaryPaise=dailySalaryPaise;employee.otRatePaise=otRatePaise;}
  const {dailySalaryPaise,effectiveFrom,status,...other}=changes;Object.assign(employee,other);
  if (status === 'Deleted') { employee.status = 'Inactive'; employee.deletedAt = new Date(); }
  else if (status) {
    employee.status = status;
    if (status === 'Active') employee.leavingDate = undefined;
  }
  if(other.email==='')employee.email=undefined as any;
  const optionalSensitiveFields=['aadhaar','bankAccountNumber','bankAccountHolderName','bankName','bankBranch','ifscCode'] as const;
  optionalSensitiveFields.forEach(field=>{if(other[field]==='')employee[field]=undefined;});
  await employee.save();if(previous.companyId!==employee.companyId&&employee.companyId)await CorrectionRequest.updateMany({employee:employee._id},{$set:{companyId:employee.companyId}});
  const updated=Object.fromEntries(Object.entries(changes).filter(([field])=>!optionalSensitiveFields.includes(field as typeof optionalSensitiveFields[number])));
  await AuditLog.create({actor:session.user.email||session.user.id,action:'employee.update',entity:'Employee',entityId:String(employee._id),companyId:employee.companyId,changes:{previous,updated}});
  invalidateReportCache();
  return NextResponse.json({employee:await Employee.findById(employee._id).select('-passwordHash').lean()});
}
export async function DELETE(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({ employeeId: z.string().min(1) }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'employeeId required' }, { status: 400 });

  await connectDB();
  const companyId = selectedCompanyId(req);
  const dbSession = await mongoose.startSession();
  let employeeFound = false;
  let deletedCounts = { attendance: 0, payroll: 0, transactions: 0, correctionRequests: 0 };

  try {
    await dbSession.withTransaction(async () => {
      const employee = await Employee.findOne({
        employeeId: parsed.data.employeeId,
        $or: [{ companyId }, { companyId: null }, { companyId: { $exists: false } }],
      }).select('employeeId sequence').session(dbSession);
      if (!employee) return;
      employeeFound = true;

      const [attendanceRows, payrollRows, transactionRows, correctionRows] = await Promise.all([
        Attendance.find({ employee: employee._id }).select('_id').session(dbSession).lean(),
        Payroll.find({ employee: employee._id }).select('_id').session(dbSession).lean(),
        SalaryTransaction.find({ employee: employee._id }).select('_id').session(dbSession).lean(),
        CorrectionRequest.find({ employee: employee._id }).select('_id').session(dbSession).lean(),
      ]);
      const relatedAuditIds = [
        String(employee._id),
        ...attendanceRows.map(row => String(row._id)),
        ...payrollRows.map(row => String(row._id)),
        ...transactionRows.map(row => String(row._id)),
        ...correctionRows.map(row => String(row._id)),
      ];

      await AuditLog.updateMany(
        { 'changes.rows.employeeId': employee.employeeId },
        { $pull: { 'changes.rows': { employeeId: employee.employeeId } } },
        { session: dbSession },
      );
      await AuditLog.deleteMany({
        $or: [
          { entityId: { $in: relatedAuditIds } },
          { actor: employee.employeeId },
        ],
      }, { session: dbSession });
      await AuditLog.deleteMany({
        action: 'attendance.bulk-save',
        'changes.rows': { $size: 0 },
      }, { session: dbSession });

      const [attendanceResult, payrollResult, transactionResult, correctionResult] = await Promise.all([
        Attendance.deleteMany({ employee: employee._id }, { session: dbSession }),
        Payroll.deleteMany({ employee: employee._id }, { session: dbSession }),
        SalaryTransaction.deleteMany({ employee: employee._id }, { session: dbSession }),
        CorrectionRequest.deleteMany({ employee: employee._id }, { session: dbSession }),
      ]);
      await Employee.deleteOne({ _id: employee._id }, { session: dbSession });
      await Counter.findOneAndUpdate(
        { key: 'employee', value: employee.sequence },
        { $inc: { value: -1 } },
        { session: dbSession },
      );
      deletedCounts = {
        attendance: attendanceResult.deletedCount,
        payroll: payrollResult.deletedCount,
        transactions: transactionResult.deletedCount,
        correctionRequests: correctionResult.deletedCount,
      };
    });
  } catch (error) {
    console.error('Permanent employee deletion failed', error);
    return NextResponse.json({
      error: 'Employee data was not permanently deleted. Check database transaction support and try again.',
    }, { status: 500 });
  } finally {
    await dbSession.endSession();
  }

  if (!employeeFound) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
  invalidateReportCache();
  return NextResponse.json({ deleted: true, deletedCounts });
}
