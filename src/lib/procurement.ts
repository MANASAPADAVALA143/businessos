const CONVERTED_PR_KEY = 'gnanova_converted_pr_ids';

export function readConvertedPrIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CONVERTED_PR_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function rememberConvertedPr(prId: string): void {
  if (typeof window === 'undefined') return;
  const next = Array.from(new Set([...readConvertedPrIds(), prId]));
  window.localStorage.setItem(CONVERTED_PR_KEY, JSON.stringify(next.slice(-200)));
}

export function isPurchaseOrderReceivable(status: string): boolean {
  const s = status.toUpperCase();
  return ['ISSUED', 'APPROVED', 'OPEN', 'CONFIRMED', 'SENT', 'PARTIAL_RECEIVED', 'PARTIALLY_RECEIVED'].includes(s);
}

export function purchaseOrderRemainingQty(ordered: number, received: number): number {
  return Math.max(0, ordered - received);
}