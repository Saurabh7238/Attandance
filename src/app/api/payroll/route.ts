import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, Payroll, AuditLog, SalaryTransaction } from '@/lib/models';
import { calculatePayroll } from '@/lib/payroll-calc';
import { companySettingKey, selectedCompanyId } from '@/lib/companies';
import { getMonthlyPayrollRegister } from '@/lib/payroll-register';
import { invalidateReportCache } from '@/lib/report-cache';
import { assignmentForDate, assignmentOverlaps, attendanceBelongsToCompany, employeeAssignments, transactionBelongsToCompany } from '@/lib/employee-assignments';
const querySchema = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), employeeId: z.string().optional() });
export async function GET(req: Request) {
  const session = await auth(); if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams)); if (!parsed.success) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  await connectDB();
  const companyId=selectedCompanyId(req);
  const { rows }=await getMonthlyPayrollRegister(companyId,parsed.data.month,null,parsed.data.employeeId,true);
  return NextResponse.json(rows.map(row=>({
    employeeId:row.employeeId,
    name:row.name,
    email:row.email,
    present:row.present,
    half:row.half,
    absent:row.absent,
    leave:row.leave,
    weeklyOff:row.weeklyOff,
    holiday:row.holiday,
    otHours:row.totalOtHours,
    basicPaise:row.attendancePayPaise,
    otPaise:row.otAmountPaise,
    bonusPaise:row.bonusPaise,
    advancesPaise:row.advancesPaise,
    deductionsPaise:row.deductionsPaise,
    totalSalaryPaise:row.totalSalaryPaise,
    totalPaise:row.netPaise,
    paidPaise:row.paidPaise,
    status:row.status,
    finalized:row.finalized,
  })));
}
export async function POST(req: Request) {
  const session=await auth();
  if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});
  const body=z.object({month:z.string().regex(/^\d{4}-\d{2}$/),employeeId:z.string().min(1),finalize:z.boolean().default(false)}).safeParse(await req.json());
  if(!body.success)return NextResponse.json({error:'Invalid payroll request'},{status:400});
  const companyId=selectedCompanyId(req);
  await connectDB();
  const employee:any=await Employee.findOne({
    employeeId:body.data.employeeId,
    status:'Active',
    deletedAt:null,
    $or:[{companyId},{'assignments.companyId':companyId}],
  }).lean();
  if(!employee)return NextResponse.json({error:'Employee not found in the selected company'},{status:404});
  const[y,m]=body.data.month.split('-').map(Number);
  const start=new Date(Date.UTC(y,m-1,1)),end=new Date(Date.UTC(y,m,1));
  if(!assignmentOverlaps(employee,companyId,start,end))return NextResponse.json({error:'Employee had no assignment to this company during the selected month.'},{status:404});
  const [allRecords,allTransactions]=await Promise.all([
    Attendance.find({employee:employee._id,date:{$gte:start,$lt:end}}).lean(),
    SalaryTransaction.find({employee:employee._id,month:body.data.month}).lean(),
  ]);
  const records=allRecords.filter((record:any)=>attendanceBelongsToCompany(employee,record,companyId));
  const transactions=allTransactions.filter((transaction:any)=>transactionBelongsToCompany(employee,transaction,companyId));
  const models=await import('@/lib/models');
  let policyDoc:any=await models.Setting.findOne({key:companySettingKey('application',companyId)}).lean();
  if(!policyDoc&&companyId==='green-flow-engineers')policyDoc=await models.Setting.findOne({key:'application'}).lean();
  const calc=calculatePayroll(employee,records,policyDoc?.value||{},transactions,companyId);
  const assignment=employeeAssignments(employee)
    .filter(item=>item.companyId===companyId
      &&new Date(item.effectiveFrom)<end
      &&(!item.effectiveTo||new Date(item.effectiveTo)>=start))
    .sort((left,right)=>new Date(right.effectiveFrom).getTime()-new Date(left.effectiveFrom).getTime())[0];
  const snapshot={...calc,employeeId:employee.employeeId,name:employee.name,companyId,siteName:assignment?.siteName||''};
  const legacyCompanyId=assignmentForDate(employee,start)?.companyId;
  const existing:any=await Payroll.findOne({
    employee:employee._id,
    month:body.data.month,
    $or:[
      {companyId},
      ...(legacyCompanyId===companyId?[{companyId:{$exists:false}}]:[]),
    ],
  });
  if(existing?.finalizedAt)return NextResponse.json({error:'Payroll is finalized. Reopen it before changing the snapshot.'},{status:409});
  const paid=transactions.filter((t:any)=>t.kind==='Payment').reduce((n:number,t:any)=>n+t.amountPaise,0);
  if(body.data.finalize&&paid>calc.totalPaise)return NextResponse.json({error:'This revised total is below payments already recorded. Resolve the difference before finalizing.'},{status:409});
  const status=paid>=calc.totalPaise&&paid>0?'Paid':paid>0?'Partially Paid':'Pending';
  const payroll=await Payroll.findOneAndUpdate(
    {employee:employee._id,month:body.data.month,$or:[
      {companyId},
      ...(legacyCompanyId===companyId?[{companyId:{$exists:false}}]:[]),
    ]},
    {$set:{companyId,snapshot,totalPaise:calc.totalPaise,status,...(body.data.finalize?{finalizedAt:new Date()}:{})},$push:{audit:{action:body.data.finalize?'finalize':'preview',actor:session.user.email||session.user.id,at:new Date(),snapshot}}},
    {upsert:true,new:true},
  );
  await AuditLog.create({actor:session.user.email||session.user.id,action:body.data.finalize?'payroll.finalize':'payroll.preview',entity:'Payroll',entityId:String(payroll._id),companyId,changes:{month:body.data.month,totalPaise:calc.totalPaise}});
  invalidateReportCache();
  return NextResponse.json({snapshot,finalized:!!payroll.finalizedAt,row:{...snapshot,totalSalaryPaise:calc.basicPaise+calc.otPaise+calc.bonusPaise-calc.deductionsPaise,totalPaise:Math.max(0,calc.totalPaise-paid),paidPaise:paid,status,finalized:!!payroll.finalizedAt}});
}
export async function PATCH(req:Request){
  const session=await auth();
  if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});
  const p=z.object({employeeId:z.string().min(1),month:z.string().regex(/^\d{4}-\d{2}$/),action:z.literal('reopen'),reason:z.string().trim().min(5).max(300)}).safeParse(await req.json());
  if(!p.success)return NextResponse.json({error:'A valid reopen action and reason are required'},{status:400});
  const companyId=selectedCompanyId(req);
  await connectDB();
  const e:any=await Employee.findOne({employeeId:p.data.employeeId,$or:[{companyId},{'assignments.companyId':companyId}]});
  if(!e)return NextResponse.json({error:'Employee not found in the selected company'},{status:404});
  const payroll:any=await Payroll.findOne({employee:e._id,month:p.data.month,$or:[{companyId},{companyId:{$exists:false}}]});
  if(!payroll)return NextResponse.json({error:'Payroll record not found'},{status:404});
  payroll.companyId=companyId;
  payroll.finalizedAt=undefined;
  payroll.audit.push({action:'reopen',reason:p.data.reason,actor:session.user.email||session.user.id,at:new Date()});
  await payroll.save();
  await AuditLog.create({actor:session.user.email||session.user.id,action:'payroll.reopen',entity:'Payroll',entityId:String(payroll._id),companyId,changes:{reason:p.data.reason}});
  invalidateReportCache();
  return NextResponse.json({updated:true,finalized:false})
}
