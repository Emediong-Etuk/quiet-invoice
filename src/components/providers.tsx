'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createConfig, http, useConnect, useConnection, useConnectors, useDisconnect, useSignMessage, WagmiProvider } from 'wagmi';
import { bsc } from 'wagmi/chains';
import { injected } from 'wagmi/connectors';
import { api, explain, short } from '@/lib/client';
import { Notice } from './ui';

// Injected wallets only (EIP-6963). No relay service sees who connects.
const config = createConfig({ chains: [bsc], connectors: [injected()], transports: { [bsc.id]: http('https://bsc-dataseed.bnbchain.org') }, ssr: true });
interface Session { address: string | null; ready: boolean; refresh: () => Promise<void>; signOut: () => Promise<void> }
const Ctx = createContext<Session | null>(null);
export const useSession = () => useContext(Ctx)!;

function SessionProvider({ children }: { children: ReactNode }) {
  const [address, set] = useState<string | null>(null), [ready, setReady] = useState(false), { mutate: disconnect } = useDisconnect();
  const refresh = useCallback(async () => { try { set((await api<{ address: string | null }>('auth/session')).address); } catch { set(null); } setReady(true); }, []);
  const signOut = useCallback(async () => { await api('auth/session', { method: 'DELETE' }).catch(() => {}); disconnect(); set(null); }, [disconnect]);
  useEffect(() => { void refresh(); }, [refresh]);
  const v = useMemo(() => ({ address, ready, refresh, signOut }), [address, ready, refresh, signOut]);
  return <Ctx value={v}>{children}</Ctx>;
}
export function Providers({ children }: { children: ReactNode }) {
  const [q] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } }));
  return <WagmiProvider config={config}><QueryClientProvider client={q}><SessionProvider>{children}</SessionProvider></QueryClientProvider></WagmiProvider>;
}

export function SignIn({ title, why }: { title: string; why: string }) {
  const connectors = useConnectors(), { mutateAsync: connect } = useConnect(), { mutateAsync: sign } = useSignMessage(), conn = useConnection(), { refresh } = useSession();
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const found = connectors.filter((c) => c.type === 'injected' && c.id !== 'injected'), list = found.length ? found : connectors;
  async function go(c: (typeof connectors)[number]) {
    setError(''); setBusy(c.uid);
    try {
      const address = conn.status === 'connected' && conn.connector?.uid === c.uid ? conn.address : (await connect({ connector: c })).accounts[0];
      const { nonce, message } = await api<{ nonce: string; message: string }>('auth/challenge', { body: { address } });
      await api('auth/session', { body: { nonce, signature: await sign({ message, account: address, connector: c }) } });
      await refresh();
    } catch (e) { setError(/ProviderNotFound/.test((e as Error).name) ? 'No wallet found. Install a browser wallet, or open this page in your wallet app’s browser.' : explain(e)); }
    setBusy('');
  }
  return (
    <section className="card mx-auto grid max-w-lg gap-5">
      <div><h1 className="text-3xl!">{title}</h1><p className="mt-3 text-soft">{why}</p></div>
      <div className="grid gap-2">{list.map((c) => <button key={c.uid} className="btn" disabled={Boolean(busy)} onClick={() => go(c)}>{busy === c.uid ? 'Check your wallet…' : `Sign in with ${c.name === 'Injected' ? 'your wallet' : c.name}`}</button>)}</div>
      {error && <Notice tone="error">{error}</Notice>}
      <p className="hint">Signing in is free and moves no funds. We never ask for your seed phrase or private key.</p>
      <a className="font-semibold text-blue" href="/preview">Look around first, no wallet needed</a>
    </section>
  );
}
export function Gate({ title, why, children }: { title: string; why: string; children: (address: string) => ReactNode }) {
  const { address, ready } = useSession();
  return <main className="wrap py-10 md:py-14">{!ready ? <div className="pulse h-64 rounded-xl bg-panel" /> : address ? children(address) : <SignIn title={title} why={why} />}</main>;
}
export function Account() {
  const { address, signOut } = useSession();
  return address ? <span className="flex items-center gap-3"><span className="mono hidden md:inline">{short(address)}</span><button className="btn quiet" onClick={signOut}>Sign out</button></span> : <a className="btn" href="/dashboard">Sign in</a>;
}
