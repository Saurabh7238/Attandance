import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, AuditLog } from '@/lib/models';
export async function GET(){const s=await auth();if(!s?.user)return NextResponse.json({error:'Unauthorized'},{status:401});if(s.user.role==='admin')return NextResponse.json({name:s.user.name,email:s.user.email,role:'admin'});await connectDB();const e=await Employee.findById(s.user.id).select('employeeId name mobile email designation joiningDate status dailySalaryPaise otRatePaise').lean();if(!e)return NextResponse.json({error:'Profile not found'},{status:404});return NextResponse.json(e)}
export async function PATCH(req:Request){const s=await auth();if(s?.user?.role!=='employee')return NextResponse.json({error:'Unauthorized'},{status:401});const p=z.object({currentPassword:z.string().min(1),newPassword:z.string().min(12).max(128)}).safeParse(await req.json());if(!p.success)return NextResponse.json({error:'New password must contain at least 12 characters'},{status:400});await connectDB();const e=await Employee.findById(s.user.id).select('+passwordHash');if(!e||!await bcrypt.compare(p.data.currentPassword,e.passwordHash))return NextResponse.json({error:'Current password is incorrect'},{status:400});e.passwordHash=await bcrypt.hash(p.data.newPassword,12);await e.save();await AuditLog.create({actor:e.employeeId,action:'employee.password-change',entity:'Employee',entityId:String(e._id),companyId:e.companyId});return NextResponse.json({changed:true})}
