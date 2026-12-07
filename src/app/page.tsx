import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';

export default async function Home() {
  const session = await auth();

  if (session?.user?.role === 'employee') redirect('/my-attendance');
  if (session?.user?.role === 'admin') redirect('/dashboard');
  redirect('/login');
}
