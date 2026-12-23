'use client';
import{useEffect,useRef,useState,type FormEvent}from'react';
import { LoaderCircle } from 'lucide-react';
import { PageNavigation } from '../page-navigation';
import { notify } from '@/lib/toast';
const current=()=>new Date().toISOString().slice(0,7),today=()=>new Date().toISOString().slice(0,10),money=(n:number)=>`INR ${(n/100).toLocaleString('en-IN',{minimumFractionDigits:2})}`;
export default function PayrollPage(){
 const[month,setMonth]=useState(current()),[rows,setRows]=useState<any[]>([]),[employees,setEmployees]=useState<any[]>([]),[sites,setSites]=useState<string[]>([]),[siteName,setSiteName]=useState(''),[transactionRows,setTransactionRows]=useState<any[]>([]),[editingTransaction,setEditingTransaction]=useState<any>(null),[transactionBusy,setTransactionBusy]=useState(false),[txn,setTxn]=useState<any>({kind:'Advance',amount:'',employeeId:'',remarks:'',method:'Bank transfer',date:today(),idempotencyKey:''});
 const transactionSubmitLock=useRef(false);
 const[employeeSearch,setEmployeeSearch]=useState('');
 const[busyEmployee,setBusyEmployee]=useState('');
 const[loading,setLoading]=useState(true);
 const selectedEmployee=employees.find(employee=>employee.employeeId===txn.employeeId);
 const filteredEmployees=employees.filter(employee=>`${employee.employeeId} ${employee.name}`.toLowerCase().includes(employeeSearch.trim().toLowerCase()));
 async function load(){setLoading(true);try{const r=await fetch(`/api/payroll?month=${month}`);if(r.ok)setRows(await r.json());else notify('Sign in as an administrator to review payroll.','error')}catch{notify('Could not reach the server. Payroll was not loaded.','error')}finally{setLoading(false)}}
 async function loadTransactions(){try{const r=await fetch(`/api/transactions?month=${month}`);if(r.ok)setTransactionRows(await r.json());else setTransactionRows([])}catch{setTransactionRows([])}}
 useEffect(()=>{load();loadTransactions()},[month]);
 useEffect(()=>{fetch(`/api/employees?options=1&month=${month}`).then(async response=>{if(!response.ok)throw new Error('Employees could not be loaded.');return response.json()}).then(data=>setEmployees(data)).catch(()=>notify('Could not load the employee list.','error'))},[month]);
 useEffect(()=>{fetch('/api/sites').then(async response=>{if(!response.ok)throw new Error('Sites could not be loaded.');return response.json()}).then(data=>setSites(data.sites)).catch(()=>notify('Could not load site options for payroll exports.','error'))},[]);
 async function calculate(employeeId:string,finalize:boolean){
  setBusyEmployee(employeeId);
  try{
   const r=await fetch('/api/payroll',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({month,employeeId,finalize})});
   const d=await r.json();
   notify(r.ok?(finalize?'Payroll finalized and locked.':'Salary preview recalculated.'):(d.error||'Payroll action failed.'),r.ok?'success':'error');
   if(r.ok&&d.row)setRows(current=>current.map(row=>row.employeeId===employeeId?d.row:row));
   else if(r.ok)await load();
  }catch{notify('Could not reach the server. Payroll was not changed.','error')}
  finally{setBusyEmployee('')}
 }
 async function reopen(employeeId:string){const reason=prompt('Reason for reopening this finalized payroll?');if(!reason)return;try{const r=await fetch('/api/payroll',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({employeeId,month,action:'reopen',reason})});const d=await r.json();notify(r.ok?'Payroll reopened. Recalculate and finalize after corrections.':d.error||'Payroll could not be reopened.',r.ok?'success':'error');if(r.ok)load()}catch{notify('Could not reach the server. Payroll was not reopened.','error')}}
 async function addTransaction(e:FormEvent){
  e.preventDefault();
  if(transactionSubmitLock.current)return;
  transactionSubmitLock.current=true;
  setTransactionBusy(true);
  try{
   const idempotencyKey=txn.idempotencyKey||crypto.randomUUID();
   const r=await fetch('/api/transactions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...txn,idempotencyKey,amountPaise:Math.round(Number(txn.amount)*100),month})});
   const d=await r.json();
   if(!r.ok)notify(d.error||'Transaction failed.','error');
   else if(d.duplicate)notify('This transaction was already recorded.','success');
   else if(txn.kind==='Payment')notify('Payment recorded.','success');
   else notify('Transaction recorded.','success');
   if(r.ok){setTxn({...txn,amount:'',idempotencyKey:''});await Promise.all([load(),loadTransactions()])}
  }catch{notify('Could not reach the server. The transaction was not recorded.','error')}
  finally{
   transactionSubmitLock.current=false;
   setTransactionBusy(false);
  }
 }
 async function saveTransaction(e:FormEvent){
  e.preventDefault();
  try{
   const r=await fetch('/api/transactions',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...editingTransaction,month,amountPaise:Math.round(Number(editingTransaction.amount)*100)})});
   const d=await r.json();
   if(!r.ok){notify(d.error||'Transaction could not be updated.','error');return}
   notify('Transaction updated.','success');
   setEditingTransaction(null);
   await Promise.all([load(),loadTransactions()]);
  }catch{notify('Could not reach the server. The transaction was not updated.','error')}
 }
 async function deleteTransaction(id:string){
  if(!confirm('Delete this payroll transaction? This action cannot be undone.'))return;
  try{
   const r=await fetch('/api/transactions',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,month})});
   const d=await r.json();
   if(!r.ok){notify(d.error||'Transaction could not be deleted.','error');return}
   notify('Transaction deleted.','success');
   if(editingTransaction?.id===id)setEditingTransaction(null);
   await Promise.all([load(),loadTransactions()]);
  }catch{notify('Could not reach the server. The transaction was not deleted.','error')}
 }
 const exportSite=siteName?`&siteName=${encodeURIComponent(siteName)}`:'';
 return <main className="content"><PageNavigation role="admin" active="/payroll"/><h1 className="title" style={{margin:'14px 0 5px'}}>Salary &amp; payroll</h1><p className="eyebrow">Overtime pay is calculated at daily salary / 8 for each recorded OT hour. Payroll uses the salary rate effective on each attendance date.</p><div className="toolbar"><label className="metric-label">Pay period <input className="input" type="month" value={month} onChange={e=>{const value=e.target.value;setMonth(value);setTxn((prev:any)=>({...prev,date:value===current().slice(0,7)?today():`${value}-01`}));}}/></label><label className="metric-label">Export site <select className="input" value={siteName} onChange={e=>setSiteName(e.target.value)}><option value="">All sites</option>{sites.map(site=><option key={site} value={site}>{site}</option>)}</select></label><a className="button secondary" href={`/api/reports/payroll?month=${month}${exportSite}&preview=1`} target="_blank" rel="noopener noreferrer">Preview Excel</a><a className="button secondary" href={`/api/reports/payroll?month=${month}${exportSite}`}>Export Excel</a><a className="button secondary" href={`/api/reports/pdf?kind=payroll&month=${month}${exportSite}&preview=1`} target="_blank" rel="noopener noreferrer">Preview PDF</a><a className="button secondary" href={`/api/reports/pdf?kind=payroll&month=${month}${exportSite}`}>Export PDF</a></div><p className="metric-note">Site-specific payroll exports include employees assigned to the selected site; the payroll table remains company-wide.</p>
 <section className="card"><div className="table-wrap payroll-table-scroll"><table className="table"><thead><tr><th>EMPLOYEE</th><th>PRESENT</th><th>HALF</th><th>OT HOURS</th><th>BASIC</th><th>OT PAY</th><th>TOTAL SALARY</th><th>ADVANCE</th><th>PAID</th><th>NET BALANCE</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>{rows.map(r=><tr key={r.employeeId}><td><b>{r.name}</b><br/><span className="eyebrow">{r.employeeId}</span><br/><span className="eyebrow">{r.email||'No email'}</span></td><td>{r.present}</td><td>{r.half}</td><td>{Number(r.otHours).toFixed(2)}</td><td>{money(r.basicPaise)}</td><td>{money(r.otPaise)}</td><td>{money(r.totalSalaryPaise||0)}</td><td>{money(r.advancesPaise||0)}</td><td>{money(r.paidPaise||0)}</td><td><b>{money(r.totalPaise)}</b></td><td><span className={`badge ${r.status==='Paid'?'green':r.status==='Partially Paid'?'amber':''}`}>{r.status}{r.finalized?' · Finalized':' · Preview'}</span></td><td><div className="payroll-actions"><a className="button secondary" href={`/api/reports/pdf?kind=payroll&month=${month}&employeeId=${encodeURIComponent(r.employeeId)}&slip=1`} target="_blank" rel="noopener noreferrer">Print slip</a>{r.finalized?<button className="button secondary" disabled={busyEmployee===r.employeeId} onClick={()=>reopen(r.employeeId)}>Reopen</button>:<><button className="button secondary" disabled={busyEmployee===r.employeeId} onClick={()=>calculate(r.employeeId,false)}>{busyEmployee===r.employeeId?'Working…':'Preview'}</button><button className="button" disabled={busyEmployee===r.employeeId} onClick={()=>calculate(r.employeeId,true)}>Finalize</button></>}</div></td></tr>)}</tbody></table>{loading?<div className="payroll-loading" role="status"><LoaderCircle className="animate-spin" size={28} aria-hidden="true"/><span>Loading payroll…</span></div>:!rows.length&&<p style={{padding:24}}>No active employees to calculate.</p>}</div></section>
 {selectedEmployee&&<section className="card payroll-employee-details" style={{marginTop:20}}><div><span className="eyebrow">SELECTED EMPLOYEE</span><h2 className="section-title" style={{margin:'6px 0 0'}}>{selectedEmployee.name} · {selectedEmployee.employeeId}</h2></div><div className="payroll-detail-grid"><div><span>Daily salary</span><b>{money(selectedEmployee.dailySalaryPaise||0)}</b></div><div><span>OT per hour</span><b>{money(selectedEmployee.otRatePaise||0)}</b></div><div><span>Site</span><b>{selectedEmployee.siteName||'Unassigned'}</b></div><div><span>Designation</span><b>{selectedEmployee.designation||'—'}</b></div><div><span>Mobile</span><b>{selectedEmployee.mobile||'—'}</b></div><div><span>Email</span><b>{selectedEmployee.email||'—'}</b></div></div></section>}
 <section className="card" style={{marginTop:20}}><h2 className="section-title">Record an advance or payment</h2><form className="toolbar" onSubmit={addTransaction}><input className="input" type="search" placeholder="Search employee by ID or name" value={employeeSearch} onChange={e=>setEmployeeSearch(e.target.value)} aria-label="Search employee by ID or name"/><select className="input" value={txn.employeeId} onChange={e=>setTxn({...txn,employeeId:e.target.value})} required><option value="">Choose employee</option>{filteredEmployees.map(employee=><option key={employee.employeeId} value={employee.employeeId}>{employee.employeeId} · {employee.name}</option>)}</select><select className="input" value={txn.kind} onChange={e=>setTxn({...txn,kind:e.target.value})}>{[{value:'Advance',label:'Advance'},{value:'Payment',label:'Paid'}].map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select><input className="input" type="number" min="0.01" step=".01" placeholder="Amount INR" value={txn.amount} onChange={e=>setTxn({...txn,amount:e.target.value})} required/><input className="input" type="date" value={txn.date} onChange={e=>setTxn({...txn,date:e.target.value})} required aria-label="Transaction date"/><select className="input" value={txn.method} onChange={e=>setTxn({...txn,method:e.target.value})}><option>Bank transfer</option><option>Cash</option><option>UPI</option><option>Cheque</option></select><input className="input" placeholder="Remarks" value={txn.remarks} onChange={e=>setTxn({...txn,remarks:e.target.value})}/> <button className="button" disabled={transactionBusy} type="submit">{transactionBusy?'Recording…':'Record'}</button></form>{employeeSearch.trim()&&!filteredEmployees.length&&<p className="metric-note">No employees match this search.</p>}<p className="metric-note">Payments require finalized payroll and cannot exceed the remaining balance. Other adjustments require reopening finalized payroll.</p></section>
 <section className="card" style={{marginTop:20}}>
  <h2 className="section-title">Payroll transactions</h2>
  {transactionRows.length?<div className="table-wrap"><table className="table"><thead><tr><th>EMPLOYEE</th><th>TYPE</th><th>DATE</th><th>AMOUNT</th><th>TRANSFER MODE</th><th>REMARKS</th><th>ACTION</th></tr></thead><tbody>{transactionRows.map(row=>{
   const editing=editingTransaction?.id===row._id;
   return <tr key={row._id}>
    <td><b>{row.employee?.name||'Employee'}</b><br/><span className="eyebrow">{row.employee?.employeeId||'—'}</span></td>
    <td>{row.kind==='Payment'?'Paid':row.kind}</td>
    {editing?<><td><input className="input" type="date" value={editingTransaction.date} onChange={e=>setEditingTransaction({...editingTransaction,date:e.target.value})} required/></td><td><input className="input" type="number" min="0.01" step=".01" value={editingTransaction.amount} onChange={e=>setEditingTransaction({...editingTransaction,amount:e.target.value})} required/></td><td><select className="input" value={editingTransaction.method||''} onChange={e=>setEditingTransaction({...editingTransaction,method:e.target.value})}><option value="">Not specified</option><option>Bank transfer</option><option>Cash</option><option>UPI</option><option>Cheque</option></select></td><td><input className="input" value={editingTransaction.remarks||''} onChange={e=>setEditingTransaction({...editingTransaction,remarks:e.target.value})}/></td><td><div className="payroll-actions"><button className="button" form={`edit-${row._id}`} type="submit">Save</button><button className="button secondary" type="button" onClick={()=>setEditingTransaction(null)}>Cancel</button><button className="button danger" type="button" onClick={()=>deleteTransaction(row._id)}>Delete</button></div></td></>:<><td>{row.date?new Date(row.date).toLocaleDateString('en-IN'): '—'}</td><td>{money(row.amountPaise||0)}</td><td>{row.method||'—'}</td><td>{row.remarks||'—'}</td><td><div className="payroll-actions"><button className="button secondary" onClick={()=>setEditingTransaction({id:row._id,date:row.date?.slice(0,10)||'',amount:((row.amountPaise||0)/100).toFixed(2),method:row.method||'',remarks:row.remarks||''})}>Edit</button><button className="button danger" type="button" onClick={()=>deleteTransaction(row._id)}>Delete</button></div></td></>}
   </tr>;
  })}</tbody></table></div>:<p className="eyebrow">No payroll transactions for this month.</p>}
  {editingTransaction&&<form id={`edit-${editingTransaction.id}`} className="payroll-edit-form" onSubmit={saveTransaction}/>}
 </section></main>
}
