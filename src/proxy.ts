import { NextResponse, type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

const adminPaths=['/dashboard','/employees','/attendance','/payroll','/reports','/corrections','/audit','/settings','/backups'];
const employeePaths=['/my-attendance','/my-overtime','/my-reports','/my-profile'];
export async function proxy(req:NextRequest){
  const token=await getToken({req,secret:process.env.AUTH_SECRET,secureCookie:req.nextUrl.protocol==='https:'});
  const path=req.nextUrl.pathname;
  const adminOnly=adminPaths.some(p=>path===p||path.startsWith(`${p}/`));
  const employeeOnly=employeePaths.some(p=>path===p||path.startsWith(`${p}/`));
  if(!token){const url=new URL('/login',req.url);url.searchParams.set('callbackUrl',path);return NextResponse.redirect(url)}
  if(adminOnly&&token.role!=='admin')return NextResponse.redirect(new URL(token.role==='employee'?'/my-attendance':'/login',req.url));
  if(employeeOnly&&token.role!=='employee')return NextResponse.redirect(new URL('/dashboard',req.url));
  return NextResponse.next();
}
export const config={matcher:['/dashboard/:path*','/employees/:path*','/attendance/:path*','/payroll/:path*','/reports/:path*','/corrections/:path*','/audit/:path*','/settings/:path*','/backups/:path*','/my-attendance/:path*','/my-overtime/:path*','/my-reports/:path*','/my-profile/:path*']};
