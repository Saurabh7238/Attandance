import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { AuditLog } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await connectDB();
  const limit = Math.min(200, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 100));
  return NextResponse.json(await AuditLog.find({ companyId: selectedCompanyId(req) }).sort({ createdAt: -1 }).limit(limit).lean());
}
