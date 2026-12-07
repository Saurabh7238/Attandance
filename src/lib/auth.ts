import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { connectDB } from './db';
import { Admin, Employee, LoginAttempt } from './models';

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt', maxAge: 60 * 60 * 8 },
  pages: { signIn: '/login' },
  providers: [Credentials({
    credentials: { login: {}, password: {} },
    async authorize(raw, request) {
      const parsed = z.object({ login: z.string().trim().min(3).max(254), password: z.string().min(1).max(128) }).safeParse(raw);
      if (!parsed.success) return null;
      await connectDB();
      const login = parsed.data.login;
      const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
      const key = createHash('sha256').update(`${login.toLowerCase()}|${ip}`).digest('hex');
      const now = new Date();
      let attempt: any = await LoginAttempt.findOne({ key });
      if (attempt?.blockedUntil && attempt.blockedUntil > now) return null;
      if (attempt && now.getTime() - attempt.windowStartedAt.getTime() > 15 * 60 * 1000) {
        attempt.attempts = 0; attempt.windowStartedAt = now; attempt.blockedUntil = undefined; await attempt.save();
      }
      const admin = await Admin.findOne({ email: login.toLowerCase() }).select('+passwordHash');
      if (admin && await bcrypt.compare(parsed.data.password, admin.passwordHash)) {
        if (attempt) await LoginAttempt.deleteOne({ key });
        return { id: String(admin._id), role: 'admin', name: admin.email, email: admin.email };
      }
      const employee = await Employee.findOne({ employeeId: login, status: 'Active', deletedAt: null }).select('+passwordHash');
      if (employee && await bcrypt.compare(parsed.data.password, employee.passwordHash)) {
        if (attempt) await LoginAttempt.deleteOne({ key });
        return { id: String(employee._id), role: 'employee', name: employee.name, employeeId: employee.employeeId };
      }
      if (!attempt) {
        try { await LoginAttempt.create({ key, attempts: 1, windowStartedAt: now, expiresAt: new Date(now.getTime() + 20 * 60 * 1000) }); }
        catch { const raced: any = await LoginAttempt.findOne({ key }); if (raced) { raced.attempts++; if (raced.attempts >= 5) raced.blockedUntil = new Date(now.getTime() + 15 * 60 * 1000); await raced.save(); } }
      } else {
        attempt.attempts++; attempt.expiresAt = new Date(now.getTime() + 20 * 60 * 1000);
        if (attempt.attempts >= 5) attempt.blockedUntil = new Date(now.getTime() + 15 * 60 * 1000);
        await attempt.save();
      }
      return null;
    }
  })],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: 'admin' | 'employee' }).role;
        token.employeeId = (user as { employeeId?: string }).employeeId;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        const user = session.user as typeof session.user & { role?: 'admin' | 'employee'; employeeId?: string; id?: string };
        if (token.role === 'admin' || token.role === 'employee') user.role = token.role;
        if (token.employeeId) user.employeeId = token.employeeId;
        if (token.sub) user.id = token.sub;
      }
      return session;
    }
  }
});
