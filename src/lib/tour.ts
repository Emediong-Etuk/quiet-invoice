import type { Driver } from 'driver.js';
export const TOUR_KEY = 'qi:tour';
export type Tab = 'dashboard' | 'create' | 'pay' | 'track' | 'supplier' | 'receipt' | 'audit';
const STEPS: { tab: Tab; el?: string; title: string; text: string }[] = [
  { tab: 'dashboard', title: 'Welcome to QuietInvoice', text: 'Ten short stops through the whole product, using sample data. Leave whenever you like.' },
  { tab: 'dashboard', el: 'stats', title: 'The problem it solves', text: 'Paying suppliers on a public chain shows competitors who they are. Here, that list stays with you.' },
  { tab: 'create', el: 'form', title: 'Create an invoice', text: 'Set the supplier’s address, the amount, and the least you will accept arriving.' },
  { tab: 'pay', el: 'quote', title: 'Get a confidential quote', text: 'You see the full cost and exactly what the supplier receives. Quotes that are not confidential are refused.' },
  { tab: 'pay', el: 'sign', title: 'Authorize the payment', text: 'Your wallet signs one message for this payment only. QuietInvoice never holds your money.' },
  { tab: 'track', el: 'tracker', title: 'Track settlement', text: 'An invoice is settled only after we find the payout on the supplier’s own network.' },
  { tab: 'receipt', el: 'receipt', title: 'Verify the receipt', text: 'The fingerprint reveals any change. The payout transaction shows the money arrived.' },
  { tab: 'audit', el: 'audit', title: 'Review who sees what', text: 'This auditor sees a summary without the supplier. The operator of NEAR Intents can still see payments.' },
  { tab: 'audit', el: 'evidence', title: 'Inspect transaction evidence', text: 'Verify checks real receipts, and Transactions lists payouts that businesses chose to publish.' },
  { tab: 'audit', el: 'docs', title: 'Read the technical documentation', text: 'It covers the protocol, the threat model and what cannot be checked publicly.' },
];
export async function startTour(show: (t: Tab) => void, onEnd: () => void): Promise<Driver> {
  const { driver } = await import('driver.js');
  const go = (i: number) => { show(STEPS[i]!.tab); setTimeout(() => d.moveTo(i), 60); };
  const d: Driver = driver({
    popoverClass: 'qi', showProgress: true, progressText: '{{current}} of {{total}}', nextBtnText: 'Next', prevBtnText: 'Previous', doneBtnText: 'Finish', allowClose: true, smoothScroll: false, animate: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    steps: STEPS.map((s, i) => ({ element: s.el && `[data-tour="${s.el}"]`, disableActiveInteraction: true, popover: { title: s.title, description: s.text,
      onNextClick: () => (i + 1 < STEPS.length ? go(i + 1) : d.destroy()), onPrevClick: () => i > 0 && go(i - 1),
      onPopoverRender: (p) => { p.closeButton.setAttribute('aria-label', 'Exit tour'); if (i + 1 < STEPS.length) { const b = document.createElement('button'); b.textContent = 'Skip tour'; b.className = 'qi-skip'; b.onclick = () => d.destroy(); p.footerButtons.prepend(b); } } } })),
    onDestroyed: () => { localStorage.setItem(TOUR_KEY, 'done'); onEnd(); },
  });
  show(STEPS[0]!.tab); d.drive(); return d;
}
