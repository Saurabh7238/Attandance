import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { auth } from '@/lib/auth';import { connectDB } from '@/lib/db';import { Employee,AuditLog } from '@/lib/models';
export async function POST(_req:Request,{params}:{params:Promise<{employeeId:string}>}){const s=await auth();if(s?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});const {employeeId}=await params;await connectDB();const e=await Employee.findOne({employeeId,deletedAt:null});if(!e)return NextResponse.json({error:'Employee not found'},{status:404});const password=randomBytes(12).toString('base64url');e.passwordHash=await bcrypt.hash(password,12);await e.save();await AuditLog.create({actor:s.user.email||s.user.id,action:'employee.password-reset',entity:'Employee',entityId:String(e._id)});return NextResponse.json({employeeId:e.employeeId,password})}
