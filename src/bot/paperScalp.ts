// ============================================================================
// БУМАЖНЫЙ СКАЛЬПИНГ 1H — только расчёт, без ордеров на бирже.
// Правила проверены на истории (30 монет, 1H, 09.2024–11.2026; train/test; 93% из 216 вариантов параметров
// в плюсе на обоих периодах). Здесь та же логика, что в бэктесте, чтобы результат «вживую» сравнивать с тестом:
//  • вход: режим рынка разрешает вход (1D тренд + подтверждение 4H) и монета прошла фильтр; на 1H RSI(14) за 3 часа
//    до сигнальной свечи был ≤ 35 (шорт: ≥ 65), а сигнальная свеча закрылась обратно за EMA20 → вход по открытию следующего часа;
//  • тейк: +1.5 ATR(1H) от входа;
//  • цена против на 2 и 4 ATR: доливка 1.0x и 1.5x — только после часовой свечи разворота в сторону сделки;
//    после доливки тейк = средняя + 1 ATR, а в свече доливки тейк не засчитывается;
//  • не больше 2 доливок, стопа нет; не закрылась за 120 часов — закрытие по рынку;
//  • издержки: 0.07% (комиссия + проскальзывание) на каждое открытие и закрытие каждой ноги.
// ============================================================================

export const PAPER_SCALP_COINS = 'BTC,ETH,SOL,XRP,BNB,DOGE,ADA,LINK,AVAX,DOT,LTC,NEAR,UNI,APT,ARB,OP,SUI,INJ,AAVE,TRX,ATOM,ETC,HBAR,ENA,WLD,TIA,SEI,TAO,FIL,BCH'
  .split(',')
  .map((c) => `${c}/USDT:USDT`);

export const PAPER_SCALP_RULES = {
  rsiDip: 35,
  dipLookback: 3,
  tpAtr: 1.5,
  dcaAtAtr: [2, 4],
  dcaSizes: [1, 1.5],
  tpFromAvgAtr: 1,
  horizonBars: 120,
  costPerSide: 0.0007,
  unitNotionalUsd: 250, // для пересчёта в $: 10$ маржи × плечо 25
};

export interface Bar1h {
  timestamp: number; // время открытия часа
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface PaperLeg {
  size: number;
  entry: number;
  ts: number;
}

export interface PaperScalpPosition {
  id?: number;
  pair: string;
  dir: 1 | -1;
  status: 'open' | 'closed';
  opened_ts: number; // время открытия часа входа
  signal_ts: number; // время открытия сигнальной свечи
  atr: number;
  legs: PaperLeg[];
  tp: number;
  adds: number;
  touched: number; // индекс уровня доливки, которого коснулись и ждём разворот (−1 — нет)
  last_bar_ts: number; // последний обработанный закрытый час
  bars_held: number;
  closed_ts?: number;
  exit_price?: number;
  exit_reason?: 'take_profit' | 'time_exit';
  ret?: number; // итог в долях номинала первой ноги, после издержек
  note?: string;
}

const ema = (v: number[], n: number) => {
  const k = 2 / (n + 1);
  let e = v[0];
  return v.map((x) => (e = x * k + e * (1 - k)));
};
const rsiSeries = (v: number[], n = 14) => {
  let g = 0;
  let l = 0;
  return v.map((x, i) => {
    if (!i) return 50;
    const d = x - v[i - 1];
    const up = Math.max(d, 0);
    const dn = Math.max(-d, 0);
    if (i <= n) {
      g = (g * (i - 1) + up) / i;
      l = (l * (i - 1) + dn) / i;
    } else {
      g = (g * (n - 1) + up) / n;
      l = (l * (n - 1) + dn) / n;
    }
    return l === 0 ? 100 : 100 - 100 / (1 + g / l);
  });
};
const atrSeries = (cs: Bar1h[], n = 14) => {
  let p = 0;
  return cs.map((c, i) => {
    const tr = i
      ? Math.max(c.high - c.low, Math.abs(c.high - cs[i - 1].close), Math.abs(c.low - cs[i - 1].close))
      : c.high - c.low;
    p = i < n ? (p * i + tr) / (i + 1) : (p * (n - 1) + tr) / n;
    return p;
  });
};

/**
 * Сигнал по последней ЗАКРЫТОЙ свече `closed` (массив только закрытых часов).
 * regimeDir: 1 / −1 / 0 — направление, разрешённое режимом рынка (1D+4H), coinOk — фильтр монет.
 */
export function evaluatePaperScalpSignal(
  closed: Bar1h[],
  regimeDir: number,
  coinOk: boolean
): { dir: 1 | -1; atr: number; signalTs: number; reason: string } | null {
  if (!regimeDir || !coinOk || closed.length < 100) return null;
  const closes = closed.map((c) => c.close);
  const e20 = ema(closes, 20);
  const rsi = rsiSeries(closes);
  const atr = atrSeries(closed);
  const i = closed.length - 1;
  const d = regimeDir > 0 ? 1 : -1;
  const R = PAPER_SCALP_RULES;
  let dipped = false;
  for (let j = i - R.dipLookback; j < i; j++) {
    if (j > 0 && (d > 0 ? rsi[j] <= R.rsiDip : rsi[j] >= 100 - R.rsiDip)) dipped = true;
  }
  const reclaim =
    d > 0 ? closes[i] > e20[i] && closes[i - 1] <= e20[i - 1] : closes[i] < e20[i] && closes[i - 1] >= e20[i - 1];
  if (!dipped || !reclaim || !(atr[i] > 0)) return null;
  return {
    dir: d as 1 | -1,
    atr: atr[i],
    signalTs: closed[i].timestamp,
    reason: `RSI(1H) был ${d > 0 ? '≤' : '≥'} ${d > 0 ? R.rsiDip : 100 - R.rsiDip}, свеча закрылась ${d > 0 ? 'выше' : 'ниже'} EMA20`,
  };
}

export function openPaperScalpPosition(
  pair: string,
  sig: { dir: 1 | -1; atr: number; signalTs: number; reason: string },
  entryBar: { timestamp: number; open: number }
): PaperScalpPosition {
  const R = PAPER_SCALP_RULES;
  return {
    pair,
    dir: sig.dir,
    status: 'open',
    opened_ts: entryBar.timestamp,
    signal_ts: sig.signalTs,
    atr: sig.atr,
    legs: [{ size: 1, entry: entryBar.open, ts: entryBar.timestamp }],
    tp: entryBar.open + sig.dir * R.tpAtr * sig.atr,
    adds: 0,
    touched: -1,
    last_bar_ts: entryBar.timestamp - 3_600_000,
    bars_held: 0,
    note: sig.reason,
  };
}

const legsValue = (pos: PaperScalpPosition, px: number) =>
  pos.legs.reduce((s, l) => s + (pos.dir * l.size * (px - l.entry)) / l.entry, 0);
const legsUnits = (pos: PaperScalpPosition) => pos.legs.reduce((s, l) => s + l.size, 0);
const openCost = (pos: PaperScalpPosition) => PAPER_SCALP_RULES.costPerSide * legsUnits(pos);

/** Плавающий результат открытой позиции по цене px (доля номинала первой ноги, с издержками входа и будущего выхода). */
export function paperScalpFloating(pos: PaperScalpPosition, px: number): number {
  return legsValue(pos, px) - 2 * openCost(pos);
}

/** Обработать одну ЗАКРЫТУЮ часовую свечу. prevClose — закрытие предыдущего часа. Возвращает true, если позиция закрылась. */
export function managePaperScalpBar(pos: PaperScalpPosition, bar: Bar1h, prevClose: number): boolean {
  if (pos.status !== 'open' || bar.timestamp <= pos.last_bar_ts) return false;
  const R = PAPER_SCALP_RULES;
  const d = pos.dir;
  const e0 = pos.legs[0].entry;
  const a = pos.atr;
  pos.last_bar_ts = bar.timestamp;
  pos.bars_held += 1;
  let addedThisBar = false;
  if (pos.adds < R.dcaAtAtr.length) {
    const lvl = e0 - d * R.dcaAtAtr[pos.adds] * a;
    if (pos.touched < 0 && (d > 0 ? bar.low <= lvl : bar.high >= lvl)) pos.touched = pos.adds;
    const reversal = d > 0 ? bar.close > bar.open && bar.close > prevClose : bar.close < bar.open && bar.close < prevClose;
    if (pos.touched === pos.adds && reversal) {
      pos.legs.push({ size: R.dcaSizes[pos.adds], entry: bar.close, ts: bar.timestamp });
      pos.adds += 1;
      pos.touched = -1;
      addedThisBar = true;
      const u = legsUnits(pos);
      const avg = pos.legs.reduce((s, l) => s + l.size * l.entry, 0) / u;
      pos.tp = avg + d * R.tpFromAvgAtr * a;
    }
  }
  const fav = d > 0 ? bar.high : bar.low;
  if (!addedThisBar && (d > 0 ? fav >= pos.tp : fav <= pos.tp)) {
    closePaper(pos, pos.tp, bar.timestamp + 3_600_000, 'take_profit');
    return true;
  }
  if (pos.bars_held >= R.horizonBars) {
    closePaper(pos, bar.close, bar.timestamp + 3_600_000, 'time_exit');
    return true;
  }
  return false;
}

function closePaper(pos: PaperScalpPosition, px: number, ts: number, reason: 'take_profit' | 'time_exit') {
  pos.status = 'closed';
  pos.exit_price = px;
  pos.closed_ts = ts;
  pos.exit_reason = reason;
  pos.ret = Number((legsValue(pos, px) - 2 * openCost(pos)).toFixed(6));
}
