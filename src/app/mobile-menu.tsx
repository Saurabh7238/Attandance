'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  Database,
  FileText,
  History,
  LayoutDashboard,
  Menu,
  ReceiptText,
  Settings,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import { companies, defaultCompanyId, isCompanyId, type CompanyId } from '@/lib/companies';

type MenuItem = { label: string; href: string; icon: LucideIcon };

const adminItems: MenuItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Attendance Register', href: '/attendance', icon: CalendarDays },
  { label: 'Employees', href: '/employees', icon: UsersRound },
  { label: 'Payroll', href: '/payroll', icon: ReceiptText },
  { label: 'Corrections', href: '/corrections', icon: ClipboardList },
  { label: 'Reports', href: '/reports', icon: FileText },
  { label: 'Audit history', href: '/audit', icon: History },
  { label: 'Settings', href: '/settings', icon: Settings },
  { label: 'Backups', href: '/backups', icon: Database },
];

const employeeItems: MenuItem[] = [
  { label: 'Dashboard', href: '/my-attendance#overview', icon: LayoutDashboard },
  { label: 'My Attendance', href: '/my-attendance#attendance-calendar', icon: CalendarDays },
  { label: 'Leave', href: '/my-attendance?section=leave#leave-request', icon: ClipboardCheck },
  { label: 'My overtime', href: '/my-overtime', icon: Clock3 },
  { label: 'My reports', href: '/my-reports', icon: FileText },
  { label: 'My salary', href: '/my-salary-slips', icon: ReceiptText },
  { label: 'Profile', href: '/my-profile', icon: UserRound },
];

const adminPaths = ['/dashboard', '/attendance', '/employees', '/reports', '/settings', '/payroll', '/corrections', '/audit', '/backups'];

export function MobileMenu() {
  const pathname = usePathname();
  const isEmployee = pathname.startsWith('/my-');
  const isAdmin = adminPaths.some(path => pathname === path || pathname.startsWith(`${path}/`));
  const [open, setOpen] = useState(false);
  const [activeHref, setActiveHref] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<CompanyId>(defaultCompanyId);
  const [hasFinalizedSalary, setHasFinalizedSalary] = useState(false);
  const items = isEmployee
    ? employeeItems.filter(item => item.href !== '/my-salary-slips' || hasFinalizedSalary)
    : adminItems;

  useEffect(() => {
    const stored = document.cookie.split(';').map(value => value.trim()).find(value => value.startsWith('register-company='))?.slice('register-company='.length);
    if (stored) {
      try {
        const decoded = decodeURIComponent(stored);
        if (isCompanyId(decoded)) setCompanyId(decoded);
      } catch {
        setCompanyId(defaultCompanyId);
      }
    }
  }, []);

  useEffect(() => {
    setOpen(false);
    if (isEmployee && pathname === '/my-attendance') {
      const section = new URLSearchParams(window.location.search).get('section');
      setActiveHref(section === 'leave' ? employeeItems[2].href : window.location.hash === '#attendance-calendar' ? employeeItems[1].href : employeeItems[0].href);
    } else {
      setActiveHref(null);
    }
  }, [isEmployee, pathname]);

  useEffect(() => {
    if (!isEmployee || !open) return;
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
        console.error('Could not check finalized salary availability for the menu.', error);
        if (current) setHasFinalizedSalary(true);
      });
    return () => { current = false; };
  }, [isEmployee, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  if (!isEmployee && !isAdmin) return null;

  function chooseItem(item: MenuItem) {
    setOpen(false);
    setActiveHref(item.href);
    if (item.label === 'Leave') window.dispatchEvent(new Event('register:open-leave-request'));
  }

  function chooseCompany(value: string) {
    if (!isCompanyId(value)) return;
    document.cookie = `register-company=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setCompanyId(value);
    window.location.reload();
  }

  return (
    <>
      {isAdmin && (
        <label className="fixed right-36 top-3 z-40 hidden items-center gap-2 rounded-xl border border-violet-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm lg:flex">
          <span>Company</span>
          <select aria-label="Choose company" className="max-w-52 bg-transparent font-semibold outline-none" value={companyId} onChange={event => chooseCompany(event.target.value)}>
            {companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
          </select>
        </label>
      )}
      <button
        type="button"
        className="fixed left-3 top-2 z-[80] grid h-12 w-12 place-items-center rounded-xl border border-violet-200 bg-white text-violet-950 shadow-md lg:hidden"
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        {open ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
      </button>
      {open && (
        <div className="fixed inset-0 z-[70] lg:hidden">
          <button type="button" className="mobile-menu-overlay absolute inset-0 h-full w-full bg-slate-950/60" aria-label="Close menu" onClick={() => setOpen(false)} />
          <aside className="mobile-drawer absolute inset-y-0 left-0 z-10 flex w-[min(320px,86vw)] flex-col gap-6 overflow-x-hidden overflow-y-auto bg-slate-900 px-5 pb-8 pt-5 text-white shadow-2xl" role="dialog" aria-modal="true" aria-label={`${isEmployee ? 'Employee' : 'Admin'} menu`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3 text-lg font-bold">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-pink-400 to-violet-500 text-white">R</span>
                Register
              </div>
            </div>
            {isAdmin && (
              <label className="grid w-full min-w-0 gap-2 text-sm font-semibold text-slate-100">
                Company
                <select aria-label="Choose company" className="min-h-12 w-full min-w-0 rounded-xl border border-white/20 bg-slate-800 px-3 text-base text-white" value={companyId} onChange={event => chooseCompany(event.target.value)}>
                  {companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
                </select>
              </label>
            )}
            <nav className="grid gap-2" aria-label={`${isEmployee ? 'Employee' : 'Admin'} navigation`}>
              {items.map(item => {
                const Icon = item.icon;
                const itemPath = item.href.split(/[?#]/, 1)[0];
                const active = activeHref
                  ? activeHref === item.href
                  : itemPath === pathname || pathname.startsWith(`${itemPath}/`);
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    onClick={() => chooseItem(item)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-12 items-center gap-4 rounded-xl px-4 py-3 text-base font-semibold transition-colors ${active ? 'bg-violet-100 text-violet-950' : 'text-slate-100 hover:bg-white/10'}`}
                  >
                    <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}
    </>
  );
}
