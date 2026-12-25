import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { PushSubscription } from '@/lib/models';

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(256),
  }),
});

export async function GET() {
  const session = await auth();
  if (session?.user?.role !== 'employee') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const publicKey = process.env.VAPID_PUBLIC_KEY || '';
  return NextResponse.json({ enabled: Boolean(publicKey && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT), publicKey });
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee' || !session.user.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT) {
    return NextResponse.json({ error: 'Phone notifications are not configured yet.' }, { status: 503 });
  }
  const parsed = subscriptionSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid push subscription', details: parsed.error.flatten() }, { status: 400 });
  }

  await connectDB();
  await PushSubscription.findOneAndUpdate(
    { endpoint: parsed.data.endpoint },
    {
      $set: {
        employee: session.user.id,
        endpoint: parsed.data.endpoint,
        keys: parsed.data.keys,
      },
    },
    { upsert: true, new: true, runValidators: true },
  );
  return NextResponse.json({ saved: true });
}

export async function DELETE(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'employee' || !session.user.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const parsed = z.object({ endpoint: z.string().url().max(2048) }).safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid push subscription', details: parsed.error.flatten() }, { status: 400 });
  }

  await connectDB();
  await PushSubscription.deleteOne({ employee: session.user.id, endpoint: parsed.data.endpoint });
  return NextResponse.json({ deleted: true });
}
