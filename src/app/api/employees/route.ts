import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee, AuditLog, Counter, CorrectionRequest } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { siteBelongsToCompany } from '@/lib/sites';

const form = z.object({ name: z.string().trim().min(1).max(120), mobile: z.string().trim().min(7).max(20), email: z.string().email().optional().or(z.literal('')), designation: z.string().max(80).optional(), companyId: z.string().refine(isCompanyId, 'Choose a company'), siteName: z.string().trim().min(1).max(100), joiningDate: z.coerce.date(), dailySalaryPaise: z.number().int().nonnegative(), otRatePaise: z.number().int().nonnegative() });
export async function GET(req:Request) {
  const session = await auth(); if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await connectDB();
  const activeOnly=new URL(req.url).searchParams.get('active')==='1';
  const companyId = selectedCompanyId(req);
  const siteName = new URL(req.url).searchParams.get('siteName');
  const employees = await Employee.find({
    deletedAt: null,
    ...(activeOnly ? { status: 'Active', companyId } : { $or: [{ companyId }, { companyId: null }] }),
    ...(siteName ? { siteName } : {}),
  }).select('-passwordHash').sort({ sequence: 1 }).lean();
  return NextResponse.json(employees);
}
export async function POST(req: Request) {
  const session = await auth(); if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = form.safeParse(await req.json()); if (!parsed.success) return NextResponse.json({ error: 'Invalid employee details', details: parsed.error.flatten() }, { status: 400 });
  await connectDB();
  if (!isCompanyId(parsed.data.companyId) || !await siteBelongsToCompany(parsed.data.companyId, parsed.data.siteName)) return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  const last:any = await Employee.findOne().sort({ sequence: -1 }).select('sequence').lean();
  if (!(await Counter.exists({key:'employee'}))) { try { await Counter.create({key:'employee',value:Math.max(1000,last?.sequence??1000)}); } catch { /* another request initialized the counter */ } }
  const counter = await Counter.findOneAndUpdate({key:'employee'},{$inc:{value:1}},{upsert:true,new:true});
  const sequence = counter.value;
  const password = randomBytes(12).toString('base64url');
  const { name, mobile, joiningDate, dailySalaryPaise, otRatePaise } = parsed.data;
  const employee = await Employee.create({ ...parsed.data, email: parsed.data.email || undefined, sequence, employeeId: `EMP-${sequence}`, passwordHash: await bcrypt.hash(password, 12), rates: [{ dailySalaryPaise, otRatePaise, effectiveFrom: joiningDate }] });
  await AuditLog.create({ actor: session.user.email || session.user.id, action: 'employee.create', entity: 'Employee', entityId: String(employee._id), companyId: employee.companyId });
  return NextResponse.json({ employee: { employeeId: employee.employeeId, name, mobile, joiningDate, status: employee.status, companyId: employee.companyId }, credentials: { employeeId: employee.employeeId, password } }, { status: 201 });
}

const updateForm = z.object({ employeeId:z.string().min(1), name:z.string().trim().min(1).max(120).optional(), mobile:z.string().trim().min(7).max(20).optional(), email:z.string().email().optional().or(z.literal('')), designation:z.string().max(80).optional(), companyId:z.string().refine(isCompanyId, 'Choose a company').optional(), siteName:z.string().trim().min(1).max(100).optional(), joiningDate:z.coerce.date().optional(), leavingDate:z.coerce.date().optional().nullable(), dailySalaryPaise:z.number().int().nonnegative().optional(), otRatePaise:z.number().int().nonnegative().optional(), effectiveFrom:z.coerce.date().optional(), status:z.enum(['Active','Inactive']).optional() });
export async function PATCH(req:Request){
  const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});
  const parsed=updateForm.safeParse(await req.json());if(!parsed.success)return NextResponse.json({error:'Invalid employee update',details:parsed.error.flatten()},{status:400});
  await connectDB();const {employeeId,...changes}=parsed.data;const employee=await Employee.findOne({employeeId,deletedAt:null});if(!employee)return NextResponse.json({error:'Employee not found'},{status:404});
  const targetCompanyId = changes.companyId || employee.companyId;
  if (changes.companyId && changes.companyId !== employee.companyId && !changes.siteName) return NextResponse.json({ error: 'Choose a site when changing the employee company' }, { status: 400 });
  if (changes.siteName && (!isCompanyId(targetCompanyId) || !await siteBelongsToCompany(targetCompanyId, changes.siteName))) return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  const previous={name:employee.name,mobile:employee.mobile,status:employee.status,companyId:employee.companyId,siteName:employee.siteName,dailySalaryPaise:employee.dailySalaryPaise,otRatePaise:employee.otRatePaise};
  const rateChanged=(changes.dailySalaryPaise!==undefined&&changes.dailySalaryPaise!==employee.dailySalaryPaise)||(changes.otRatePaise!==undefined&&changes.otRatePaise!==employee.otRatePaise);
  if(rateChanged){employee.rates=employee.rates||[];const rawEffective=changes.effectiveFrom||new Date();const effectiveFrom=new Date(Date.UTC(rawEffective.getUTCFullYear(),rawEffective.getUTCMonth(),rawEffective.getUTCDate()));if(employee.rates.some((r:any)=>new Date(r.effectiveFrom).getTime()===effectiveFrom.getTime()))return NextResponse.json({error:'A rate already exists for that effective date'},{status:409});employee.rates.push({dailySalaryPaise:changes.dailySalaryPaise??employee.dailySalaryPaise,otRatePaise:changes.otRatePaise??employee.otRatePaise,effectiveFrom});if(changes.dailySalaryPaise!==undefined)employee.dailySalaryPaise=changes.dailySalaryPaise;if(changes.otRatePaise!==undefined)employee.otRatePaise=changes.otRatePaise;}
  const {dailySalaryPaise,otRatePaise,effectiveFrom,...other}=changes;Object.assign(employee,other);if(other.email==='')employee.email=undefined as any;await employee.save();if(previous.companyId!==employee.companyId&&employee.companyId)await CorrectionRequest.updateMany({employee:employee._id},{$set:{companyId:employee.companyId}});
  await AuditLog.create({actor:session.user.email||session.user.id,action:'employee.update',entity:'Employee',entityId:String(employee._id),companyId:employee.companyId,changes:{previous,updated:changes}});return NextResponse.json({employee:await Employee.findById(employee._id).select('-passwordHash').lean()});
}
export async function DELETE(req:Request){const session=await auth();if(session?.user?.role!=='admin')return NextResponse.json({error:'Unauthorized'},{status:401});const body=z.object({employeeId:z.string().min(1)}).safeParse(await req.json());if(!body.success)return NextResponse.json({error:'employeeId required'},{status:400});await connectDB();const e=await Employee.findOneAndUpdate({employeeId:body.data.employeeId,deletedAt:null},{$set:{status:'Inactive',deletedAt:new Date()}},{new:true}).select('employeeId companyId');if(!e)return NextResponse.json({error:'Employee not found'},{status:404});await AuditLog.create({actor:session.user.email||session.user.id,action:'employee.soft-delete',entity:'Employee',entityId:String(e._id),companyId:e.companyId});return NextResponse.json({deleted:true});}
