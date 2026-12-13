import React, { useEffect, useState } from 'react';

// Скальпинг 1H: реальные сделки (переключатель и итоги аккаунта) и бумажная проверка тех же правил без ордеров.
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
  live?: boolean;
  pnl_usd?: number;
};
type LiveInfo = {
  enabled: boolean;
  stake_pct: number;
  is_testnet: boolean;
  stake_usd: number;
  leverage: number;
  open: number;
  floating_usd: number;
  closed: number;
  wins: number;
  total_usd: number;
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
  live?: LiveInfo | null;
  stats: { closed: number; wins: number; avg_ret: number; total_usd: number; floating_usd: number; by_month: Array<{ month: string; usd: number }>; by_entry?: Record<string, { closed: number; usd: number }> };
};

const short = (p: string) => p.split('/')[0];
const fmtPx = (x: number) => (x >= 100 ? x.toFixed(2) : x >= 1 ? x.toFixed(4) : x.toPrecision(5));
const dt = (t?: number) => (t ? new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const EXIT: Record<string, [string, string]> = { take_profit: ['тейк (правила v1)', ''], trailing: ['трейлинг', ''], shock: ['защита от новостной свечи', '⚡'], time_exit: ['выход по времени', '⏱'] };
EXIT.external = ['закрыта вручную или на бирже', '✋'];
const STAKES = [0.05, 0.1, 0.15, 0.25, 0.5];

/** Реальные сделки скальпа на аккаунте: переключатель, размер входа, итоги */
function LiveScalpBox({ live, account, authToken, onChanged }: { live: LiveInfo; account: { id: string; name: string }; authToken?: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async (patch: { enabled?: boolean; stake_pct?: number }) => {
    if (patch.enabled && !live.is_testnet && !window.confirm(`«${account.name}» — счёт с реальными деньгами. Включить реальные сделки скальпинга?`)) return;
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/v1/scalp_settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
        body: JSON.stringify({ account_id: account.id, ...patch }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `HTTP ${res.status}`);
      onChanged();
    } catch (e: any) {
      setErr(e?.message || 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`p-2.5 rounded border space-y-2 ${live.enabled ? 'bg-[#10241c] border-[#1f5a43]' : 'bg-[#16181c] border-[#2a2e39]'}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-white">Реальные сделки · {live.is_testnet ? 'тестовый счёт' : 'реальные деньги'}</div>
        <button
          type="button"
          disabled={busy}
          onClick={() => save({ enabled: !live.enabled })}
          className={`px-2.5 py-1 rounded font-semibold disabled:opacity-50 ${live.enabled ? 'bg-[#10b981] text-black' : 'bg-[#2a2e39] text-[#cfd6df]'}`}
        >
          {live.enabled ? 'Включены' : 'Выключены'}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[#9ca3af]">Вход, % депозита:</span>
        {STAKES.map((p) => (
          <button
            key={p}
            type="button"
            disabled={busy}
            onClick={() => save({ stake_pct: p })}
            className={`px-1.5 py-0.5 rounded font-mono disabled:opacity-50 ${Math.abs(live.stake_pct - p) < 1e-9 ? 'bg-[#2563eb] text-white' : 'bg-[#1e222d] text-[#cfd6df]'}`}
          >
            {p}
          </button>
        ))}
        <span className="text-[#9ca3af]">≈ {live.stake_usd.toFixed(2)}$ маржи × {live.leverage}; с двумя доливками — до ×4</span>
      </div>
      <div className="font-mono text-white">
        Открыто {live.open} ({usd(live.floating_usd)}) · закрыто {live.closed}{live.closed ? ` (в плюсе ${((100 * live.wins) / live.closed).toFixed(0)}%)` : ''} · итог {usd(live.total_usd)}
      </div>
      <div className="text-[10.5px] text-[#9ca3af]">
        {live.enabled
          ? 'Новые сигналы бот открывает ордерами на бирже; открытые сделки видны во вкладке «Скальпинг». На монету с открытым хеджем скальп не заходит.'
          : 'Новые сигналы считаются только на бумаге. Уже открытые реальные сделки бот доведёт до закрытия.'}
      </div>
      {err && <div className="text-[#ef4444]">{err}</div>}
    </div>
  );
}

const usd = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}$`;

/** Данные скальпинга выбранного аккаунта, обновление раз в минуту (панель и метки на графике) */
export function usePaperScalpData(authToken?: string, accountId?: string): { data: Data | null; error: string; reload: () => void } {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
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
  }, [authToken, accountId, tick]);
  return { data, error, reload: () => setTick((x) => x + 1) };
}

export default function PaperScalpPanel({
  data,
  error,
  selectedId,
  onPick,
  authToken,
  onReload,
}: {
  data: Data | null;
  error: string;
  selectedId?: number | null;
  onPick?: (p: Pos) => void;
  authToken?: string;
  onReload?: () => void;
}) {
  const rowCls = (p: Pos) =>
    `border-t border-[#242930] cursor-pointer hover:bg-[#1e222d] ${selectedId === p.id ? 'bg-[#2a2e39]' : ''}`;
  if (error) return <div className="p-3 text-[11px] text-[#f87171]">{error}</div>;
  if (!data) return <div className="p-3 text-[11px] text-[#9ca3af]">Загрузка…</div>;
  const s = data.stats;
  const winRate = s.closed ? (100 * s.wins) / s.closed : 0;
  return (
    <div className="flex-1 overflow-auto p-2.5 space-y-3 text-[11px] text-[#d1d5db]">
      {data.live && data.account && (
        <LiveScalpBox live={data.live} account={data.account} authToken={authToken} onChanged={() => onReload?.()} />
      )}
      <div className="p-2.5 rounded bg-[#1e222d] border border-[#2a2e39] space-y-1">
        <div className="font-semibold text-white">Скальпинг 1H · правила и бумажная проверка</div>
        <div className="text-[10.5px] text-[#60a5fa]">
          {data.account
            ? `Аккаунт: ${data.account.name} (${data.account.exchange === 'bybit' ? 'Bybit' : 'Binance'}) — у каждого аккаунта свой скальпинг и своя история`
            : 'Нет подключённого аккаунта биржи'}
        </div>
        <div className="text-[10.5px] text-[#9ca3af]">
          Правила v2: все фьючерсы на криптовалюты, кроме BTC и ETH, с оборотом ≥ 100 млн $ (сейчас {data.coins}). Вход на откате по тренду (RSI ≤ 45 → возврат за EMA20,
          режим 1D+4H, фильтр монет, без «сонных» монет и без входов против BTC); реальная сделка открывается только в свободную сторону монеты (против одной оставшейся ноги хеджа — можно, в ту же сторону или при двух ногах — нет); второй вход — Wyckoff spring/upthrust по тренду (прокол узкого диапазона 72 ч с объёмом и возврат внутрь, отмечен «W»). Доливки 1 → +1 → +2 только на выносе минимума 24 ч
          после −2 / −4 ATR. Выход трейлингом: с +1 ATR от средней, стоп в 0.5 ATR за ценой. После всех доливок свеча против нас ≥ 3 ATR —
          закрытие. Максимум 7 суток, до 8 позиций в одну сторону. Бумажная позиция = {data.unit_usd}$ номинала (10$ маржи × 25). Идёт с {dt(data.started_at)}.
          {data.legacy_closed ? ` Итоги считаются только по v2; закрытых по старым правилам: ${data.legacy_closed}.` : ''}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          ['Бумага: закрыто сделок', `${s.closed}`],
          ['В плюсе', s.closed ? `${winRate.toFixed(0)}%` : '—'],
          ['Средняя сделка', s.closed ? `${(100 * s.avg_ret).toFixed(2)}%` : '—'],
          ['Итог закрытых', usd(s.total_usd)],
          ['Открыто сейчас', `${data.open.filter((p) => !p.live).length}`],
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
          <div className="text-[#6b7280] italic">Нет открытых позиций</div>
        ) : (
          <table className="w-full text-[10.5px] font-mono">
            <thead className="text-[#9ca3af]"><tr><th className="text-left">Пара</th><th className="text-left">Сторона</th><th className="text-right">Средняя</th><th className="text-right" title="До включения трейлинга — цена включения, после — текущий стоп">Трейлинг</th><th className="text-right">Долив.</th><th className="text-right">Сейчас</th></tr></thead>
            <tbody>
              {data.open.map((p) => (
                <tr key={p.id} className={rowCls(p)} onClick={() => onPick?.(p)} title="Показать на графике">
                  <td title={p.live ? 'Реальная сделка на бирже' : 'Бумажная позиция'}>{p.live ? <span className="text-[#f59e0b]">⚡</span> : ''}{short(p.pair)}{p.entry_type === 'spring' ? ' W' : ''}</td>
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
        <div className="font-semibold text-white mb-1">Последние закрытые <span className="font-normal text-[10px] text-[#9ca3af]">· ⚡ — реальная сделка</span></div>
        {data.closed.length === 0 ? (
          <div className="text-[#6b7280] italic">Пока нет закрытых</div>
        ) : (
          <table className="w-full text-[10.5px] font-mono">
            <thead className="text-[#9ca3af]"><tr><th className="text-left">Пара</th><th className="text-left">Сторона</th><th className="text-left">Закрыта</th><th className="text-right">Долив.</th><th className="text-right">Итог</th></tr></thead>
            <tbody>
              {data.closed.slice(0, 40).map((p) => (
                <tr key={p.id} className={rowCls(p)} onClick={() => onPick?.(p)} title="Показать на графике">
                  <td title={p.live ? 'Реальная сделка на бирже' : 'Бумажная позиция'}>{p.live ? <span className="text-[#f59e0b]">⚡</span> : ''}{short(p.pair)}{p.entry_type === 'spring' ? ' W' : ''}</td>
                  <td className={p.dir > 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}>{p.dir > 0 ? 'LONG' : 'SHORT'}</td>
                  <td title={(EXIT[p.exit_reason || 'time_exit'] || EXIT.time_exit)[0]}>{dt(p.closed_ts)} {(EXIT[p.exit_reason || 'time_exit'] || EXIT.time_exit)[1]}</td>
                  <td className="text-right">{p.adds}</td>
                  <td className={`text-right ${(p.ret || 0) >= 0 ? 'text-[#10b981]' : 'text-[#ef4444]'}`}>{usd(p.live ? p.pnl_usd || 0 : (p.ret || 0) * data.unit_usd)}</td>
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
