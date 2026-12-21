import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Himalaya Sales Activity & Coaching',
  description: 'Monitoring aktivitas sales harian, coaching, dan early warning — Himalaya Indonesia.',
  applicationName: 'Himalaya Coaching',
  icons: { icon: { url: '/himalaya-leaf-favicon.png', type: 'image/png' }, apple: '/icon-192.png' },
  appleWebApp: { capable: true, title: 'Himalaya Coaching', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#006b54',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>{children}</body>
    </html>
  );
}
