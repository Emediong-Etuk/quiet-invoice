import Link from 'next/link';
export default function NotFound() { return <main className="wrap py-24"><h1>Page not found</h1><p className="mt-3 text-soft">The link may be wrong or out of date.</p><Link className="btn mt-6" href="/">Go to the home page</Link></main>; }
