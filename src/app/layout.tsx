import type { Metadata, Viewport } from 'next';
import './globals.css';
import './attendance-extras.css';
import './workspace-redesign.css';
import { PwaStatus } from './pwa-status';
import { ToastViewport } from './toast-viewport';
import { MobileMenu } from './mobile-menu';
export const metadata: Metadata = { title: 'Rosterly | Workforce', description: 'Attendance and payroll management', manifest: '/manifest.webmanifest', icons: { icon: '/icon.svg', apple: '/icon.svg' }, appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Rosterly' } };
export const viewport: Viewport = { themeColor: '#7047eb', width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}<MobileMenu/><ToastViewport/><PwaStatus/></body></html>; }
