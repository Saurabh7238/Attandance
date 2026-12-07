import {describe,it} from 'node:test';
import assert from 'node:assert/strict';
import {calculatePayroll} from './payroll-calc';
import {overtimeHours} from './attendance-calc';

describe('attendance overtime policy',()=>{
  it('starts overtime after the configured workplace threshold',()=>{
    assert.equal(overtimeHours(9),0);assert.equal(overtimeHours(10),1);assert.equal(overtimeHours(11.5),2.5);assert.equal(overtimeHours(8),0);
  });
  it('does not add overtime for non-working statuses',()=>{
    for(const status of ['Absent','Leave','Weekly Off','Holiday','Not Marked'])assert.equal(overtimeHours(12,9,status),0);
  });
});

describe('monthly payroll calculation',()=>{
  const employee={joiningDate:new Date('2025-01-01'),dailySalaryPaise:50000,otRatePaise:10000,rates:[{dailySalaryPaise:50000,otRatePaise:10000,effectiveFrom:new Date('2025-01-01')}]};
  it('calculates present, half-day and overtime pay in paise',()=>{
    const rows=[{date:new Date('2025-02-01'),status:'Present',otHours:2},{date:new Date('2025-02-02'),status:'Half Day',otHours:0.5}];
    const result=calculatePayroll(employee,rows,{},[]);
    assert.equal(result.basicPaise,75000);assert.equal(result.otPaise,25000);assert.equal(result.totalPaise,100000);assert.equal(result.present,1);assert.equal(result.half,1);
  });
  it('applies paid day policies and dated rates',()=>{
    const dated={...employee,rates:[...employee.rates,{dailySalaryPaise:60000,otRatePaise:12000,effectiveFrom:new Date('2025-02-02')} ]};
    const rows=[{date:new Date('2025-02-01'),status:'Leave',otHours:0},{date:new Date('2025-02-02'),status:'Weekly Off',otHours:0}];
    const unpaid=calculatePayroll(dated,rows,{},[]),paid=calculatePayroll(dated,rows,{paidLeave:true,paidWeeklyOff:true},[]);
    assert.equal(unpaid.basicPaise,0);assert.equal(paid.basicPaise,110000);
  });
  it('subtracts advances and deductions, and adds bonus',()=>{
    const result=calculatePayroll(employee,[{date:new Date('2025-02-01'),status:'Present',otHours:0}],{},[{kind:'Bonus',amountPaise:5000},{kind:'Advance',amountPaise:2000},{kind:'Deduction',amountPaise:1000}]);
    assert.equal(result.totalPaise,52000);
  });
});
