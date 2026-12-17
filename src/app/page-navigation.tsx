'use client';

import { useEffect, useState } from 'react';
import { NavigationLink } from './navigation-link';
import { adminLinks, employeeLinks } from './navigation-items';

export function PageNavigation({ role, active }: { role: 'admin' | 'employee'; active: string }) {
  const [hasFinalizedSalary, setHasFinalizedSalary] = useState(false);

  useEffect(() => {
    if (role !== 'employee') return;
    let current = true;
    fetch('/api/my-salary-slips', { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('Salary availability could not be checked.');
        return response.json();
      })
      .then(data => {
        if (current) setHasFinalizedSalary(data.allowed === true && data.slips?.length > 0);
      })
      .catch(error => {
        console.error('Could not check finalized salary availability for navigation.', error);
        if (current) setHasFinalizedSalary(true);
      });
    return () => { current = false; };
  }, [role]);

  const links = role === 'admin'
    ? adminLinks
    : [
      ...employeeLinks.slice(0, 3),
      ...(hasFinalizedSalary ? [['My salary', '/my-salary-slips'] as const] : []),
      ...employeeLinks.slice(3),
    ];
  return (
    <nav className="page-nav" aria-label={`${role === 'admin' ? 'Admin' : 'Employee'} navigation`}>
      {links.map(([label, href]) => (
        <NavigationLink key={href} href={href} label={label} active={active === href} />
      ))}
    </nav>
  );
}
