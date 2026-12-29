import Link from 'next/link';
import { Account } from './providers';
const NAV = [['/dashboard', 'Invoices'], ['/balance', 'Balance'], ['/audit', 'Audit'], ['/verify', 'Verify'], ['/demo', 'Demo']] as const;
const links = NAV.map(([h, l]) => <Link key={h} href={h} className="py-2 font-medium hover:text-blue">{l}</Link>);
export const Header = () => (
  <header className="sticky top-0 z-20 border-b border-line bg-white">
    <div className="wrap flex h-16 items-center gap-7">
      <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight"><svg width="22" height="26" viewBox="0 0 22 26" aria-hidden><path d="M0 0h15l7 7v19H0z" fill="#101114" /><path d="M4 10h14v3H4z" fill="#fff" /><path d="M4 16h9v3H4z" fill="#1b3cff" /></svg>QuietInvoice</Link>
      <nav className="hidden flex-1 gap-6 md:flex" aria-label="Main">{links}</nav>
      <div className="ml-auto flex items-center gap-2"><Account />
        <details className="relative md:hidden"><summary className="btn alt list-none">Menu</summary><nav className="absolute right-0 mt-2 grid w-52 gap-1 rounded-xl border border-line bg-white p-4 shadow-lg">{links}</nav></details>
      </div>
    </div>
  </header>
);
export const Footer = () => (
  <footer className="mt-20 bg-ink text-white"><div className="wrap flex flex-wrap items-start justify-between gap-8 py-12">
    <p className="max-w-sm text-[15px] text-white/75">Pay your suppliers. Keep your business private. Built on NEAR Confidential Intents and BNB Chain. Not affiliated with or endorsed by either.</p>
    <nav className="flex flex-wrap gap-x-7 gap-y-2" aria-label="More">{[['/product', 'Product'], ['/security', 'Privacy and security'], ['/docs', 'Documentation'], ['/explorer', 'Transactions'], ['/settings', 'Settings'], ['https://github.com/Emediong-Etuk/quiet-invoice', 'GitHub']].map(([h, l]) => <a key={h} href={h} className="hover:underline">{l}</a>)}</nav>
  </div></footer>
);
