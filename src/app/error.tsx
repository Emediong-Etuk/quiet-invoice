'use client';
export default function ErrorPage({ reset }: { reset: () => void }) { return <main className="wrap py-24"><h1>This page stopped working</h1><p className="mt-3 text-soft">A payment you already signed is not affected. We keep checking it.</p><button className="btn mt-6" onClick={reset}>Try again</button></main>; }
