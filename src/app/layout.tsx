import type { Metadata, Viewport } from 'next';
import './globals.css';
import './attendance-extras.css';
import './workspace-redesign.css';
import { PwaStatus } from './pwa-status';
import { ToastViewport } from './toast-viewport';
import { MobileMenu } from './mobile-menu';
import { SessionApiCache } from './session-api-cache';
export const metadata: Metadata = { title: 'Register', description: 'Attendance and payroll management', manifest: '/manifest.webmanifest', icons: { icon: '/icon.svg', apple: '/icon.svg' }, appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Register' } };
export const viewport: Viewport = { themeColor: '#7047eb', width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body><SessionApiCache/>{children}<MobileMenu/><ToastViewport/><PwaStatus/></body></html>; }
