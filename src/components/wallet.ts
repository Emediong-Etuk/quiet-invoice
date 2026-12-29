'use client';
import { useConnect, useConnection, useConnectors } from 'wagmi';
import { useSession } from './providers';
/** The wallet in use must be the one that signed in; anything else stops here. */
export function useActiveWallet() {
  const conn = useConnection(), connectors = useConnectors(), { mutateAsync: connect } = useConnect(), { address } = useSession();
  return {
    chainId: conn.chainId,
    async ensure() {
      let connector = conn.connector, account = conn.address;
      if (conn.status !== 'connected' || !connector) {
        const pick = connectors.find((c) => c.id !== 'injected') ?? connectors[0];
        if (!pick) throw Object.assign(new Error('No wallet found'), { shortMessage: 'No wallet found in this browser.' });
        account = (await connect({ connector: pick })).accounts[0]; connector = pick;
      }
      if (account?.toLowerCase() !== address) throw Object.assign(new Error('Wrong account'), { shortMessage: 'Your wallet is on a different account. Switch back to the one you signed in with.' });
      return { account: account!, connector };
    },
  };
}
