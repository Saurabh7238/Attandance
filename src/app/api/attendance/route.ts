import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, AuditLog, Setting } from '@/lib/models';
import {overtimeHours} from '@/lib/attendance-calc';
import { companySettingKey, selectedCompanyId } from '@/lib/companies';

const item = z.object({ employeeId:z.string().min(1),date:z.coerce.date(),status:z.enum(['Present','Absent','Half Day','Leave','Weekly Off','Holiday','Not Marked']),workplaceHours:z.number().min(0).max(24).default(0),otHours:z.number().min(0).max(24).optional(),otReason:z.string().trim().max(300).optional(),remarks:z.string().max(500).optional() }).superRefine((v,ctx)=>{if(v.otHours!==undefined&&!v.otReason)ctx.addIssue({code:'custom',path:['otReason'],message:'Reason required for manual overtime correction'});if(v.status==='Absent'&&v.otHours&&v.otHours>0&&!v.otReason)ctx.addIssue({code:'custom',path:['otReason'],message:'Reason required for overtime on an absent day'});});
function day(d:Date){return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));}
export async function GET(req:Request){
  const session=await auth();if(!session?.user)return NextResponse.json({error:'Unauthorized'},{status:401});const month=new URL(req.url).searchParams.get('month');if(!month||!/^\d{4}-\d{2}$/.test(month))return NextResponse.json({error:'month must be YYYY-MM'},{status:400});
  const[y,m]=month.split('-').map(Number),start=new Date(Date.UTC(y,m-1,1)),end=new Date(Date.UTC(y,m,1));await connectDB();
  let own:any=null;if(session.user.role==='employee'){own=await Employee.findById(session.user.id).select('_id').lean();if(!own)return NextResponse.json({error:'Unauthorized'},{status:401});}
  const filter:any={date:{$gte:start,$lt:end}};if(own)filter.employee=own._id;else{const employees=await Employee.find({companyId:selectedCompanyId(req)}).select('_id').lean();filter.employee={$in:employees.map((employee:any)=>employee._id)}}const rows=await Attendance.find(filter).populate('employee',session.user.role==='admin'?'employeeId name':'employeeId').sort({date:1}).lean();
  if(session.user.role==='employee')return NextResponse.json(rows.map((r:any)=>({date:r.date,status:r.status,workplaceHours:r.workplaceHours,otHours:r.otHours,remarks:r.remarks||''})));
  return NextResponse.json(rows);
}
export async function POST(req:Request){
  const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});const parsed=z.array(item).min(1).max(500).safeParse(await req.json());if(!parsed.success)return NextResponse.json({error:'Invalid attendance rows',details:parsed.error.flatten()},{status:400});
  const unique=new Set(parsed.data.map(x=>`${x.employeeId}:${day(x.date).toISOString()}`));if(unique.size!==parsed.data.length)return NextResponse.json({error:'Duplicate employee/date rows in this save'},{status:400});
  await connectDB();const companyId=selectedCompanyId(req),ids=[...new Set(parsed.data.map(x=>x.employeeId))];const employees=await Employee.find({employeeId:{$in:ids},companyId,deletedAt:null}).select('_id employeeId joiningDate leavingDate status').lean();const byId=new Map(employees.map((e:any)=>[e.employeeId,e]));if(ids.some(id=>!byId.has(id)))return NextResponse.json({error:'One or more employees are not assigned to the selected company'},{status:400});
  let thresholdDoc=await Setting.findOne({key:companySettingKey('attendancePolicy',companyId)}).lean() as any;if(!thresholdDoc&&companyId==='green-flow-engineers')thresholdDoc=await Setting.findOne({key:'attendancePolicy'}).lean() as any;const threshold=Number(thresholdDoc?.value?.otThresholdHours??9);const ops=[];const auditItems=[];
  for(const row of parsed.data){const emp:any=byId.get(row.employeeId);const date=day(row.date);if(date<day(new Date(emp.joiningDate))||(emp.leavingDate&&date>day(new Date(emp.leavingDate))))return NextResponse.json({error:`Attendance date is outside employment dates for ${row.employeeId}`},{status:400});if(emp.status!=='Active'&&date>=day(new Date(emp.leavingDate||Date.now())))return NextResponse.json({error:`${row.employeeId} is inactive`},{status:400});
    const previous:any=await Attendance.findOne({employee:emp._id,date}).lean();const unchangedWork=previous&&previous.status===row.status&&previous.workplaceHours===row.workplaceHours;const otHours=row.otHours??(unchangedWork?(previous.otHours||0):overtimeHours(row.workplaceHours,threshold,row.status));if(row.status==='Absent'&&otHours>0&&!row.otReason)return NextResponse.json({error:'Reason required for overtime on an absent day'},{status:400});
    const history=[...(previous?.history||[])];if(previous)history.push({status:previous.status,workplaceHours:previous.workplaceHours,otHours:previous.otHours,changedBy:previous.changedBy,changedAt:previous.updatedAt||previous.createdAt,reason:previous.changeReason||'Updated attendance'});
    ops.push({updateOne:{filter:{employee:emp._id,date},update:{$set:{status:row.status,workplaceHours:row.workplaceHours,otHours,remarks:row.remarks,changedBy:session.user.email||session.user.id,changeReason:row.otReason,history},$setOnInsert:{employee:emp._id,date}},upsert:true}});auditItems.push({employeeId:row.employeeId,date,status:row.status,previousStatus:previous?.status,otHours,reason:row.otReason});
  }
  try{await Attendance.bulkWrite(ops,{ordered:true});}catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Unable to save attendance'},{status:400});}
  await AuditLog.create({actor:session.user.email||session.user.id,action:'attendance.bulk-save',entity:'Attendance',companyId,changes:auditItems});return NextResponse.json({saved:ops.length,confirmed:true});
}
