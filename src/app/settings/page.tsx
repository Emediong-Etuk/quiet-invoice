'use client';
import { useState } from 'react';
import { Gate, useSession } from '@/components/providers';
import { Copy, Notice, Rows } from '@/components/ui';
import { TOUR_KEY } from '@/lib/tour';
function Body({ me }: { me: string }) {
  const { signOut } = useSession(), [reset, set] = useState(false);
  return <div className="mx-auto grid max-w-3xl gap-6"><h1>Settings</h1><section className="card"><h2 className="mb-3 text-xl!">Account</h2><Rows rows={[['Wallet', <span key="w" className="mono">{me}</span>], ['Session', 'Ends after 8 hours or when you sign out']]} /><div className="mt-3 flex gap-5"><Copy text={me} label="Copy address" /><button className="btn quiet danger" onClick={signOut}>Sign out</button></div></section>
    <section className="card"><h2 className="mb-3 text-xl!">Payment rules</h2><Rows rows={[['Mode', 'Confidential only'], ['Public fallback', 'Never'], ['Exchange buffer', 'Up to 1%, unused part returned'], ['Refunds go to', 'Your private balance']]} /><p className="hint mt-3">These protect every payment and cannot be turned off.</p></section>
    <section className="card grid gap-3"><h2 className="text-xl!">Guided tour</h2>{reset ? <Notice tone="ok">The tour will be offered again on the demo.</Notice> : <button className="btn alt justify-self-start" onClick={() => { localStorage.removeItem(TOUR_KEY); set(true); }}>Offer the tour again</button>}</section></div>;
}
export default function Page() { return <Gate title="Sign in to open settings" why="Settings belong to your wallet address.">{(a) => <Body me={a} />}</Gate>; }
