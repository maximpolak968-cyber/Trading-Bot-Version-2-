/**
 * Свободные средства счёта: баланс − открытый минус − маржа в сделках (не меньше нуля). Открытый плюс не прибавляем.
 * reported — число биржи: если оно меньше, берём его; если открыт минус, больше нашего расчёта оно быть не может.
 */
export function freeMarginUsdt(wallet: number, unrealizedPnl: number, usedMargin: number, reported?: number | null): number {
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const pnl = n(unrealizedPnl);
  const computed = Math.max(0, n(wallet) + Math.min(0, pnl) - Math.max(0, n(usedMargin)));
  const ok =
    typeof reported === 'number' && Number.isFinite(reported) && reported >= 0 && reported <= n(wallet) + Math.max(0, pnl) + 1;
  const free = !ok ? computed : pnl < 0 ? Math.min(reported as number, computed) : (reported as number);
  return Number(free.toFixed(2));
}
