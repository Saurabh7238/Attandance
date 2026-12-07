import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest { return { name: 'Rosterly Workforce', short_name: 'Rosterly', description: 'Attendance and payroll management', start_url: '/', display: 'standalone', background_color: '#f5f7fb', theme_color: '#3157d5', icons: [{src:'/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'maskable'}] }; }
