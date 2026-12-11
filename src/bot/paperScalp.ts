// ============================================================================
// БУМАЖНЫЙ СКАЛЬПИНГ 1H — только расчёт, без ордеров на бирже.
// Версия 2 (03.12.2026). Проверена на истории: 496 монет Binance, 1H, 06.2025–11.2026, train/test, счёт по часам
// с плавающим результатом. Здесь та же логика, что в бэктесте, чтобы результат «вживую» сравнивать с тестом:
//  • монеты: все бессрочные USDT-фьючерсы на криптовалюты (без акций, ETF и сырья) с оборотом за 24 ч ≥ 100 млн $,
//    кроме BTC и ETH (слишком малый ход в процентах);
//  • вход: режим рынка разрешает вход (1D тренд + подтверждение 4H), монета прошла фильтр качества,
//    монета не «сонная» (ход за 7 суток по тренду не в диапазоне −3%…+5%), сделка не против режима BTC;
//    на 1H RSI(14) за 3 часа до сигнальной свечи был ≤ 45 (шорт: ≥ 55), а сигнальная свеча закрылась обратно
//    за EMA20 → вход по открытию следующего часа;
//    второй вход (с 04.12.2026) — Wyckoff spring/upthrust по тренду: диапазон последних 72 часов не шире 8 ATR,
//    часовая свеча прокалывает его границу против тренда и закрывается обратно внутри, объём ≥ 1.5 среднего за 20 часов;
//  • доливки 1 → +1 → +2 (размеры 1 и 2 от первой ноги): только когда цена прошла −2 / −4 ATR(1H) от входа
//    И часовая свеча выбила минимум последних 24 часов (шорт: максимум), но закрылась обратно (вынос стопов);
//  • выход: трейлинг — с +1 ATR от средней цены стоп идёт за ценой на 0.5 ATR; фиксированного тейка нет;
//  • защита: после всех доливок часовая свеча против нас ≥ 3 ATR (новость) → закрыть по рынку;
//  • не закрылась за 168 часов — закрытие по рынку; не больше 8 позиций в одну сторону;
//  • издержки: 0.07% (комиссия + проскальзывание) на каждое открытие и закрытие каждой ноги.
// Позиции версии 1 (RSI ≤ 35, тейк +1.5 ATR, 30 монет), открытые до обновления, доводятся по старым правилам.
// ============================================================================

export const PAPER_SCALP_RULES = {
  version: 2,
  minTurnoverUsd: 100_000_000,
  excludeBases: ['BTC', 'ETH'],
  rsiDip: 45,
  dipLookback: 3,
  sleepyMomPct: [-3, 5] as [number, number],
  dcaAtAtr: [2, 4],
  dcaSizes: [1, 2],
  sweepLookback: 24,
  trailStartAtr: 1,
  trailDistAtr: 0.5,
  shockAtr: 3,
  horizonBars: 168,
  maxPerSide: 8,
  springLookback: 72,
  springRangeAtr: 8,
  springVolX: 1.5,
  costPerSide: 0.0007,
  unitNotionalUsd: 250, // для пересчёта в $: 10$ маржи × плечо 25
};

/** Правила версии 1 — только для доведения позиций, открытых до обновления. */
const PAPER_SCALP_RULES_V1 = {
  rsiDip: 35,
  dipLookback: 3,
  tpAtr: 1.5,
  dcaAtAtr: [2, 4],
  dcaSizes: [1, 1.5],
  tpFromAvgAtr: 1,
  horizonBars: 120,
  costPerSide: 0.0007,
};

export interface Bar1h {
  timestamp: number; // время открытия часа
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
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
  exit_reason?: 'take_profit' | 'time_exit' | 'trailing' | 'shock' | 'external';
  v?: number; // версия правил (нет — версия 1)
  trail_on?: boolean; // трейлинг включён
  ext?: number; // лучшая цена с момента включения трейлинга
  entry_type?: 'pullback' | 'spring'; // каким сигналом открыта
  ret?: number; // итог в долях номинала первой ноги, после издержек
  account_id?: string | null; // аккаунт, на котором ведётся позиция (нет — общий скальп до разделения, это основной аккаунт)
  note?: string;
  // --- реальный скальпинг: позиция с ордерами на бирже ---
  live?: boolean;
  trade_id?: number; // номер сделки в trades
  unit_qty?: number; // объём первой ноги в монетах (доливки — кратно ему)
  pending_exit?: PaperScalpPosition['exit_reason']; // решение закрыть принято, ордер ещё не исполнен
  pnl_usd?: number; // фактический итог сделки, $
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
  coinOk: boolean,
  btcDir: number
): { dir: 1 | -1; atr: number; signalTs: number; reason: string; entryType: 'pullback' | 'spring' } | null {
  if (!regimeDir || !coinOk || closed.length < 200) return null;
  const closes = closed.map((c) => c.close);
  const e20 = ema(closes, 20);
  const rsi = rsiSeries(closes);
  const atr = atrSeries(closed);
  const i = closed.length - 1;
  const d = regimeDir > 0 ? 1 : -1;
  const R = PAPER_SCALP_RULES;
  if (btcDir * d < 0) return null; // против режима BTC не входим
  const mom7 = (100 * d * (closes[i] - closes[i - 168])) / closes[i - 168];
  if (mom7 > R.sleepyMomPct[0] && mom7 < R.sleepyMomPct[1]) return null; // «сонная» монета
  let dipped = false;
  for (let j = i - R.dipLookback; j < i; j++) {
    if (j > 0 && (d > 0 ? rsi[j] <= R.rsiDip : rsi[j] >= 100 - R.rsiDip)) dipped = true;
  }
  const reclaim =
    d > 0 ? closes[i] > e20[i] && closes[i - 1] <= e20[i - 1] : closes[i] < e20[i] && closes[i - 1] >= e20[i - 1];
  if (!(atr[i] > 0)) return null;
  if (!dipped || !reclaim) {
    // второй вход: Wyckoff spring (лонг) / upthrust (шорт) по тренду
    const a = atr[i];
    let volSum = 0;
    for (let j = i - 19; j <= i; j++) volSum += closed[j].volume || 0;
    const volAvg = volSum / 20;
    if (!(volAvg > 0) || (closed[i].volume || 0) < R.springVolX * volAvg) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - R.springLookback; j < i; j++) {
      hi = Math.max(hi, closed[j].high);
      lo = Math.min(lo, closed[j].low);
    }
    if (hi - lo > R.springRangeAtr * a) return null;
    const bar = closed[i];
    const ok = d > 0 ? bar.low < lo && bar.close > lo : bar.high > hi && bar.close < hi;
    if (!ok) return null;
    return {
      dir: d as 1 | -1,
      atr: a,
      signalTs: bar.timestamp,
      entryType: 'spring',
      reason: `${d > 0 ? 'Spring: прокол минимума' : 'Upthrust: прокол максимума'} диапазона 72 ч (${((hi - lo) / a).toFixed(1)} ATR) и возврат внутрь, объём ×${((bar.volume || 0) / volAvg).toFixed(1)}, ход за 7 дней ${mom7.toFixed(1)}%`,
    };
  }
  return {
    dir: d as 1 | -1,
    atr: atr[i],
    signalTs: closed[i].timestamp,
    entryType: 'pullback',
    reason: `RSI(1H) был ${d > 0 ? '≤' : '≥'} ${d > 0 ? R.rsiDip : 100 - R.rsiDip}, свеча закрылась ${d > 0 ? 'выше' : 'ниже'} EMA20, ход за 7 дней ${mom7.toFixed(1)}%`,
  };
}

export function openPaperScalpPosition(
  pair: string,
  sig: { dir: 1 | -1; atr: number; signalTs: number; reason: string; entryType?: 'pullback' | 'spring' },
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
    tp: entryBar.open + sig.dir * R.trailStartAtr * sig.atr, // цена включения трейлинга
    v: 2,
    trail_on: false,
    entry_type: sig.entryType || 'pullback',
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
const legsAvg = (pos: PaperScalpPosition) => pos.legs.reduce((s, l) => s + l.size * l.entry, 0) / legsUnits(pos);

/** Плавающий результат открытой позиции по цене px (доля номинала первой ноги, с издержками входа и будущего выхода). */
export function paperScalpFloating(pos: PaperScalpPosition, px: number): number {
  return legsValue(pos, px) - 2 * openCost(pos);
}

/**
 * Обработать одну ЗАКРЫТУЮ часовую свечу. prev — закрытые часы ДО этой свечи (нужны последние 24).
 * Возвращает true, если позиция закрылась.
 */
export function managePaperScalpBar(pos: PaperScalpPosition, bar: Bar1h, prev: Bar1h[]): boolean {
  if (pos.status !== 'open' || bar.timestamp <= pos.last_bar_ts || !prev.length) return false;
  if (pos.v !== 2) return managePaperScalpBarV1(pos, bar, prev[prev.length - 1].close);
  const R = PAPER_SCALP_RULES;
  const d = pos.dir;
  const e0 = pos.legs[0].entry;
  const a = pos.atr;
  const end = bar.timestamp + 3_600_000;
  pos.last_bar_ts = bar.timestamp;
  pos.bars_held += 1;
  const adv = d > 0 ? bar.low : bar.high;
  const fav = d > 0 ? bar.high : bar.low;
  const cl = bar.close;
  // 1) трейлинг-стоп, выставленный по прошлым свечам (если час открылся за стопом — исполнение по открытию)
  if (pos.trail_on && pos.ext !== undefined) {
    const lvl = pos.ext - d * R.trailDistAtr * a;
    if (d > 0 ? adv <= lvl : adv >= lvl) {
      closePaper(pos, d > 0 ? Math.min(lvl, bar.open) : Math.max(lvl, bar.open), end, 'trailing');
      return true;
    }
  }
  // 2) доливка: уровень −2/−4 ATR пройден и свеча выбила минимум 24 часов, но закрылась обратно
  let added = false;
  if (pos.adds < R.dcaAtAtr.length) {
    const lvl = e0 - d * R.dcaAtAtr[pos.adds] * a;
    if (pos.touched < 0 && (d > 0 ? adv <= lvl : adv >= lvl)) pos.touched = pos.adds;
    const win = prev.slice(-R.sweepLookback);
    const lo = Math.min(...win.map((b) => b.low));
    const hi = Math.max(...win.map((b) => b.high));
    const sweep = d > 0 ? bar.low < lo && cl > lo : bar.high > hi && cl < hi;
    if (pos.touched === pos.adds && sweep) {
      pos.legs.push({ size: R.dcaSizes[pos.adds], entry: cl, ts: bar.timestamp });
      pos.adds += 1;
      pos.touched = -1;
      added = true;
    }
  }
  // 3) защита от новости: после всех доливок свеча против нас ≥ 3 ATR
  if (pos.adds === R.dcaAtAtr.length && -d * (cl - bar.open) >= R.shockAtr * a) {
    closePaper(pos, cl, end, 'shock');
    return true;
  }
  // 4) трейлинг: включается с +1 ATR от средней, стоп в 0.5 ATR за лучшей ценой (не в свече доливки)
  if (!added) {
    const avg = legsAvg(pos);
    if (!pos.trail_on) {
      if (d > 0 ? fav >= avg + R.trailStartAtr * a : fav <= avg - R.trailStartAtr * a) {
        pos.trail_on = true;
        pos.ext = fav;
      }
    } else {
      pos.ext = d > 0 ? Math.max(pos.ext!, fav) : Math.min(pos.ext!, fav);
    }
    if (pos.trail_on) {
      const lvl = pos.ext! - d * R.trailDistAtr * a;
      if (d > 0 ? cl <= lvl : cl >= lvl) {
        closePaper(pos, lvl, end, 'trailing'); // после нового экстремума цена в этом же часе ушла за стоп
        return true;
      }
    }
  }
  pos.tp = pos.trail_on ? pos.ext! - d * R.trailDistAtr * a : legsAvg(pos) + d * R.trailStartAtr * a;
  if (pos.bars_held >= R.horizonBars) {
    closePaper(pos, cl, end, 'time_exit');
    return true;
  }
  return false;
}

/** Ведение позиции по правилам версии 1 (тейк, доливки после свечи разворота, 120 часов). */
function managePaperScalpBarV1(pos: PaperScalpPosition, bar: Bar1h, prevClose: number): boolean {
  const R = PAPER_SCALP_RULES_V1;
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

function closePaper(pos: PaperScalpPosition, px: number, ts: number, reason: NonNullable<PaperScalpPosition['exit_reason']>) {
  pos.status = 'closed';
  pos.exit_price = px;
  pos.closed_ts = ts;
  pos.exit_reason = reason;
  pos.ret = Number((legsValue(pos, px) - 2 * openCost(pos)).toFixed(6));
}
