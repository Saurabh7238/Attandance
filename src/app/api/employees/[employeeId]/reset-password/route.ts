import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { auth } from '@/lib/auth';import { connectDB } from '@/lib/db';import { Employee,AuditLog } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { TEMPORARY_EMPLOYEE_PASSWORD } from '@/lib/employee-credentials';
export async function POST(req:Request,{params}:{params:Promise<{employeeId:string}>}){const s=await auth();if(s?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});const {employeeId}=await params;const companyId=selectedCompanyId(req);await connectDB();const e=await Employee.findOne({employeeId,companyId,deletedAt:null});if(!e)return NextResponse.json({error:'Employee not found in the selected company'},{status:404});const password=TEMPORARY_EMPLOYEE_PASSWORD;e.passwordHash=await bcrypt.hash(password,12);await e.save();await AuditLog.create({actor:s.user.email||s.user.id,action:'employee.password-reset',entity:'Employee',entityId:String(e._id),companyId});return NextResponse.json({employeeId:e.employeeId,password})}
