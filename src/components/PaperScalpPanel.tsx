import React, { useEffect, useState } from 'react';

// Бумажный скальпинг 1H: панель итогов. Ордера на биржу не отправляются — бот только считает, что было бы.
export type PaperPos = Pos;
type Pos = {
  id: number;
  pair: string;
  dir: 1 | -1;
  status: 'open' | 'closed';
  opened_ts: number;
  closed_ts?: number;
  adds: number;
  tp: number;
  ret?: number;
  exit_reason?: string;
  v?: number;
  trail_on?: boolean;
  entry_type?: string;
  price?: number;
  avg_entry?: number;
  units?: number;
  floating?: number;
  floating_usd?: number;
  legs: Array<{ size: number; entry: number; ts: number }>;
  exit_price?: number;
};
export type PaperScalpData = Data;
type Data = {
  started_at: number;
  coins: number;
  unit_usd: number;
  legacy_closed?: number;
  open: Pos[];
  closed: Pos[];
  account?: { id: string; name: string; exchange: string } | null;
  stats: { closed: number; wins: number; avg_ret: number; total_usd: number; floating_usd: number; by_month: Array<{ month: string; usd: number }>; by_entry?: Record<string, { closed: number; usd: number }> };
};

const short = (p: string) => p.split('/')[0];
const fmtPx = (x: number) => (x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(4) : x.toPrecision(5));
const dt = (t?: number) => (t ? new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const EXIT: Record<string, [string, string]> = { take_profit: ['тейк (правила v1)', ''], trailing: ['трейлинг', ''], shock: ['защита от новостной свечи', '⚡'], time_exit: ['выход по времени', '⏱'] };
const usd = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}$`;

/** Данные бумажного скальпинга выбранного аккаунта, обновление раз в минуту (панель и метки на графике) */
export function usePaperScalpData(authToken?: string, accountId?: string): { data: Data | null; error: string } {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const q = accountId ? `?account_id=${encodeURIComponent(accountId)}` : '';
        const res = await fetch(`/api/v1/paper_scalp${q}`, { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} });
        if (!res.ok) throw new Error(res.status === 403 ? 'Доступно только владельцу' : `HTTP ${res.status}`);
        const j = await res.json();
        if (alive) { setData(j); setError(''); }
      } catch (e: any) {
        if (alive) setError(e?.message || 'Ошибка загрузки');
      }
    };
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [authToken, accountId]);
  return { data, error };
}

export default function PaperScalpPanel({
  data,
  error,
  selectedId,
  onPick,
}: {
  data: Data | null;
  error: string;
  selectedId?: number | null;
  onPick?: (p: Pos) => void;
}) {
  const rowCls = (p: Pos) =>
    `border-t border-[#242930] cursor-pointer hover:bg-[#1e222d] ${selectedId === p.id ? 'bg-[#2a2e39]' : ''}`;
  if (error) return <div className="p-3 text-[11px] text-[#f87171]">{error}</div>;
  if (!data) return <div className="p-3 text-[11px] text-[#9ca3af]">Загрузка…</div>;
  const s = data.stats;
  const winRate = s.closed ? (100 * s.wins) / s.closed : 0;
  return (
    <div className="flex-1 overflow-auto p-2.5 space-y-3 text-[11px] text-[#d1d5db]">
      <div className="p-2.5 rounded bg-[#1e222d] border border-[#2a2e39] space-y-1">
        <div className="font-semibold text-white">Бумажный скальпинг 1H · проверка без ордеров</div>
        <div className="text-[10.5px] text-[#60a5fa]">
          {data.account
            ? `Аккаунт: ${data.account.name} (${data.account.exchange === 'bybit' ? 'Bybit' : 'Binance'}) — у каждого аккаунта свой скальпинг и своя история`
            : 'Нет подключённого аккаунта биржи'}
        </div>
        <div className="text-[10.5px] text-[#9ca3af]">
          Правила v2: все фьючерсы на криптовалюты, кроме BTC и ETH, с оборотом ≥ 100 млн $ (сейчас {data.coins}). Вход на откате по тренду (RSI ≤ 45 → возврат за EMA20,
          режим 1D+4H, фильтр монет, без «сонных» монет и без входов против BTC); не входит в сторону, которую основной бот уже держит по монете (в противоположную — можно); второй вход — Wyckoff spring/upthrust по тренду (прокол узкого диапазона 72 ч с объёмом и возврат внутрь, отмечен «W»). Доливки 1 → +1 → +2 только на выносе минимума 24 ч
          после −2 / −4 ATR. Выход трейлингом: с +1 ATR от средней, стоп в 0.5 ATR за ценой. После всех доливок свеча против нас ≥ 3 ATR —
          закрытие. Максимум 7 суток, до 8 позиций в одну сторону. Позиция = {data.unit_usd}$ номинала (10$ маржи × 25). Идёт с {dt(data.started_at)}.
          {data.legacy_closed ? ` Итоги считаются только по v2; закрытых по старым правилам: ${data.legacy_closed}.` : ''}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          ['Закрыто сделок', `${s.closed}`],
          ['В плюсе', s.closed ? `${winRate.toFixed(0)}%` : '—'],
          ['Средняя сделка', s.closed ? `${(100 * s.avg_ret).toFixed(2)}%` : '—'],
          ['Итог закрытых', usd(s.total_usd)],
          ['Открыто сейчас', `${data.open.length}`],
          ['Плавающий результат', usd(s.floating_usd)],
        ].map(([k, v]) => (
          <div key={k} className="p-2 rounded bg-[#16181c] border border-[#2a2e39]">
            <div className="text-[10px] text-[#9ca3af]">{k}</div>
            <div className="text-[13px] font-mono text-white">{v}</div>
          </div>
        ))}
      </div>
      <div>
        <div className="font-semibold text-white mb-1">Открытые ({data.open.length}) <span className="font-normal text-[10px] text-[#9ca3af]">· нажми на строку — откроется график монеты с этой сделкой</span></div>
        {data.open.length === 0 ? (
          <div className="text-[#6b7280] italic">Нет открытых бумажных позиций</div>
        ) : (
          <table className="w-full text-[10.5px] font-mono">
            <thead className="text-[#9ca3af]"><tr><th className="text-left">Пара</th><th className="text-left">Сторона</th><th className="text-right">Средняя</th><th className="text-right" title="До включения трейлинга — цена включения, после — текущий стоп">Трейлинг</th><th className="text-right">Долив.</th><th className="text-right">Сейчас</th></tr></thead>
            <tbody>
              {data.open.map((p) => (
                <tr key={p.id} className={rowCls(p)} onClick={() => onPick?.(p)} title="Показать на графике">
                  <td>{short(p.pair)}{p.entry_type === 'spring' ? ' W' : ''}</td>
                  <td className={p.dir > 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}>{p.dir > 0 ? 'LONG' : 'SHORT'}</td>
                  <td className="text-right">{fmtPx(p.avg_entry || p.legs[0].entry)}</td>
                  <td className={`text-right ${p.trail_on ? 'text-[#10b981]' : 'text-[#9ca3af]'}`}>{p.v === 2 ? (p.trail_on ? '◆ ' : '') : 'v1 '}{fmtPx(p.tp)}</td>
                  <td className="text-right">{p.adds}</td>
                  <td className={`text-right ${(p.floating_usd || 0) >= 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}`}>{usd(p.floating_usd || 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div>
        <div className="font-semibold text-white mb-1">Последние закрытые</div>
        {data.closed.length === 0 ? (
          <div className="text-[#6b7280] italic">Пока нет закрытых</div>
        ) : (
          <table className="w-full text-[10.5px] font-mono">
            <thead className="text-[#9ca3af]"><tr><th className="text-left">Пара</th><th className="text-left">Сторона</th><th className="text-left">Закрыта</th><th className="text-right">Долив.</th><th className="text-right">Итог</th></tr></thead>
            <tbody>
              {data.closed.slice(0, 40).map((p) => (
                <tr key={p.id} className={rowCls(p)} onClick={() => onPick?.(p)} title="Показать на графике">
                  <td>{short(p.pair)}{p.entry_type === 'spring' ? ' W' : ''}</td>
                  <td className={p.dir > 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}>{p.dir > 0 ? 'LONG' : 'SHORT'}</td>
                  <td title={(EXIT[p.exit_reason || 'time_exit'] || EXIT.time_exit)[0]}>{dt(p.closed_ts)} {(EXIT[p.exit_reason || 'time_exit'] || EXIT.time_exit)[1]}</td>
                  <td className="text-right">{p.adds}</td>
                  <td className={`text-right ${(p.ret || 0) >= 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}`}>{usd((p.ret || 0) * data.unit_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {s.by_entry && s.closed > 0 && (
        <div className="text-[10.5px] text-[#9ca3af]">
          По входам: откат — {s.by_entry.pullback?.closed || 0} сделок, {usd(s.by_entry.pullback?.usd || 0)}; Wyckoff (W) — {s.by_entry.spring?.closed || 0} сделок, {usd(s.by_entry.spring?.usd || 0)}
        </div>
      )}
      {s.by_month.length > 0 && (
        <div>
          <div className="font-semibold text-white mb-1">По месяцам</div>
          {s.by_month.map((m) => (
            <div key={m.month} className="flex justify-between font-mono border-t border-[#242930] py-0.5">
              <span>{m.month}</span>
              <span className={m.usd >= 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}>{usd(m.usd)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
