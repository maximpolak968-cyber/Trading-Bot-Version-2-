import React, { useEffect, useState } from 'react';

// Бумажный скальпинг 1H: панель итогов. Ордера на биржу не отправляются — бот только считает, что было бы.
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
  price?: number;
  avg_entry?: number;
  units?: number;
  floating?: number;
  floating_usd?: number;
  legs: Array<{ size: number; entry: number }>;
};
type Data = {
  started_at: number;
  coins: number;
  unit_usd: number;
  open: Pos[];
  closed: Pos[];
  stats: { closed: number; wins: number; avg_ret: number; total_usd: number; floating_usd: number; by_month: Array<{ month: string; usd: number }> };
};

const short = (p: string) => p.split('/')[0];
const fmtPx = (x: number) => (x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(4) : x.toPrecision(5));
const dt = (t?: number) => (t ? new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const usd = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}$`;

export default function PaperScalpPanel({ authToken }: { authToken?: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch('/api/v1/paper_scalp', { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} });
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
  }, [authToken]);

  if (error) return <div className="p-3 text-[11px] text-[#f87171]">{error}</div>;
  if (!data) return <div className="p-3 text-[11px] text-[#9ca3af]">Загрузка…</div>;
  const s = data.stats;
  const winRate = s.closed ? (100 * s.wins) / s.closed : 0;
  return (
    <div className="flex-1 overflow-auto p-2.5 space-y-3 text-[11px] text-[#d1d5db]">
      <div className="p-2.5 rounded bg-[#1e222d] border border-[#2a2e39] space-y-1">
        <div className="font-semibold text-white">Бумажный скальпинг 1H · проверка без ордеров</div>
        <div className="text-[10.5px] text-[#9ca3af]">
          Вход на откате по тренду (RSI ≤ 35 → возврат за EMA20, режим 1D+4H), тейк +1.5 ATR, до 2 доливок после свечи разворота
          (−2 и −4 ATR), выход через 5 суток. {data.coins} монет. Позиция = {data.unit_usd}$ номинала (10$ маржи × 25). Идёт с {dt(data.started_at)}.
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
        <div className="font-semibold text-white mb-1">Открытые ({data.open.length})</div>
        {data.open.length === 0 ? (
          <div className="text-[#6b7280] italic">Нет открытых бумажных позиций</div>
        ) : (
          <table className="w-full text-[10.5px] font-mono">
            <thead className="text-[#9ca3af]"><tr><th className="text-left">Пара</th><th className="text-left">Сторона</th><th className="text-right">Средняя</th><th className="text-right">Тейк</th><th className="text-right">Долив.</th><th className="text-right">Сейчас</th></tr></thead>
            <tbody>
              {data.open.map((p) => (
                <tr key={p.id} className="border-t border-[#242930]">
                  <td>{short(p.pair)}</td>
                  <td className={p.dir > 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}>{p.dir > 0 ? 'LONG' : 'SHORT'}</td>
                  <td className="text-right">{fmtPx(p.avg_entry || p.legs[0].entry)}</td>
                  <td className="text-right text-[#10b981]">{fmtPx(p.tp)}</td>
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
                <tr key={p.id} className="border-t border-[#242930]">
                  <td>{short(p.pair)}</td>
                  <td className={p.dir > 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}>{p.dir > 0 ? 'LONG' : 'SHORT'}</td>
                  <td title={p.exit_reason === 'take_profit' ? 'тейк' : 'выход по времени'}>{dt(p.closed_ts)} {p.exit_reason === 'take_profit' ? '' : '⏱'}</td>
                  <td className="text-right">{p.adds}</td>
                  <td className={`text-right ${(p.ret || 0) >= 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}`}>{usd((p.ret || 0) * data.unit_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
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
