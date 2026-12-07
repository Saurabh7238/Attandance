import type { Metadata, Viewport } from 'next';
import './globals.css';
import './attendance-extras.css';
import './workspace-redesign.css';
import { PwaStatus } from './pwa-status';
import { ToastViewport } from './toast-viewport';
import { MobileIconNavigation } from './mobile-icon-navigation';
export const metadata: Metadata = { title: 'Rosterly | Workforce', description: 'Attendance and payroll management', manifest: '/manifest.webmanifest', icons: { icon: '/icon.svg', apple: '/icon.svg' }, appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Rosterly' } };
export const viewport: Viewport = { themeColor: '#3157d5', width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}<MobileIconNavigation/><ToastViewport/><PwaStatus/></body></html>; }
