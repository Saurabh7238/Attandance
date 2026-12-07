import Link from 'next/link';

const adminLinks = [
  ['Dashboard', '/dashboard'],
  ['Employees', '/employees'],
  ['Attendance', '/attendance'],
  ['Payroll', '/payroll'],
  ['Reports', '/reports'],
  ['Corrections', '/corrections'],
  ['Audit history', '/audit'],
  ['Settings', '/settings'],
  ['Backups', '/backups'],
];

const employeeLinks = [
  ['My attendance', '/my-attendance'],
  ['My overtime', '/my-overtime'],
  ['My reports', '/my-reports'],
  ['My profile', '/my-profile'],
];

export function PageNavigation({ role, active }: { role: 'admin' | 'employee'; active: string }) {
  const links = role === 'admin' ? adminLinks : employeeLinks;
  return (
    <nav className="page-nav" aria-label={`${role === 'admin' ? 'Admin' : 'Employee'} navigation`}>
      {links.map(([label, href]) => (
        <Link key={href} href={href} className={active === href ? 'active' : undefined} aria-current={active === href ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
