import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, AuditLog } from '@/lib/models';
import { resolveManualOvertimeHours } from '@/lib/attendance-calc';
import { selectedCompanyId } from '@/lib/companies';
import { siteBelongsToCompany } from '@/lib/sites';
import { invalidateReportCache } from '@/lib/report-cache';
import { assignmentForDate, attendanceBelongsToCompany, employeeAssignments } from '@/lib/employee-assignments';
import { sendAttendancePushNotifications } from '@/lib/push-notifications';
import { isValidMonth } from '@/lib/month-validation';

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
    if(!isValidMonth(month))return NextResponse.json({error:'month must be YYYY-MM'},{status:400});
    const[y,m]=month.split('-').map(Number);start=new Date(Date.UTC(y,m-1,1));end=new Date(Date.UTC(y,m,1));
  }
  await connectDB();
  let own:any=null;if(session.user.role==='employee'){own=await Employee.findById(session.user.id).select('_id companyId siteName joiningDate leavingDate assignments').lean();if(!own)return NextResponse.json({error:'Unauthorized'},{status:401});}
  const filter:any={date:{$gte:start,$lt:end}};
  let dailyEmployees:any[]|null=null;
  let requestedCompanyId: ReturnType<typeof selectedCompanyId> | null = null;
  let requestedSite: string | null = null;
  if(own)filter.employee=own._id;
  else{
    const companyId=selectedCompanyId(req),siteName=new URL(req.url).searchParams.get('siteName');
    requestedCompanyId=companyId;
    requestedSite=siteName;
    if(siteName&&!await siteBelongsToCompany(companyId,siteName))return NextResponse.json({error:'Choose a site belonging to the selected company'},{status:400});
    const includeEmployees=search.get('includeEmployees')==='1';
    const candidates=await Employee.find({
      ...(includeEmployees?{status:'Active',deletedAt:null}:{}),
    }).select('_id employeeId name companyId siteName joiningDate leavingDate assignments').sort(includeEmployees?{sequence:1}:{_id:1}).lean();
    const employees=candidates.filter((employee:any)=>{
      if(dateValue){
        const assignment=assignmentForDate(employee,start);
        return assignment?.companyId===companyId&&(!siteName||assignment.siteName===siteName);
      }
      return employeeAssignments(employee).some(assignment =>
        assignment.companyId===companyId
        &&(!siteName||assignment.siteName===siteName)
        &&new Date(assignment.effectiveFrom)<end
        &&(!assignment.effectiveTo||new Date(assignment.effectiveTo)>=start),
      );
    });
    if(includeEmployees&&siteName)dailyEmployees=employees.map((employee:any)=>({
      _id:employee._id,employeeId:employee.employeeId,name:employee.name,
    }));
    const companyEmployeeIds=employees.map((employee:any)=>employee._id);
    filter.employee={$in:companyEmployeeIds};
  }
  const rows=await Attendance.find(filter).select('employee companyId date status otHours arrivalTime departureTime employeeConfirmedAt remarks changeReason siteName').populate('employee',session.user.role==='admin'?'employeeId name siteName companyId joiningDate assignments':'employeeId').sort({date:1}).lean();
  if(session.user.role==='employee')return NextResponse.json(rows.map((r:any)=>({
    date:r.date,
    status:r.status,
    otHours:r.otHours,
    remarks:r.remarks||'',
    arrivalTime:r.arrivalTime||'',
    departureTime:r.departureTime||'',
    employeeConfirmedAt:r.employeeConfirmedAt||null,
    companyId:r.companyId||assignmentForDate(own,r.date)?.companyId||null,
    siteName:r.siteName||assignmentForDate(own,r.date)?.siteName||'',
  })));
  const filteredRows=requestedCompanyId
    ? rows.filter((record:any)=>{
      const employee=record.employee&&typeof record.employee==='object'
        ? record.employee
        : null;
      if(record.companyId)return record.companyId===requestedCompanyId&&(!requestedSite||record.siteName===requestedSite);
      if(!employee)return false;
      const assignment=assignmentForDate(employee,start);
      return attendanceBelongsToCompany(employee,record,requestedCompanyId)
        &&(!requestedSite||(record.siteName||assignment?.siteName)===requestedSite);
    })
    : rows;
  const result=filteredRows.map((record:any)=>{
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
  await connectDB();const companyId=selectedCompanyId(req),siteName=new URL(req.url).searchParams.get('siteName');if(!siteName||!await siteBelongsToCompany(companyId,siteName))return NextResponse.json({error:'Choose a valid attendance site'},{status:400});const ids=[...new Set(parsed.data.map(x=>x.employeeId))];  const candidates=await Employee.find({employeeId:{$in:ids},status:'Active',deletedAt:null}).select('_id employeeId joiningDate leavingDate status companyId siteName assignments').lean();
  const employees=candidates.filter((employee:any)=>{const assignment=assignmentForDate(employee,parsed.data[0].date);return assignment?.companyId===companyId&&assignment.siteName===siteName});
  const byId=new Map(employees.map((e:any)=>[e.employeeId,e]));if(ids.some(id=>!byId.has(id)))return NextResponse.json({error:'One or more employees are not assigned to the selected company and site on this date'},{status:400});
  const previousRows:any[]=parsed.data.length?await Attendance.find({$or:parsed.data.map(row=>({employee:byId.get(row.employeeId)._id,date:day(row.date)}))}).lean():[];
  const previousByKey=new Map(previousRows.map((previous:any)=>[`${String(previous.employee)}:${day(previous.date).toISOString()}`,previous]));
  const ops:Parameters<typeof Attendance.bulkWrite>[0]=[];const auditItems:Record<string,unknown>[]=[];const pushNotifications=[];
  for(const row of parsed.data){const emp:any=byId.get(row.employeeId);const date=day(row.date);const assignment=assignmentForDate(emp,date);if(!assignment||assignment.companyId!==companyId||assignment.siteName!==siteName)return NextResponse.json({error:`${row.employeeId} is not assigned to the selected company and site on ${date.toISOString().slice(0,10)}`},{status:400});if(date<day(new Date(emp.joiningDate))||(emp.leavingDate&&date>day(new Date(emp.leavingDate))))return NextResponse.json({error:`Attendance date is outside employment dates for ${row.employeeId}`},{status:400});if(emp.status!=='Active'&&date>=day(new Date(emp.leavingDate||Date.now())))return NextResponse.json({error:`${row.employeeId} is inactive`},{status:400});
    const previous:any=previousByKey.get(`${String(emp._id)}:${date.toISOString()}`);const otHours=resolveManualOvertimeHours(row.otHours,previous,row.status);
    if(row.status!=='Not Marked'&&row.status!==previous?.status)pushNotifications.push({employee:String(emp._id),date:date.toISOString().slice(0,10),status:row.status});
    const history=[...(previous?.history||[])];if(previous)history.push({status:previous.status,workplaceHours:previous.workplaceHours,otHours:previous.otHours,changedBy:previous.changedBy,changedAt:previous.updatedAt||previous.createdAt,reason:previous.changeReason||'Updated attendance'});
    const updatedValues={status:row.status,otHours,arrivalTime:row.arrivalTime||'',departureTime:row.departureTime||'',remarks:row.remarks||'',siteName};
    const previousValues={status:previous?.status||'Not Marked',otHours:Number(previous?.otHours)||0,arrivalTime:previous?.arrivalTime||'',departureTime:previous?.departureTime||'',remarks:previous?.remarks||'',siteName:previous?.siteName||assignment.siteName};
    const changes=Object.fromEntries(Object.keys(updatedValues)
      .filter(field=>updatedValues[field as keyof typeof updatedValues]!==previousValues[field as keyof typeof previousValues])
      .map(field=>[field,{from:previousValues[field as keyof typeof previousValues],to:updatedValues[field as keyof typeof updatedValues]}]));
    ops.push({updateOne:{filter:{employee:emp._id,date},update:{$set:{companyId,siteName,status:row.status,otHours,arrivalTime:row.arrivalTime||null,departureTime:row.departureTime||null,employeeConfirmedAt:null,remarks:row.remarks,changedBy:session.user.email||session.user.id,changeReason:row.otReason,history},$setOnInsert:{employee:emp._id,date}},upsert:true}});
    auditItems.push({
      employeeId:row.employeeId,
      employeeName:emp.name,
      date:date.toISOString(),
      siteName,
      attendanceStatus:row.status,
      previousStatus:previousValues.status,
      changes,
      reason:row.otReason||'',
    });
  }
  const dbSession=await mongoose.startSession();
  try{
    await dbSession.withTransaction(async()=>{
      await Attendance.bulkWrite(ops,{ordered:true,session:dbSession});
      if(auditItems.length)await AuditLog.create([{actor:session.user.email||session.user.id,action:'attendance.bulk-save',entity:'Attendance',companyId,changes:{siteName,rows:auditItems}}],{session:dbSession});
    });
  }catch(error){
    console.error('Attendance and audit changes could not be committed.',error);
    return NextResponse.json({error:'Unable to save attendance and its audit history.'},{status:500});
  }finally{
    await dbSession.endSession();
  }
  invalidateReportCache();
  let pushResult={enabled:Boolean(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY&&process.env.VAPID_SUBJECT),sent:0,failed:0,subscriptions:0,requested:pushNotifications.length};
  try{
    pushResult=await sendAttendancePushNotifications(pushNotifications);
  }catch(error){
    console.error('Attendance saved, but push notifications could not be processed.',error);
    pushResult={...pushResult,failed:pushNotifications.length};
  }
  return NextResponse.json({saved:ops.length,confirmed:true,pushNotifications:pushResult});
}
