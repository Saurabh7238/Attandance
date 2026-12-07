'use client';

import { usePathname } from 'next/navigation';
import { NavigationLink } from './navigation-link';
import { adminLinks, employeeLinks } from './navigation-items';

export function MobileIconNavigation() {
  const pathname = usePathname();
  const isEmployee = pathname.startsWith('/my-');
  const links = isEmployee ? employeeLinks : adminLinks;

  if (pathname === '/' || pathname === '/login' || pathname === '/offline') return null;

  return (
    <nav className="mobile-icon-nav" aria-label={isEmployee ? 'Employee navigation' : 'Admin navigation'}>
      {links.map(([label, href]) => (
        <NavigationLink key={href} href={href} label={label} active={pathname === href || pathname.startsWith(`${href}/`)} />
      ))}
    </nav>
  );
}
