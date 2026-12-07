import Link from 'next/link';
import {
  CalendarDays,
  CircleUserRound,
  Clock3,
  Database,
  FileText,
  History,
  LayoutDashboard,
  MessageSquareWarning,
  Settings,
  UsersRound,
  WalletCards,
  type LucideIcon,
} from 'lucide-react';

const icons: Record<string, LucideIcon> = {
  '/dashboard': LayoutDashboard,
  '/employees': UsersRound,
  '/attendance': CalendarDays,
  '/payroll': WalletCards,
  '/reports': FileText,
  '/corrections': MessageSquareWarning,
  '/audit': History,
  '/settings': Settings,
  '/backups': Database,
  '/my-attendance': CalendarDays,
  '/my-overtime': Clock3,
  '/my-reports': FileText,
  '/my-profile': CircleUserRound,
};

export function NavigationLink({ href, label, active = false }: { href: string; label: string; active?: boolean }) {
  const Icon = icons[href] ?? FileText;
  return (
    <Link
      href={href}
      className={`nav-link${active ? ' active' : ''}`}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      title={label}
    >
      <Icon className="nav-icon" size={19} strokeWidth={1.9} aria-hidden="true" />
      <span className="nav-label">{label}</span>
    </Link>
  );
}
