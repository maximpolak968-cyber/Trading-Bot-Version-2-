/**
 * Ранний выход пары: основная нога прошла не меньше 70% пути к цели и 24 часа не ставит новый экстремум в её сторону —
 * закрываем обе ноги с прибылью, не дожидаясь цели. Проверено на истории (2020–21: средний год 112% → 140%,
 * 2022–26: 58% → 61%). Более мягкие варианты (50% пути, 12 часов), трейлинг и фиксированные 80–90% пути хуже ожидания цели.
 */
export const EARLY_EXIT = { minProgress: 0.7, stallHours: 24 } as const;

const HOUR_MS = 3600 * 1000;

/** Доля пути от входа до цели (0 — вход, 1 — цель, меньше 0 — цена против нас). null — цель не в стороне прибыли. */
export function targetProgress(entry: number, target: number, isShort: boolean, price: number): number | null {
  const d = isShort ? -1 : 1;
  const way = d * (target - entry);
  if (!(entry > 0) || !(target > 0) || !(price > 0) || !(way > 0)) return null;
  return (d * (price - entry)) / way;
}

/**
 * candles1h — часовые свечи по возрастанию времени, последняя может быть незакрытой.
 * Путь считаем по закрытию последней закрытой свечи; новый экстремум в текущем часе тоже отменяет выход.
 */
export function checkStalledNearTarget(params: {
  candles1h: Array<{ timestamp: number; high: number; low: number; close: number }>;
  entry: number;
  target: number;
  isShort: boolean;
  openedAt: number;
  now: number;
}): { exit: boolean; progress: number; stalledHours: number } {
  const { entry, target, isShort, openedAt, now } = params;
  const none = { exit: false, progress: 0, stalledHours: 0 };
  const hourNow = Math.floor(now / HOUR_MS) * HOUR_MS;
  const openHour = Math.floor(openedAt / HOUR_MS) * HOUR_MS;
  const bars = params.candles1h.filter((c) => c.timestamp >= openHour && c.timestamp <= hourNow);
  const closed = bars.filter((c) => c.timestamp < hourNow);
  const last = closed[closed.length - 1];
  // свежие данные обязательны: последняя закрытая свеча — предыдущий час
  if (!last || last.timestamp !== hourNow - HOUR_MS) return none;
  const progress = targetProgress(entry, target, isShort, last.close);
  if (progress === null) return none;
  let best = isShort ? Infinity : -Infinity;
  let bestAt = openHour;
  for (const c of bars) {
    const edge = isShort ? c.low : c.high;
    if (isShort ? edge < best : edge > best) {
      best = edge;
      bestAt = c.timestamp;
    }
  }
  const stalledHours = (hourNow - bestAt) / HOUR_MS;
  return {
    exit: progress >= EARLY_EXIT.minProgress && stalledHours >= EARLY_EXIT.stallHours,
    progress,
    stalledHours,
  };
}
