import {NextResponse} from 'next/server';
import {auth} from '@/lib/auth';
import {connectDB} from '@/lib/db';
import {Attendance,Employee,Payroll} from '@/lib/models';

export async function GET(){
  const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});await connectDB();
  const now=new Date(),today=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())),tomorrow=new Date(+today+86400000),month=`${today.getUTCFullYear()}-${String(today.getUTCMonth()+1).padStart(2,'0')}`;
  const keys=Array.from({length:6},(_,i)=>{const d=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()-5+i,1));return`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`});const monthStart=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()-5,1));
  const [activeEmployees,trendRows,payrollRows]=await Promise.all([
    Employee.find({status:'Active',deletedAt:null}).select('_id').lean(),
    Attendance.aggregate([{$match:{date:{$gte:monthStart,$lt:tomorrow}}},{$group:{_id:{$dateToString:{format:'%Y-%m',date:'$date'}},present:{$sum:{$cond:[{$eq:['$status','Present']},1,0]}},absent:{$sum:{$cond:[{$eq:['$status','Absent']},1,0]}},half:{$sum:{$cond:[{$eq:['$status','Half Day']},1,0]}},otHours:{$sum:'$otHours'}}}]),
    Payroll.find({month:{$in:keys}}).select('employee month status totalPaise').lean()
  ]);
  const activeIds=activeEmployees.map((employee:any)=>employee._id);
  const activeIdSet=new Set(activeIds.map((id:any)=>String(id)));
  const [todayRows,monthRows,pending]=await Promise.all([
    Attendance.find({employee:{$in:activeIds},date:{$gte:today,$lt:tomorrow}}).select('status'),
    Attendance.find({employee:{$in:activeIds},date:{$gte:new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),1)),$lt:tomorrow}}).select('status otHours'),
    Payroll.find({employee:{$in:activeIds},month,status:{$ne:'Paid'}}).select('totalPaise').lean()
  ]);
  const mapped=new Map(trendRows.map((x:any)=>[x._id,x]));const payrollMap=new Map<string,{paid:number;pending:number}>();for(const key of keys)payrollMap.set(key,{paid:0,pending:0});for(const p of payrollRows as any[]){const x=payrollMap.get(p.month);if(x){if(p.month===month&&!activeIdSet.has(String(p.employee)))continue;if(p.status==='Paid')x.paid+=p.totalPaise||0;else x.pending+=p.totalPaise||0}}
  const currentMonthTrend={present:monthRows.filter((r:any)=>r.status==='Present').length,absent:monthRows.filter((r:any)=>r.status==='Absent').length,half:monthRows.filter((r:any)=>r.status==='Half Day').length,otHours:monthRows.reduce((n:number,r:any)=>n+(r.otHours||0),0)};
  const trend=keys.map(monthKey=>({month:monthKey,...(monthKey===month?currentMonthTrend:(mapped.get(monthKey)||{present:0,absent:0,half:0,otHours:0})),...(payrollMap.get(monthKey)||{paid:0,pending:0})}));
  const counts={present:todayRows.filter((r:any)=>r.status==='Present').length,absent:todayRows.filter((r:any)=>r.status==='Absent').length,half:todayRows.filter((r:any)=>r.status==='Half Day').length,notMarked:Math.max(0,activeEmployees.length-todayRows.filter((r:any)=>r.status!=='Not Marked').length)};
  return NextResponse.json({employees:activeEmployees.length,...counts,monthlyOT:currentMonthTrend.otHours,payablePaise:pending.reduce((n:number,p:any)=>n+(p.totalPaise||0),0),pendingPayroll:pending.length,trend});
}
