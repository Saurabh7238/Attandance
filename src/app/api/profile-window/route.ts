import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { AuditLog, Setting } from '@/lib/models';
import { companySettingKey, selectedCompanyId } from '@/lib/companies';
import { invalidateReportCache } from '@/lib/report-cache';

const keyFor = (companyId: ReturnType<typeof selectedCompanyId>) =>
  companySettingKey('profileCorrectionWindow', companyId);

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const companyId = selectedCompanyId(req);
  await connectDB();
  const setting = await Setting.findOne({ key: keyFor(companyId) }).select('value').lean() as any;
  return NextResponse.json({ open: setting?.value?.open !== false });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({ open: z.boolean() }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Choose whether the profile correction window is open or closed.' }, { status: 400 });

  const companyId = selectedCompanyId(req);
  await connectDB();
  await Setting.findOneAndUpdate(
    { key: keyFor(companyId) },
    { $set: { value: { open: parsed.data.open } } },
    { upsert: true, new: true },
  );
  await AuditLog.create({
    actor: session.user.email || session.user.id,
    action: parsed.data.open ? 'profile-correction-window.open' : 'profile-correction-window.close',
    entity: 'Setting',
    companyId,
    changes: { open: parsed.data.open },
  });
  invalidateReportCache();
  return NextResponse.json({ open: parsed.data.open });
}
