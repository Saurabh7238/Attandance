import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {calculatePayroll} from './payroll-calc';
import { resolveManualOvertimeHours } from './attendance-calc';

describe('monthly payroll calculation',()=>{
  const employee={joiningDate:new Date('2025-01-01'),dailySalaryPaise:50000,otRatePaise:10000,rates:[{dailySalaryPaise:50000,otRatePaise:10000,effectiveFrom:new Date('2025-01-01')}]};
  it('calculates present, half-day and overtime pay in paise',()=>{
    const rows=[{date:new Date('2025-02-01'),status:'Present',otHours:2},{date:new Date('2025-02-02'),status:'Half Day',otHours:0.5}];
    const result=calculatePayroll(employee,rows,{},[]);
    assert.equal(result.basicPaise,75000);assert.equal(result.otPaise,15625);assert.equal(result.totalPaise,90625);assert.equal(result.present,1);assert.equal(result.half,1);
  });
  it('applies paid day policies and dated rates',()=>{
    const dated={...employee,rates:[...employee.rates,{dailySalaryPaise:60000,otRatePaise:12000,effectiveFrom:new Date('2025-02-02')} ]};
    const rows=[{date:new Date('2025-02-01'),status:'Present',otHours:2},{date:new Date('2025-02-02'),status:'Weekly Off',otHours:1}];
    const unpaid=calculatePayroll(dated,rows,{},[]),paid=calculatePayroll(dated,rows,{paidLeave:true,paidWeeklyOff:true},[]);
    assert.equal(unpaid.basicPaise,50000);assert.equal(paid.basicPaise,110000);
    assert.equal(unpaid.otPaise,20000);
  });
  it('uses company-specific salary rates for a transfer month',()=>{
    const dated={...employee,rates:[
      {companyId:'shree-engineering',dailySalaryPaise:50000,otRatePaise:6250,effectiveFrom:new Date('2025-01-01')},
      {companyId:'green-flow-engineers',dailySalaryPaise:70000,otRatePaise:8750,effectiveFrom:new Date('2025-02-16')},
    ]};
    const rows=[
      {date:new Date('2025-02-15'),status:'Present',otHours:0},
      {date:new Date('2025-02-16'),status:'Present',otHours:0},
    ];
    const shree=calculatePayroll(dated,[rows[0]],{},[],'shree-engineering');
    const greenFlow=calculatePayroll(dated,[rows[1]],{},[],'green-flow-engineers');
    assert.equal(shree.basicPaise,50000);
    assert.equal(greenFlow.basicPaise,70000);
  });
  it('subtracts advances and deductions, and adds bonus',()=>{
    const result=calculatePayroll(employee,[{date:new Date('2025-02-01'),status:'Present',otHours:0}],{},[{kind:'Bonus',amountPaise:5000},{kind:'Advance',amountPaise:2000},{kind:'Deduction',amountPaise:1000}]);
    assert.equal(result.totalPaise,52000);
  });
  it('does not pay recorded overtime for absent, leave, or unmarked days',()=>{
    const statuses=['Absent','Leave','Not Marked'];
    const rows=statuses.map(status=>({date:new Date('2025-02-01'),status,otHours:2}));
    const result=calculatePayroll(employee,rows,{},[]);
    assert.equal(result.otHours,0);
    assert.equal(result.otPaise,0);
  });
  it('keeps whole overtime hours exact when totals are accumulated',()=>{
    const rows=[4,8].map((otHours,index)=>({date:new Date(`2025-02-0${index+1}`),status:'Present',otHours}));
    const result=calculatePayroll(employee,rows,{},[]);
    assert.equal(result.otHours,12);
    assert.equal(result.otPaise,75000);
  });
});

describe('manual overtime hours',()=>{
  it('does not infer OT and preserves existing hours only when the status is unchanged',()=>{
    assert.equal(resolveManualOvertimeHours(undefined,null,'Present'),0);
    assert.equal(resolveManualOvertimeHours(undefined,{status:'Present',otHours:2},'Present'),2);
    assert.equal(resolveManualOvertimeHours(undefined,{status:'Present',otHours:2},'Absent'),0);
    assert.equal(resolveManualOvertimeHours(1.5,{status:'Present',otHours:2},'Present'),1.5);
  });
  it('does not accept manual overtime for statuses that are not eligible',()=>{
    for (const status of ['Absent','Leave','Not Marked']) {
      assert.equal(resolveManualOvertimeHours(2,null,status),0);
      assert.equal(resolveManualOvertimeHours(undefined,{status,otHours:2},status),0);
    }
  });
});
