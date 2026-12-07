import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Admin, AuditLog } from '@/lib/models';

const updateSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  email: z.string().trim().email().max(254).optional(),
  newPassword: z.string().min(14).max(128).optional(),
}).refine(data => Boolean(data.email || data.newPassword), {
  message: 'Enter a new email address or password.',
});

export async function GET() {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json({ email: session.user.email || '' });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = updateSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid new email or a password of at least 14 characters.' }, { status: 400 });

  await connectDB();
  const admin = await Admin.findById(session.user.id).select('+passwordHash');
  if (!admin || !await bcrypt.compare(parsed.data.currentPassword, admin.passwordHash)) {
    return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 400 });
  }

  const newEmail = parsed.data.email?.toLowerCase();
  const emailChanged = Boolean(newEmail && newEmail !== admin.email);
  const passwordChanged = Boolean(parsed.data.newPassword);
  if (!emailChanged && !passwordChanged) {
    return NextResponse.json({ error: 'Enter an email or password different from your current one.' }, { status: 400 });
  }
  if (emailChanged && await Admin.exists({ email: newEmail, _id: { $ne: admin._id } })) {
    return NextResponse.json({ error: 'That admin email is already in use.' }, { status: 409 });
  }
  const previousEmail = admin.email;
  if (emailChanged) admin.email = newEmail!;
  if (parsed.data.newPassword) admin.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);

  try {
    await admin.save();
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      return NextResponse.json({ error: 'That admin email is already in use.' }, { status: 409 });
    }
    throw error;
  }

  await AuditLog.create({
    actor: session.user.email || session.user.id,
    action: 'admin.account.update',
    entity: 'Admin',
    entityId: String(admin._id),
    changes: {
      ...(emailChanged ? { email: { previous: previousEmail, updated: admin.email } } : {}),
      passwordChanged,
    },
  });
  return NextResponse.json({ updated: true, email: admin.email });
}
