import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';

export const metadata: Metadata = {
  title: 'KOMUSIC',
  description: 'KOMUSIC private mobile music app with neobrutalism interface.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#2268FF',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}<Script src="/push-notification.js" strategy="afterInteractive" /></body>
    </html>
  );
}
