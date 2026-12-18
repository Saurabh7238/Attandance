import { isOvertimeAllowed, normalizeOvertimeHours } from './attendance-calc';
import type { CompanyId } from './companies';

type Rate={companyId?:CompanyId;dailySalaryPaise:number;effectiveFrom:Date|string};
export function calculatePayroll(employee:any,records:any[],policy:any,transactions:any[],companyId?:CompanyId){
  const rates:Rate[]=[...(employee.rates||[])]
    .filter(rate=>!companyId||!rate.companyId||rate.companyId===companyId)
    .sort((a,b)=>new Date(a.effectiveFrom).getTime()-new Date(b.effectiveFrom).getTime());
  if(!rates.length)rates.push({dailySalaryPaise:employee.dailySalaryPaise,effectiveFrom:employee.joiningDate});
  const at=(date:Date)=>rates.filter(r=>new Date(r.effectiveFrom)<=date).at(-1)||rates[0];let present=0,half=0,absent=0,leave=0,weeklyOff=0,holiday=0,otQuarterHours=0,basicPaise=0,otPaise=0;
  for(const r of records){const date=new Date(r.date),rate=at(date);let paidDays=0;if(r.status==='Present'){present++;paidDays=1}else if(r.status==='Half Day'){half++;paidDays=.5}else if(r.status==='Absent')absent++;else if(r.status==='Leave'){leave++;if(policy.paidLeave)paidDays=1}else if(r.status==='Weekly Off'){weeklyOff++;if(policy.paidWeeklyOff)paidDays=1}else if(r.status==='Holiday'){holiday++;if(policy.paidHoliday)paidDays=1}basicPaise+=rate.dailySalaryPaise*paidDays;const h=isOvertimeAllowed(r.status)?normalizeOvertimeHours(Number(r.otHours)||0):0;otQuarterHours+=Math.round(h*4);otPaise+=h*rate.dailySalaryPaise/8;}
  const otHours=otQuarterHours/4;
  const sum=(kind:string)=>transactions.filter(t=>t.kind===kind).reduce((n:number,t:any)=>n+Number(t.amountPaise||0),0);basicPaise=Math.round(basicPaise);otPaise=Math.round(otPaise);const bonusPaise=sum('Bonus'),advancesPaise=sum('Advance'),deductionsPaise=sum('Deduction');const totalPaise=Math.max(0,basicPaise+otPaise+bonusPaise-advancesPaise-deductionsPaise);return{present,half,absent,leave,weeklyOff,holiday,otHours,basicPaise,otPaise,bonusPaise,advancesPaise,deductionsPaise,totalPaise,rates:rates.map(r=>({dailySalaryPaise:r.dailySalaryPaise,otRatePaise:Math.round(r.dailySalaryPaise/8),effectiveFrom:r.effectiveFrom}))};
}
