import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { AuditLog, Site } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { companySites, defaultSites, normalizeSiteName } from '@/lib/sites';
import { invalidateReportCache } from '@/lib/report-cache';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const requestedCompanyId = new URL(req.url).searchParams.get('companyId');
  const companyId = requestedCompanyId || selectedCompanyId(req);
  if (!isCompanyId(companyId)) return NextResponse.json({ error: 'Choose a valid company' }, { status: 400 });
  await connectDB();
  return NextResponse.json({ companyId, sites: await companySites(companyId) });
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = z.object({
    companyId: z.string().refine(isCompanyId),
    name: z.string().trim().min(1).max(100),
  }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid site name' }, { status: 400 });
  const { companyId, name } = parsed.data;
  const normalizedName = normalizeSiteName(name);
  const canonicalDefault = defaultSites[companyId].find(site => normalizeSiteName(site) === normalizedName);
  await connectDB();
  let created = false;
  if (!canonicalDefault) {
    const existing = await Site.findOne({ companyId, normalizedName }).select('_id').lean();
    if (!existing) {
      await Site.findOneAndUpdate(
        { companyId, normalizedName },
        { $setOnInsert: { companyId, normalizedName, name: name.trim().replace(/\s+/g, ' ') } },
        { upsert: true, new: true },
      );
      created = true;
    }
  }
  const saved = await Site.findOne({ companyId, normalizedName }).select('name').lean() as any;
  const savedName = canonicalDefault || saved?.name || name;
  if (created) {
    await AuditLog.create({
      actor: session.user.email || session.user.id,
      action: 'site.create',
      entity: 'Site',
      companyId,
      changes: { name: savedName },
    });
  }
  invalidateReportCache();
  return NextResponse.json({ siteName: savedName, sites: await companySites(companyId) }, { status: created ? 201 : 200 });
}
