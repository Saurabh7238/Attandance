import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, AuditLog } from '@/lib/models';
import { resolveManualOvertimeHours } from '@/lib/attendance-calc';
import { selectedCompanyId } from '@/lib/companies';
import { siteBelongsToCompany } from '@/lib/sites';
import { invalidateReportCache } from '@/lib/report-cache';

const item = z.object({ employeeId:z.string().min(1),date:z.coerce.date(),status:z.enum(['Present','Absent','Half Day','Leave','Weekly Off','Holiday','Not Marked']),otHours:z.number().min(0).max(24).optional(),otReason:z.string().trim().max(300).optional(),arrivalTime:z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal('')),departureTime:z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal('')),remarks:z.string().max(500).optional() });
function day(d:Date){return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));}
export async function GET(req:Request){
  const session=await auth();if(!session?.user)return NextResponse.json({error:'Unauthorized'},{status:401});
  const search=new URL(req.url).searchParams,dateValue=search.get('date'),month=search.get('month');
  let start:Date,end:Date;
  if(dateValue){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dateValue))return NextResponse.json({error:'date must be YYYY-MM-DD'},{status:400});
    const[y,m,d]=dateValue.split('-').map(Number);start=new Date(Date.UTC(y,m-1,d));
    if(start.toISOString().slice(0,10)!==dateValue)return NextResponse.json({error:'date must be a valid calendar date'},{status:400});
    end=new Date(start);end.setUTCDate(end.getUTCDate()+1);
  }else{
    if(!month||!/^\d{4}-\d{2}$/.test(month))return NextResponse.json({error:'month must be YYYY-MM'},{status:400});
    const[y,m]=month.split('-').map(Number);start=new Date(Date.UTC(y,m-1,1));end=new Date(Date.UTC(y,m,1));
  }
  await connectDB();
  let own:any=null;if(session.user.role==='employee'){own=await Employee.findById(session.user.id).select('_id').lean();if(!own)return NextResponse.json({error:'Unauthorized'},{status:401});}
  const filter:any={date:{$gte:start,$lt:end}};
  let dailyEmployees:any[]|null=null;
  if(own)filter.employee=own._id;
  else{
    const companyId=selectedCompanyId(req),siteName=new URL(req.url).searchParams.get('siteName');
    if(siteName&&!await siteBelongsToCompany(companyId,siteName))return NextResponse.json({error:'Choose a site belonging to the selected company'},{status:400});
    const includeEmployees=search.get('includeEmployees')==='1';
    const employeeFilter:any={companyId,...(siteName?{siteName}:{})};
    if(includeEmployees&&siteName)Object.assign(employeeFilter,{status:'Active',deletedAt:null});
    const employees=await Employee.find(employeeFilter).select(includeEmployees?'_id employeeId name': '_id siteName').sort(includeEmployees?{sequence:1}:{_id:1}).lean();
    if(includeEmployees&&siteName)dailyEmployees=employees;
    const companyEmployeeIds=employees.map((employee:any)=>employee._id);
    filter.employee={$in:companyEmployeeIds};
    if(siteName&&!includeEmployees){const legacyEmployeeIds=employees.filter((employee:any)=>employee.siteName===siteName).map((employee:any)=>employee._id);filter.$or=[{siteName},{siteName:{$exists:false},employee:{$in:legacyEmployeeIds}}]}
  }
  const rows=await Attendance.find(filter).select('employee date status otHours arrivalTime departureTime employeeConfirmedAt remarks changeReason siteName').populate('employee',session.user.role==='admin'?'employeeId name siteName':'employeeId').sort({date:1}).lean();
  if(session.user.role==='employee')return NextResponse.json(rows.map((r:any)=>({date:r.date,status:r.status,otHours:r.otHours,remarks:r.remarks||'',arrivalTime:r.arrivalTime||'',departureTime:r.departureTime||'',employeeConfirmedAt:r.employeeConfirmedAt||null})));
  const result=rows.map((record:any)=>{
    const visible={...record};
    delete visible.workplaceHours;
    if(Array.isArray(visible.history))visible.history=visible.history.map((entry:any)=>{
      const historical={...entry};
      delete historical.workplaceHours;
      return historical;
    });
    return visible;
  });
  if(dailyEmployees)return NextResponse.json({employees:dailyEmployees,attendance:result});
  return NextResponse.json(result);
}
export async function POST(req:Request){
  const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});
  const body=await req.json(),parsed=z.array(item).min(1).max(500).safeParse(body);
  if(!parsed.success){
    const issue=parsed.error.issues[0],rowIndex=typeof issue?.path[0]==='number'?issue.path[0]:undefined;
    const row=Array.isArray(body)&&rowIndex!==undefined?body[rowIndex]:null;
    const employeeId=row&&typeof row==='object'&&'employeeId'in row&&typeof row.employeeId==='string'?` (${row.employeeId})`:'';
    const rowLabel=rowIndex===undefined?'':`row ${rowIndex+1}${employeeId} `;
    const field=issue.path.slice(rowIndex===undefined?0:1).join('.')||'payload';
    return NextResponse.json({error:`${rowLabel}${field}: ${issue.message}`,details:parsed.error.flatten()},{status:400});
  }
  const unique=new Set(parsed.data.map(x=>`${x.employeeId}:${day(x.date).toISOString()}`));if(unique.size!==parsed.data.length)return NextResponse.json({error:'Duplicate employee/date rows in this save'},{status:400});
  await connectDB();const companyId=selectedCompanyId(req),siteName=new URL(req.url).searchParams.get('siteName');if(!siteName||!await siteBelongsToCompany(companyId,siteName))return NextResponse.json({error:'Choose a valid attendance site'},{status:400});const ids=[...new Set(parsed.data.map(x=>x.employeeId))];const employees=await Employee.find({employeeId:{$in:ids},companyId,siteName,deletedAt:null}).select('_id employeeId joiningDate leavingDate status').lean();const byId=new Map(employees.map((e:any)=>[e.employeeId,e]));if(ids.some(id=>!byId.has(id)))return NextResponse.json({error:'One or more employees are not assigned to the selected company and site'},{status:400});
  const previousRows:any[]=parsed.data.length?await Attendance.find({$or:parsed.data.map(row=>({employee:byId.get(row.employeeId)._id,date:day(row.date)}))}).lean():[];
  const previousByKey=new Map(previousRows.map((previous:any)=>[`${String(previous.employee)}:${day(previous.date).toISOString()}`,previous]));
  const ops=[];const auditItems=[];
  for(const row of parsed.data){const emp:any=byId.get(row.employeeId);const date=day(row.date);if(date<day(new Date(emp.joiningDate))||(emp.leavingDate&&date>day(new Date(emp.leavingDate))))return NextResponse.json({error:`Attendance date is outside employment dates for ${row.employeeId}`},{status:400});if(emp.status!=='Active'&&date>=day(new Date(emp.leavingDate||Date.now())))return NextResponse.json({error:`${row.employeeId} is inactive`},{status:400});
    const previous:any=previousByKey.get(`${String(emp._id)}:${date.toISOString()}`);const otHours=resolveManualOvertimeHours(row.otHours,previous,row.status);
    const history=[...(previous?.history||[])];if(previous)history.push({status:previous.status,workplaceHours:previous.workplaceHours,otHours:previous.otHours,changedBy:previous.changedBy,changedAt:previous.updatedAt||previous.createdAt,reason:previous.changeReason||'Updated attendance'});
    ops.push({updateOne:{filter:{employee:emp._id,date},update:{$set:{siteName:emp.siteName,status:row.status,otHours,arrivalTime:row.arrivalTime||null,departureTime:row.departureTime||null,employeeConfirmedAt:null,remarks:row.remarks,changedBy:session.user.email||session.user.id,changeReason:row.otReason,history},$setOnInsert:{employee:emp._id,date}},upsert:true}});auditItems.push({employeeId:row.employeeId,date,siteName:emp.siteName,status:row.status,previousStatus:previous?.status,otHours,arrivalTime:row.arrivalTime,departureTime:row.departureTime,reason:row.otReason});
  }
  try{await Attendance.bulkWrite(ops,{ordered:true});}catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Unable to save attendance'},{status:400});}
  await AuditLog.create({actor:session.user.email||session.user.id,action:'attendance.bulk-save',entity:'Attendance',companyId,changes:{siteName,rows:auditItems}});
  invalidateReportCache();
  return NextResponse.json({saved:ops.length,confirmed:true});
}
