import Link from 'next/link';
import { Prose } from '@/components/prose';
export const metadata = { title: 'Product' };
export default function Page() {
  return <Prose title="Pay suppliers from a private balance" lead="QuietInvoice is for businesses that pay suppliers in stablecoins and would rather not publish their supplier list.">
    <h2>How a payment works</h2><ol><li><b>Add funds.</b> Move USDT or USDC from your BNB Chain wallet into your own private balance. Do this ahead of time, not per invoice.</li><li><b>Create the invoice.</b> Enter the supplier’s address, the amount and the least you will accept arriving. Send the supplier a private link so they can confirm the address.</li><li><b>Get a quote and sign.</b> The quote fixes what the supplier receives. Your wallet signs a message for that one payment.</li><li><b>We check the payout.</b> The invoice becomes settled only after the transfer is confirmed on the supplier’s network.</li><li><b>Share a receipt.</b> The supplier sees it through their link. Auditors see what you allow, for as long as you allow.</li></ol>
    <h2>What you can pay with</h2><p>USDT or USDC held on BNB Chain. Suppliers can receive USDC on Base or Arbitrum, or USDT or USDC on BNB Chain.</p>
    <h2>If something goes wrong</h2><p>If a payment cannot complete, NEAR Intents returns the money to your private balance. A return can take longer than a payment and may carry a fee. If a confidential payment is unavailable, QuietInvoice stops. It never sends a public payment instead.</p>
    <h2>What it costs</h2><p>QuietInvoice adds no fee. The exchange, network and confidential-swap costs are inside the quote you see before signing. Adding funds also costs BNB Chain gas.</p>
    <p className="mt-8!"><Link href="/preview">Look around with sample data</Link> or <Link href="/dashboard">sign in</Link>.</p></Prose>;
}
