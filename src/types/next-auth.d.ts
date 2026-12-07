import 'next-auth';
import type { DefaultSession } from 'next-auth';
declare module 'next-auth' { interface Session { user: { id?: string; role?: 'admin'|'employee'; employeeId?: string } & DefaultSession['user'] } }
declare module 'next-auth/jwt' { interface JWT { role?: 'admin'|'employee'; employeeId?: string } }
