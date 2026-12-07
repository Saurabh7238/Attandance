import { NavigationLink } from './navigation-link';
import { adminLinks, employeeLinks } from './navigation-items';

export function PageNavigation({ role, active }: { role: 'admin' | 'employee'; active: string }) {
  const links = role === 'admin' ? adminLinks : employeeLinks;
  return (
    <nav className="page-nav" aria-label={`${role === 'admin' ? 'Admin' : 'Employee'} navigation`}>
      {links.map(([label, href]) => (
        <NavigationLink key={href} href={href} label={label} active={active === href} />
      ))}
    </nav>
  );
}
