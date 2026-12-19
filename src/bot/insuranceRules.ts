/**
 * Правила страховочной ноги, зависящие от BTC (проверены на истории 2020–21 и 2022–26, расчёт q6 «ИТОГ»).
 * Включены на тестовых счетах Bybit и Binance: для новых пар и для уже открытых, где обе ноги целы и усреднений не было.
 *
 * Развилка — цена ушла на 4 ATR(4H) против основной ноги (решение раз в 4 часа, пока основная не усреднялась):
 *  - лонг, BTC ниже своей средней за 80 дней → переворот: страховка растёт до 2x основной и становится основной,
 *    выход при итоге пары +1% объёма входа, стоп пары через 12 ATR против нового направления;
 *  - лонг, BTC выше → как сейчас (усреднение у уровней);
 *  - шорт, BTC ниже → страховку держим: каждые 4 ATR в её пользу забираем прибыль и сразу открываем заново,
 *    одно усреднение основной на ложном проколе 20-дневного максимума;
 *  - шорт, BTC выше → пару закрываем.
 * Всегда: пара закрывается, если её итог дошёл до −75% объёма основной ноги на входе. Закрытия через 24 часа нет.
 * Счёт: если чистый объём пар больше 10% кошелька, держим встречную позицию по BTC на этот объём.
 * Новые шорты — только когда BTC сам в нисходящем режиме; BTC парой не торгуем.
 */

export const INS_RULES = {
  forkAtr: 4,
  btcAverageDays: 80,
  lossCap: 0.75,
  flipStopAtr: 12,
  flipExit: 0.01,
  harvestAtr: 4,
  avgMinAtr: 3,
  avgSize: 1,
  harvestExit: 0.002,
  insuranceRatio: 0.5,
  btcHedgeThreshold: 0.1,
  btcHedgeStep: 0.001,
  btcHedgeMinUsd: 100,
  btcHedgeRebalance: 0.2,
} as const;

export const FOUR_HOURS_MS = 4 * 3600 * 1000;

export type InsuranceMode = 'flip' | 'harvest' | 'cut';

export interface InsuranceRuleState {
  campaign_id: string;
  account_id: string;
  pair: string;
  /** сторона основной ноги при входе */
  side0: 'long' | 'short';
  entry: number;
  /** объём основной ноги при входе (монеты) */
  q0: number;
  atr: number;
  opened: number;
  mode?: InsuranceMode;
  mode_at?: number;
  last_bar?: number;
  flipped?: boolean;
  flip_price?: number;
  flip_side?: 'long' | 'short';
  /** в паре уже забиралась страховка или было усреднение: выход по итогу пары, а не по цели */
  ev?: boolean;
  harvests?: number;
  averaged?: number;
  avg_bar?: number;
}

interface Candle {
  timestamp?: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Начало текущей 4-часовой свечи (UTC). */
export function barStart(ts: number): number {
  return Math.floor(ts / FOUR_HOURS_MS) * FOUR_HOURS_MS;
}

/** BTC ниже средней своих закрытых 4H-закрытий за 80 дней (в расчёте — средняя часовых закрытий, это почти то же). */
export function isBtcBelowAverage(closed4h: Candle[], days: number = INS_RULES.btcAverageDays): boolean | null {
  const n = days * 6;
  if (closed4h.length < n) return null;
  const tail = closed4h.slice(-n);
  const avg = tail.reduce((s, c) => s + c.close, 0) / n;
  return tail[tail.length - 1].close < avg;
}

/** Что делать со страховкой, когда цена ушла на 4 ATR против основной. null — оставить как сейчас. */
export function decideInsuranceMode(side: 'long' | 'short', btcBelow: boolean): InsuranceMode | null {
  if (side === 'long') return btcBelow ? 'flip' : null;
  return btcBelow ? 'harvest' : 'cut';
}

/**
 * ATR(4H) на входе уже открытой пары — по её же уровню усреднения L1 (он стоит в l1Atr ATR от входа).
 * null — уровня нет, он с другой стороны от входа или упёрся в потолок l1MaxPct (тогда ATR из него не восстановить).
 */
export function entryAtrFromL1(
  side: 'long' | 'short',
  entry: number,
  l1: number,
  l1Atr: number,
  l1MaxPct: number
): number | null {
  if (!(entry > 0) || !(l1 > 0) || !(l1Atr > 0)) return null;
  const dist = side === 'long' ? entry - l1 : l1 - entry;
  const pct = (dist / entry) * 100;
  if (!(pct >= 0.5) || pct >= l1MaxPct * 0.995) return null;
  return dist / l1Atr;
}

/** Насколько цена ушла против основной ноги, в ATR. */
export function adverseAtr(side: 'long' | 'short', entry: number, price: number, atr: number): number {
  if (!(atr > 0)) return 0;
  return (side === 'long' ? entry - price : price - entry) / atr;
}

/**
 * Ложный прокол 20-дневного края на последней закрытой 4H-свече (сигнал «прокол 20-дн края и возврат» из расчёта).
 * dir = -1: свеча медвежья, размах > 0.8 ATR, закрытие в нижних 40% размаха, хай выше максимума 120 прошлых свечей,
 * закрытие ниже него. dir = 1 — зеркально.
 */
export function isFalseBreakReversal(closed4h: Candle[], dir: 1 | -1, atr: number): boolean {
  const j = closed4h.length - 1;
  if (j < 122 || !(atr > 0)) return false;
  const c = closed4h[j];
  const rng = c.high - c.low;
  const good =
    dir * (c.close - c.open) > 0 &&
    rng > 0.8 * atr &&
    (dir > 0 ? c.close - c.low : c.high - c.close) >= 0.6 * rng;
  if (!good) return false;
  let edge = dir > 0 ? Infinity : 0;
  for (let i = j - 120; i < j - 1; i++) {
    edge = dir > 0 ? Math.min(edge, closed4h[i].low) : Math.max(edge, closed4h[i].high);
  }
  return dir > 0 ? c.low < edge && c.close > edge : c.high > edge && c.close < edge;
}

/**
 * Нужная встречная позиция по BTC (в монетах BTC, со знаком: + лонг, − шорт).
 * netUsd — чистый объём пар (лонги минус шорты, $), wallet — кошелёк, btcPrice — цена BTC.
 */
export function btcHedgeWant(netUsd: number, wallet: number, btcPrice: number): number {
  if (!(btcPrice > 0) || !(wallet > 0)) return 0;
  if (Math.abs(netUsd) <= INS_RULES.btcHedgeThreshold * wallet) return 0;
  let want = -netUsd / btcPrice;
  want = Math.round(want / INS_RULES.btcHedgeStep) * INS_RULES.btcHedgeStep;
  if (Math.abs(want) * btcPrice < INS_RULES.btcHedgeMinUsd) return 0;
  return Number(want.toFixed(3));
}

/** Нужно ли менять позицию по BTC (меньше 20% разницы — не трогаем, чтобы не платить комиссию зря). */
export function btcHedgeNeedsChange(want: number, cur: number): boolean {
  if (want === 0) return cur !== 0;
  return Math.abs(want - cur) > INS_RULES.btcHedgeRebalance * Math.abs(want);
}
