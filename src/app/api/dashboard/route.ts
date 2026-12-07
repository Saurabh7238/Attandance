import {NextResponse} from 'next/server';
import {auth} from '@/lib/auth';
import {connectDB} from '@/lib/db';
import {Attendance,Employee,Payroll} from '@/lib/models';

export async function GET(){
  const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});await connectDB();
  const now=new Date(),today=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())),tomorrow=new Date(+today+86400000),month=`${today.getUTCFullYear()}-${String(today.getUTCMonth()+1).padStart(2,'0')}`;
  const keys=Array.from({length:6},(_,i)=>{const d=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()-5+i,1));return`${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`});const monthStart=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()-5,1));
  const [employees,todayRows,trendRows,payrollRows,pending]=await Promise.all([
    Employee.countDocuments({status:'Active',deletedAt:null}),
    Attendance.find({date:{$gte:today,$lt:tomorrow}}).select('status otHours'),
    Attendance.aggregate([{$match:{date:{$gte:monthStart,$lt:tomorrow}}},{$group:{_id:{$dateToString:{format:'%Y-%m',date:'$date'}},present:{$sum:{$cond:[{$eq:['$status','Present']},1,0]}},absent:{$sum:{$cond:[{$eq:['$status','Absent']},1,0]}},half:{$sum:{$cond:[{$eq:['$status','Half Day']},1,0]}},otHours:{$sum:'$otHours'}}}]),
    Payroll.find({month:{$in:keys}}).select('month status totalPaise'),
    Payroll.find({month,status:{$ne:'Paid'}}).select('totalPaise')
  ]);
  const mapped=new Map(trendRows.map((x:any)=>[x._id,x]));const payrollMap=new Map<string,{paid:number;pending:number}>();for(const key of keys)payrollMap.set(key,{paid:0,pending:0});for(const p of payrollRows as any[]){const x=payrollMap.get(p.month);if(x){if(p.status==='Paid')x.paid+=p.totalPaise||0;else x.pending+=p.totalPaise||0}}
  const trend=keys.map(monthKey=>({month:monthKey,...(mapped.get(monthKey)||{present:0,absent:0,half:0,otHours:0}),...(payrollMap.get(monthKey)||{paid:0,pending:0})}));
  const counts={present:todayRows.filter((r:any)=>r.status==='Present').length,absent:todayRows.filter((r:any)=>r.status==='Absent').length,half:todayRows.filter((r:any)=>r.status==='Half Day').length,notMarked:Math.max(0,employees-todayRows.filter((r:any)=>r.status!=='Not Marked').length)};
  return NextResponse.json({employees,...counts,monthlyOT:trend.at(-1)?.otHours||0,payablePaise:pending.reduce((n:number,p:any)=>n+(p.totalPaise||0),0),pendingPayroll:pending.length,trend});
}
