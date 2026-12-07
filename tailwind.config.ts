import type { Config } from 'tailwindcss';
export default { content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'], theme: { extend: { colors: { ink: '#172b4d', brand: '#3157d5', canvas: '#f5f7fb' }, boxShadow: { card: '0 3px 14px rgba(24,39,75,.06)' } } }, plugins: [] } satisfies Config;
