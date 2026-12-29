import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource/ibm-plex-mono/400.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import { Footer, Header } from '@/components/shell';
export const metadata: Metadata = { title: { default: 'QuietInvoice', template: '%s | QuietInvoice' }, description: 'Pay cross-chain supplier invoices from a private balance, with receipts both sides can check.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><Providers><Header />{children}<Footer /></Providers></body></html>;
}
