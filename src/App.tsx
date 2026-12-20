import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  DollarSign,
  LayoutGrid,
  LineChart,
  List,
  Sun,
  RotateCw,
  ChevronDown,
  Check,
  Key,
  ShieldCheck,
} from 'lucide-react';
import {
  PairCandlesResponse,
  FreqtradeTrade,
  ProfitSummary,
  DailyRecord,
  BalanceResponse,
  WhitelistResponse,
  PairPerformance,
  PairLock,
  BotLogEntry,
  BotConfig,
  PlotConfig,
  BotChartLevel,
  ChartDrawingObject,
  ExchangeAccount,
  parseDataframeToCandles,
} from './types/frequi';
import { TradeView, RightPanelSection } from './components/TradeView';
import { DashboardView } from './components/DashboardView';
import { CandleChart, TradeLevelUpdatePayload, QuickOrderFromChartPayload } from './components/CandleChart';
import { PairlistLogsView } from './components/PairlistLogsView';
import { ExchangeAccountsView } from './components/ExchangeAccountsView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { freeMarginUsdt } from './bot/freeMargin';
import { SiteLoginScreen, SiteSettingsModal, AuthSessionState } from './components/SiteAuthGate';

type ActiveRoute = 'trade' | 'dashboard' | 'chart' | 'accounts' | 'logs';

// Official Freqtrade Robot Emblem SVG matching the top-left logo in all screenshots
const FreqtradeLogoSVG: React.FC = () => (
  <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0">
    <circle cx="18" cy="18" r="16.5" fill="#13171d" stroke="#cfd6df" strokeWidth="1.5" />
    {/* Antenna */}
    <line x1="18" y1="3.5" x2="18" y2="7.5" stroke="#00b4d8" strokeWidth="1.8" />
    <circle cx="18" cy="3" r="1.6" fill="#00b4d8" />
    {/* Robot Head */}
    <rect x="10.5" y="7.5" width="15" height="9.5" rx="2.5" fill="#e2e8f0" stroke="#00b4d8" strokeWidth="1.2" />
    <circle cx="14.5" cy="12" r="1.6" fill="#0f172a" />
    <circle cx="21.5" cy="12" r="1.6" fill="#0f172a" />
    {/* Ears */}
    <rect x="8" y="10" width="2" height="4.5" rx="1" fill="#00b4d8" />
    <rect x="26" y="10" width="2" height="4.5" rx="1" fill="#00b4d8" />
    {/* Robot Body with Bitcoin B */}
    <rect x="9.5" y="18.5" width="17" height="12" rx="3" fill="#00a8b5" stroke="#e2e8f0" strokeWidth="1.2" />
    <text x="18" y="27.2" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="bold" fontFamily="monospace">
      ₿
    </text>
  </svg>
);

export default function App() {
  const [authToken, setAuthToken] = useState<string>(() => {
    try {
      return localStorage.getItem('scalpbot_auth_token') || '';
    } catch {
      return '';
    }
  });
  const [authState, setAuthState] = useState<AuthSessionState>({
    loading: true,
    require_login: true,
    password_changed: false,
    owner_login: 'admin',
    authenticated: false,
    role: 'owner',
    login: 'admin',
  });
  const [showSiteSettingsModal, setShowSiteSettingsModal] = useState<boolean>(false);

  const [activeRoute, setActiveRoute] = useState<ActiveRoute>('trade');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [dynamicUpdate, setDynamicUpdate] = useState<boolean>(true);

  const [selectedPair, setSelectedPair] = useState<string>(() => {
    try {
      return localStorage.getItem('scalpbot_selected_pair') || 'ETH/USDT:USDT';
    } catch {
      return 'ETH/USDT:USDT';
    }
  });
  const [timeframe, setTimeframe] = useState<string>(() => {
    try {
      return localStorage.getItem('scalpbot_timeframe') || '1h';
    } catch {
      return '1h';
    }
  });
  const [strategy, setStrategy] = useState<string>('ScalpingStrategy');

  useEffect(() => {
    try {
      if (selectedPair) localStorage.setItem('scalpbot_selected_pair', selectedPair);
    } catch {
      // ignore storage error
    }
  }, [selectedPair]);

  useEffect(() => {
    try {
      if (timeframe) localStorage.setItem('scalpbot_timeframe', timeframe);
    } catch {
      // ignore storage error
    }
  }, [timeframe]);

  const [botConfig, setBotConfig] = useState<BotConfig | null>(null);
  const [dataframe, setDataframe] = useState<PairCandlesResponse | null>(null);
  const [openTrades, setOpenTrades] = useState<FreqtradeTrade[]>([]);
  const [closedTrades, setClosedTrades] = useState<FreqtradeTrade[]>([]);
  const [, setProfit] = useState<ProfitSummary | null>(null);
  const [daily, setDaily] = useState<DailyRecord[]>([]);
  const [balance, setBalance] = useState<BalanceResponse | null>(null);
  const [whitelist, setWhitelist] = useState<WhitelistResponse | null>(null);
  const [blacklist, setBlacklist] = useState<string[]>([]);
  const [performance, setPerformance] = useState<PairPerformance[]>([]);
  const [locks, setLocks] = useState<PairLock[]>([]);
  const [logs, setLogs] = useState<BotLogEntry[]>([]);
  const [botLevels, setBotLevels] = useState<BotChartLevel[]>([]);
  const [drawings, setDrawings] = useState<ChartDrawingObject[]>([]);

  // Подключённые API-аккаунты владельца и людей (Binance, Bybit, OKX, Bitget, BingX)
  const [accounts, setAccounts] = useState<ExchangeAccount[]>([]);
  // Аккаунты на Testnet: их сделки не пересчитываем по тикам основного рынка.
  // Сделки владельца хранятся с account_id = 'master' — он тоже Testnet, если все включённые аккаунты владельца на Testnet.
  const testnetAccountIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const ids = new Set<string>(accounts.filter((a) => a.is_testnet).map((a) => a.id));
    const ownerEnabled = accounts.filter((a) => a.enabled && a.is_owner);
    if (ownerEnabled.length > 0 && ownerEnabled.every((a) => a.is_testnet)) ids.add('master');
    testnetAccountIdsRef.current = ids;
  }, [accounts]);
  const [wsLiveConnected, setWsLiveConnected] = useState<boolean>(false);

  const [loadingChart, setLoadingChart] = useState<boolean>(false);

  // Force Entry Modal State
  const [showForceEnterModal, setShowForceEnterModal] = useState<boolean>(false);
  const [forcePair, setForcePair] = useState<string>('ETH/USDT:USDT');
  const [forceSide, setForceSide] = useState<'long' | 'short' | 'hedge'>('long');
  const [forceStake, setForceStake] = useState<number>(25);
  const [forceLeverage, setForceLeverage] = useState<number>(25);
  const [submittingForce, setSubmittingForce] = useState<boolean>(false);

  // Right panel active section & notification banner for automatic trade movement
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelSection>('open');
  const [statusNotification, setStatusNotification] = useState<string | null>(null);

  // Plot Config with TradingView indicators & quick order buttons
  const [plotConfig, setPlotConfig] = useState<PlotConfig>(() => {
    const defaults: PlotConfig = {
    showCandles: true,
    showVolume: true,
    showEntry: true,
    showExit: true,
    showTrades: true,
    showChartAreas: true,
    heikinAshi: false,
    showEma20: false,
    showEma50: false,
    showSma200: false,
    showBollinger: false,
    showVwap: false,
    showVolumeProfile: false,
    showRsi: false,
    showMacd: false,
    showQuickOrderButtons: true,
    };
    // Индикаторы, их периоды, лог-шкала и высота нижних панелей сохраняются между перезагрузками
    try {
      const saved = JSON.parse(localStorage.getItem('scalpbot_plot_config') || 'null');
      if (saved && typeof saved === 'object') return { ...defaults, ...saved };
    } catch {
      // повреждённые настройки — берём по умолчанию
    }
    return defaults;
  });
  useEffect(() => {
    try {
      localStorage.setItem('scalpbot_plot_config', JSON.stringify(plotConfig));
    } catch {
      // нет доступа к хранилищу — просто не сохраняем
    }
  }, [plotConfig]);

  const candleAbortRef = useRef<AbortController | null>(null);

  const fetchCandles = useCallback(
    async (pairArg = selectedPair, tfArg = timeframe, stratArg = strategy) => {
      if (candleAbortRef.current) {
        candleAbortRef.current.abort();
      }
      const controller = new AbortController();
      candleAbortRef.current = controller;
      setLoadingChart(true);
      try {
        const res = await fetch(
          `/api/v1/pair_candles?pair=${encodeURIComponent(pairArg)}&timeframe=${encodeURIComponent(tfArg)}&strategy=${encodeURIComponent(stratArg)}&limit=1000`,
          { signal: controller.signal, headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }
        );
        if (res.ok && !controller.signal.aborted) {
          const data: PairCandlesResponse = await res.json();
          if (!controller.signal.aborted) {
            setDataframe(data);
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Failed to fetch pair_candles:', err);
        }
      } finally {
        if (candleAbortRef.current === controller) {
          candleAbortRef.current = null;
          setLoadingChart(false);
        }
      }
    },
    [selectedPair, timeframe, strategy, authToken]
  );

  const lastLevelMutationTsRef = useRef<number>(0);
  const pendingLevelMutationsRef = useRef<number>(0);
  const openTradesRef = useRef<FreqtradeTrade[]>([]);
  openTradesRef.current = openTrades;
  const botLevelsRef = useRef<BotChartLevel[]>([]);
  botLevelsRef.current = botLevels;
  const levelsViewKeyRef = useRef('');
  levelsViewKeyRef.current = `${selectedPair}|${timeframe}`;

  const fetchPairBotLevels = useCallback(
    async (pairArg = selectedPair, tfArg = timeframe) => {
      const reqStartTs = Date.now();
      if (
        pendingLevelMutationsRef.current > 0 ||
        reqStartTs - lastLevelMutationTsRef.current < 3000
      ) {
        return;
      }
      try {
        const res = await fetch(
          `/api/v1/pair_levels?pair=${encodeURIComponent(pairArg)}&timeframe=${encodeURIComponent(tfArg)}`,
          {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          }
        );
        if (res.ok) {
          const data = await res.json();
          // Ответ для уже переключённой пары/таймфрейма отбрасываем: иначе при быстром переключении
          // на графике оставались уровни предыдущего таймфрейма.
          if (levelsViewKeyRef.current !== `${pairArg}|${tfArg}`) return;
          if (
            pendingLevelMutationsRef.current === 0 &&
            reqStartTs >= lastLevelMutationTsRef.current &&
            Date.now() - lastLevelMutationTsRef.current >= 3000
          ) {
            setBotLevels(data.levels || []);
          }
        }
      } catch (err) {
        console.error('Failed to fetch pair_levels:', err);
      }
    },
    [authToken, selectedPair, timeframe]
  );

  const fetchPairDrawings = useCallback(
    async (pairArg = selectedPair) => {
      try {
        const res = await fetch(`/api/v1/chart_drawings?pair=${encodeURIComponent(pairArg)}`, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          setDrawings(data.drawings || []);
        }
      } catch (err) {
        console.error('Failed to fetch chart_drawings:', err);
      }
    },
    [authToken, selectedPair]
  );

  // Раньше сайт хранил API-ключи и секреты бирж открытым текстом в localStorage браузера и сам загружал их
  // обратно на сервер, если там не было аккаунтов. Так на сервер возвращались старые ключи от чужих/устаревших
  // счетов. Ключи теперь хранятся только на сервере; оставшиеся в браузере копии стираются при открытии сайта.
  useEffect(() => {
    try {
      const staleKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('scalpbot_saved_accounts_vault_')) staleKeys.push(key);
      }
      staleKeys.forEach((key) => localStorage.removeItem(key));
    } catch {
      // localStorage недоступен — нечего чистить
    }
  }, []);

  // ===== Просмотр по аккаунтам (только владелец) =====
  // Каждый аккаунт торгует сам по себе. Владелец выбирает, чьи сделки, график и баланс смотреть:
  // конкретный аккаунт или «Все аккаунты». Выбор запоминается в браузере.
  const [viewAccountId, setViewAccountId] = useState<string>(() => {
    try {
      return localStorage.getItem('scalpbot_view_account') || '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      if (viewAccountId) localStorage.setItem('scalpbot_view_account', viewAccountId);
    } catch {
      /* ignore */
    }
  }, [viewAccountId]);
  const viewableAccounts = useMemo(() => accounts.filter((a) => a.enabled), [accounts]);
  const showAccountSwitcher = authState.role === 'owner' && viewableAccounts.length > 1;
  const viewAccount = useMemo(() => {
    if (!showAccountSwitcher || viewAccountId === 'all') return null;
    return viewableAccounts.find((a) => a.id === viewAccountId) || viewableAccounts[0] || null;
  }, [showAccountSwitcher, viewAccountId, viewableAccounts]);
  const tradeInView = useCallback(
    (t: FreqtradeTrade) =>
      !viewAccount ||
      t.account_id === viewAccount.id ||
      // сделки основного аккаунта сервер помечает как 'master' (или без аккаунта) — различаем по бирже
      ((!t.account_id || t.account_id === 'master') && String(t.exchange || '').toLowerCase() === viewAccount.exchange),
    [viewAccount]
  );
  const viewOpenTrades = useMemo(
    () => (viewAccount ? openTrades.filter(tradeInView) : openTrades),
    [viewAccount, openTrades, tradeInView]
  );
  const viewClosedTrades = useMemo(
    () => (viewAccount ? closedTrades.filter(tradeInView) : closedTrades),
    [viewAccount, closedTrades, tradeInView]
  );
  const viewBalance = useMemo<BalanceResponse | null>(() => {
    if (!viewAccount) return balance;
    const wallet = Number(viewAccount.wallet_balance_usdt ?? viewAccount.balance_usdt ?? 0);
    const used = Number(viewAccount.used_margin_usdt || 0);
    const upl = Number(viewAccount.unrealized_pnl || 0);
    const closedPnl = viewClosedTrades.reduce((sum, t) => sum + (Number(t.profit_abs) || 0), 0);
    return {
      currencies: balance?.currencies || [],
      total: wallet,
      wallet_balance: wallet,
      value: wallet,
      unrealized_pnl: upl,
      used_margin: used,
      available_balance: freeMarginUsdt(wallet, upl, used, viewAccount.available_balance_usdt),
      equity_balance: Number(viewAccount.equity_usdt ?? wallet + upl),
      symbol: 'USDT',
      starting_capital: Number((wallet - closedPnl).toFixed(2)),
      starting_capital_ratio: 0,
    };
  }, [viewAccount, balance, viewClosedTrades]);

  const fetchAccounts = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/accounts', {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setAccounts(data.accounts || []);
      }
    } catch (err) {
      console.error('Failed to fetch accounts:', err);
    }
  }, [authToken]);

  const fetchBotState = useCallback(async () => {
    const reqStartTs = Date.now();
    try {
      const authHeaders: Record<string, string> = authToken
        ? { Authorization: `Bearer ${authToken}` }
        : {};
      const [
        cfgRes,
        statusRes,
        tradesRes,
        profitRes,
        dailyRes,
        balRes,
        wlRes,
        blRes,
        perfRes,
        locksRes,
        logsRes,
      ] = await Promise.all([
        fetch('/api/v1/show_config', { headers: authHeaders }),
        fetch('/api/v1/status', { headers: authHeaders }),
        fetch('/api/v1/trades', { headers: authHeaders }),
        fetch('/api/v1/profit', { headers: authHeaders }),
        fetch('/api/v1/daily', { headers: authHeaders }),
        fetch('/api/v1/balance', { headers: authHeaders }),
        fetch('/api/v1/whitelist', { headers: authHeaders }),
        fetch('/api/v1/blacklist', { headers: authHeaders }),
        fetch('/api/v1/performance', { headers: authHeaders }),
        fetch('/api/v1/locks', { headers: authHeaders }),
        fetch('/api/v1/logs', { headers: authHeaders }),
      ]);

      if (cfgRes.ok) setBotConfig(await cfgRes.json());
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        if (
          pendingLevelMutationsRef.current === 0 &&
          reqStartTs >= lastLevelMutationTsRef.current &&
          Date.now() - lastLevelMutationTsRef.current >= 3000
        ) {
          setOpenTrades(statusData);
        }
      }
      if (tradesRes.ok) {
        const td = await tradesRes.json();
        setClosedTrades(td.trades || []);
      }
      if (profitRes.ok) setProfit(await profitRes.json());
      if (dailyRes.ok) {
        const dd = await dailyRes.json();
        setDaily(dd.data || []);
      }
      if (balRes.ok) setBalance(await balRes.json());
      if (wlRes.ok) setWhitelist(await wlRes.json());
      if (blRes.ok) {
        const bd = await blRes.json();
        setBlacklist(bd.blacklist || []);
      }
      if (perfRes.ok) setPerformance(await perfRes.json());
      if (locksRes.ok) {
        const ld = await locksRes.json();
        setLocks(ld.locks || []);
      }
      if (logsRes.ok) {
        const lg = await logsRes.json();
        setLogs(lg.logs || []);
      }
    } catch (err) {
      console.error('Error syncing Freqtrade state:', err);
    }
  }, [authToken]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const inviteToken = params.get('invite') || '';
        const clientCode = params.get('client') || params.get('code') || '';
        let statusUrl = '/api/v1/auth/status';
        if (inviteToken) {
          statusUrl += `?invite=${encodeURIComponent(inviteToken)}`;
        } else if (clientCode) {
          statusUrl += `?client=${encodeURIComponent(clientCode)}`;
        }

        const res = await fetch(statusUrl, {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (data.token) {
            try {
              localStorage.setItem('scalpbot_auth_token', String(data.token));
            } catch {
              // ignore storage error
            }
            setAuthToken(String(data.token));
            // Clean ?invite=... or ?client=... from address bar after successful authentication
            if ((inviteToken || clientCode) && window.history?.replaceState) {
              params.delete('invite');
              params.delete('client');
              params.delete('code');
              const nextSearch = params.toString();
              const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
              window.history.replaceState({}, '', nextUrl);
            }
          }
          setAuthState({
            loading: false,
            require_login: Boolean(data.require_login),
            password_changed: Boolean(data.password_changed),
            has_env_secrets: Boolean(data.has_env_secrets),
            owner_login: String(data.owner_login || 'admin'),
            authenticated: Boolean(data.authenticated),
            role: data.role === 'client' ? 'client' : 'owner',
            user_id: data.user_id ? String(data.user_id) : undefined,
            login: String(data.login || data.owner_login || 'admin'),
            account_id: data.account_id,
            client_code: data.client_code || clientCode,
          });
        } else if (!cancelled) {
          setAuthState((prev) => ({ ...prev, loading: false }));
        }
      } catch {
        if (!cancelled) {
          setAuthState((prev) => ({ ...prev, loading: false }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  // График Testnet: живых тиков тестовой биржи по WebSocket нет, поэтому раз в 4 с тихо подтягиваем
  // последние свечи (сервер обновляет только хвост истории) — без индикатора загрузки и сброса запроса.
  const silentCandleBusyRef = useRef(false);
  const isTestnetChart = String(dataframe?.exchange_source || '').toLowerCase().includes('testnet');
  useEffect(() => {
    if (!isTestnetChart || !autoRefresh || !dynamicUpdate) return;
    const timer = setInterval(async () => {
      if (document.hidden || silentCandleBusyRef.current || candleAbortRef.current) return;
      silentCandleBusyRef.current = true;
      const pairAtStart = selectedPair;
      const tfAtStart = timeframe;
      try {
        const res = await fetch(
          `/api/v1/pair_candles?pair=${encodeURIComponent(pairAtStart)}&timeframe=${encodeURIComponent(tfAtStart)}&strategy=${encodeURIComponent(strategy)}&limit=1000`,
          { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }
        );
        if (res.ok) {
          const data: PairCandlesResponse = await res.json();
          setDataframe((prev) =>
            prev && prev.pair === pairAtStart && prev.timeframe === tfAtStart ? data : prev
          );
        }
      } catch {
        // сеть недоступна — попробуем на следующем тике
      } finally {
        silentCandleBusyRef.current = false;
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [isTestnetChart, autoRefresh, dynamicUpdate, selectedPair, timeframe, strategy, authToken]);

  const fetchCandlesRef = useRef(fetchCandles);
  useEffect(() => {
    fetchCandlesRef.current = fetchCandles;
  }, [fetchCandles]);

  const fetchPairBotLevelsRef = useRef(fetchPairBotLevels);
  useEffect(() => {
    fetchPairBotLevelsRef.current = fetchPairBotLevels;
  }, [fetchPairBotLevels]);

  const wsRef = useRef<WebSocket | null>(null);
  const wsLiveConnectedRef = useRef<boolean>(false);
  wsLiveConnectedRef.current = wsLiveConnected;
  const selectedPairRef = useRef<string>(selectedPair);
  selectedPairRef.current = selectedPair;
  const timeframeRef = useRef<string>(timeframe);
  timeframeRef.current = timeframe;
  const authTokenRef = useRef<string>(authToken);
  authTokenRef.current = authToken;
  const authClientCodeRef = useRef<string>(authState.client_code || '');
  authClientCodeRef.current = authState.client_code || '';
  const authRoleRef = useRef<'owner' | 'client'>(authState.role);
  authRoleRef.current = authState.role;
  const dynamicUpdateRef = useRef<boolean>(dynamicUpdate);
  dynamicUpdateRef.current = dynamicUpdate;
  const autoRefreshRef = useRef<boolean>(autoRefresh);
  autoRefreshRef.current = autoRefresh;

  // Real-time /ws/live WebSocket stream from server (Zero-delay Futures Mark/Orderbook, candles, trades, PnL)
  useEffect(() => {
    if (authState.loading || (authState.require_login && !authState.authenticated)) {
      return;
    }

    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let backoffMs = 500;

    const applySnapshotPayload = (snap: any, snapTs: number) => {
      if (!snap || typeof snap !== 'object') return;
      if (snap.botConfig) setBotConfig(snap.botConfig);
      if (
        Array.isArray(snap.openTrades) &&
        pendingLevelMutationsRef.current === 0 &&
        snapTs >= lastLevelMutationTsRef.current &&
        Date.now() - lastLevelMutationTsRef.current >= 3000
      ) {
        setOpenTrades(snap.openTrades);
      }
      if (Array.isArray(snap.closedTrades)) setClosedTrades(snap.closedTrades);
      if (snap.balance) setBalance(snap.balance);
      if (snap.profit) setProfit(snap.profit);
      if (Array.isArray(snap.daily)) setDaily(snap.daily);
      if (Array.isArray(snap.logs)) setLogs(snap.logs);
      if (Array.isArray(snap.accounts)) {
        setAccounts(snap.accounts);
      }
    };

    const connectLiveWs = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams();
      if (authTokenRef.current) qs.set('token', authTokenRef.current);
      if (authClientCodeRef.current) qs.set('client', authClientCodeRef.current);
      qs.set('pair', selectedPairRef.current);
      qs.set('timeframe', timeframeRef.current);

      let ws: WebSocket;
      try {
        ws = new WebSocket(`${proto}//${window.location.host}/ws/live?${qs.toString()}`);
      } catch {
        setWsLiveConnected(false);
        reconnectTimer = setTimeout(connectLiveWs, backoffMs);
        backoffMs = Math.min(5000, Math.round(backoffMs * 1.6));
        return;
      }

      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        backoffMs = 500;
        setWsLiveConnected(true);
        try {
          ws.send(
            JSON.stringify({
              op: 'subscribe',
              pair: selectedPairRef.current,
              timeframe: timeframeRef.current,
              token: authTokenRef.current,
              client: authClientCodeRef.current,
            })
          );
        } catch {
          // ignore
        }
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ op: 'ping' }));
            } catch {
              // ignore
            }
          }
        }, 15000);
      };

      ws.onmessage = (ev) => {
        if (disposed) return;
        let msg: any;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'snapshot' || msg.type === 'state:sync') {
          const msgTs = Number(msg.ts || msg.data?.timestamp || Date.now());
          applySnapshotPayload(msg.data, msgTs);
          return;
        }

        if (msg.type === 'ticker:batch' && Array.isArray(msg.tickers) && msg.tickers.length > 0) {
          if (!autoRefreshRef.current) return;

          const byExAndPair = new Map<string, any>();
          const byPairLatest = new Map<string, any>();
          for (const tk of msg.tickers) {
            if (!tk || !tk.pair) continue;
            const exName = String(tk.exchange || '').toLowerCase();
            const exKey = `${exName}:${tk.pair}`;
            byExAndPair.set(exKey, tk);
            const prevTk = byPairLatest.get(tk.pair);
            if (
              !prevTk ||
              exName === 'bybit' ||
              (String(prevTk.exchange || '').toLowerCase() !== 'bybit' &&
                Number(tk.updatedAt || 0) >= Number(prevTk.updatedAt || 0))
            ) {
              byPairLatest.set(tk.pair, tk);
            }
          }

          setWhitelist((prev) => {
            if (!prev || !Array.isArray(prev.pair_metrics)) return prev;
            let changed = false;
            const nextMetrics = prev.pair_metrics.map((cur) => {
              // Strictly use Bybit ticker for canonical pair list so sidebar prices never jump between Bybit & Binance
              const tk = byExAndPair.get(`bybit:${cur.pair}`);
              const livePx = Number(tk?.markPrice || tk?.price || 0);
              if (!tk || livePx <= 0 || livePx === cur.price) return cur;
              changed = true;
              const has24hStats = typeof tk.volume24h === 'number' && tk.volume24h > 0;
              return {
                ...cur,
                price: livePx,
                change24h:
                  has24hStats && typeof tk.change24h === 'number' ? tk.change24h : cur.change24h,
                volume24h: has24hStats ? tk.volume24h : cur.volume24h,
                high24h:
                  has24hStats && typeof tk.high24h === 'number' && tk.high24h > 0
                    ? tk.high24h
                    : cur.high24h,
                low24h:
                  has24hStats && typeof tk.low24h === 'number' && tk.low24h > 0
                    ? tk.low24h
                    : cur.low24h,
              };
            });
            return changed ? { ...prev, pair_metrics: nextMetrics } : prev;
          });

          setOpenTrades((prev) => {
            if (!prev.length) return prev;
            let anyChanged = false;
            const updated = prev.map((t) => {
              // Цены тиков — с основного рынка. Для сделок на Testnet-аккаунте цену и PnL присылает сервер
              // по данным самой тестовой биржи, поэтому здесь их не пересчитываем.
              if (testnetAccountIdsRef.current.has(t.account_id || 'master')) return t;
              const trEx = String(t.exchange || 'bybit').toLowerCase();
              // Strictly match the trade's own exchange so open position prices/PnL never jump between Binance & Bybit
              const tk =
                trEx === 'binance' || trEx === 'bybit'
                  ? byExAndPair.get(`${trEx}:${t.pair}`)
                  : byExAndPair.get(`bybit:${t.pair}`) || byPairLatest.get(t.pair);
              if (!tk) return t;
              const liveMark = Number(tk.markPrice > 0 ? tk.markPrice : tk.price || 0);
              if (!Number.isFinite(liveMark) || liveMark <= 0 || liveMark === t.current_rate) {
                return t;
              }
              anyChanged = true;
              const gross = (t.is_short ? t.open_rate - liveMark : liveMark - t.open_rate) * t.amount;
              const fees = Number(t.fee_total || 0);
              const net = gross - fees;
              const rawStake = Number(t.stake_amount || 0);
              const notional = Number(t.amount || 0) * Number(t.open_rate || liveMark);
              const lev = Math.max(1, Number(t.leverage || 10));
              const safeStake =
                rawStake > 0 && rawStake < 1e8 && (notional <= 0 || rawStake <= notional * 1.05)
                  ? rawStake
                  : notional > 0
                  ? Number((notional / lev).toFixed(2))
                  : 1;
              const stake = Math.max(1e-8, safeStake);
              const exchangePct = (gross / stake) * 100;
              const netPct = (net / stake) * 100;
              return {
                ...t,
                stake_amount: safeStake,
                current_rate: liveMark,
                gross_profit: Number(gross.toFixed(4)),
                profit_abs: Number(gross.toFixed(4)),
                net_profit: Number(net.toFixed(4)),
                profit_pct: Number(exchangePct.toFixed(2)),
                net_profit_percent: Number(netPct.toFixed(2)),
                profit_ratio: Number((exchangePct / 100).toFixed(4)),
              };
            });
            return anyChanged ? updated : prev;
          });

          if (dynamicUpdateRef.current) {
            setDataframe((prev) => {
              if (!prev || prev.pair !== selectedPairRef.current || !prev.data.length) return prev;
              // Живые тики идут с основного рынка — в график Testnet их не подмешиваем (у Testnet свои цены)
              if (String(prev.exchange_source || '').toLowerCase().includes('testnet')) return prev;
              const dfEx = String(prev.exchange_source || '')
                .toLowerCase()
                .includes('binance')
                ? 'binance'
                : 'bybit';
              const activeTick = byExAndPair.get(`${dfEx}:${selectedPairRef.current}`);
              const tickPx = Number(activeTick?.price || activeTick?.markPrice || 0);
              if (!(tickPx > 0)) return prev;
              const nextData = prev.data.slice();
              const lastIdx = nextData.length - 1;
              const row = nextData[lastIdx];
              if (!Array.isArray(row)) return prev;
              const updatedRow = row.slice();
              const curHigh = Number(updatedRow[2] || tickPx);
              const curLow = Number(updatedRow[3] || tickPx);
              updatedRow[2] = Math.max(curHigh, tickPx);
              updatedRow[3] = Math.min(curLow, tickPx);
              updatedRow[4] = tickPx;
              nextData[lastIdx] = updatedRow;
              return { ...prev, data: nextData };
            });
          }
          return;
        }

        if (msg.type === 'candle:tick' && msg.candle) {
          if (!autoRefreshRef.current || !dynamicUpdateRef.current) return;
          const c = msg.candle;
          if (c.pair !== selectedPairRef.current || c.interval !== timeframeRef.current) return;
          setDataframe((prev) => {
            if (!prev || prev.pair !== c.pair || prev.timeframe !== c.interval || !prev.data.length) {
              return prev;
            }
            if (String(prev.exchange_source || '').toLowerCase().includes('testnet')) return prev;
            const dfEx = String(prev.exchange_source || '')
              .toLowerCase()
              .includes('binance')
              ? 'binance'
              : 'bybit';
            if (c.exchange && c.exchange !== dfEx) {
              return prev;
            }
            const nextData = prev.data.slice();
            const lastIdx = nextData.length - 1;
            const lastRow = nextData[lastIdx];
            const lastTs = Number(lastRow?.[0] || 0);
            const newRow: (number | string | null)[] = [
              c.timestamp,
              c.open,
              c.high,
              c.low,
              c.close,
              c.volume,
              lastRow?.[6] ?? null,
              lastRow?.[7] ?? null,
              lastRow?.[8] ?? null,
              lastRow?.[9] ?? null,
              lastRow?.[10] ?? null,
              lastRow?.[11] ?? null,
            ];
            if (c.timestamp === lastTs) {
              nextData[lastIdx] = newRow;
            } else if (c.timestamp > lastTs) {
              newRow[6] = null;
              newRow[7] = null;
              newRow[8] = null;
              newRow[9] = null;
              newRow[10] = null;
              newRow[11] = null;
              nextData.push(newRow);
              if (nextData.length > 1005) nextData.shift();
            } else {
              return prev;
            }
            return { ...prev, data: nextData, length: nextData.length };
          });
          return;
        }

        if (msg.type === 'trade:opened' && msg.trade) {
          const t: FreqtradeTrade = msg.trade;
          if (t.is_open) {
            setOpenTrades((prev) => {
              const exists = prev.some((x) => x.trade_id === t.trade_id);
              return exists
                ? prev.map((x) => (x.trade_id === t.trade_id ? t : x))
                : [t, ...prev];
            });
          }
          return;
        }

        if (msg.type === 'trade:updated' && msg.trade) {
          const t: FreqtradeTrade = msg.trade;
          if (
            pendingLevelMutationsRef.current === 0 &&
            Date.now() - lastLevelMutationTsRef.current >= 3000
          ) {
            setOpenTrades((prev) => {
              const exists = prev.some((x) => x.trade_id === t.trade_id);
              if (!t.is_open) return prev.filter((x) => x.trade_id !== t.trade_id);
              return exists
                ? prev.map((x) => (x.trade_id === t.trade_id ? t : x))
                : [t, ...prev];
            });
          }
          return;
        }

        if (msg.type === 'trade:closed' && msg.trade) {
          const t: FreqtradeTrade = msg.trade;
          setOpenTrades((prev) => prev.filter((x) => x.trade_id !== t.trade_id));
          setClosedTrades((prev) => {
            const exists = prev.some((x) => x.trade_id === t.trade_id);
            return exists
              ? prev.map((x) => (x.trade_id === t.trade_id ? t : x))
              : [t, ...prev];
          });
          const coin = String(t.pair || '').split('/')[0];
          const net = Number(t.net_profit ?? t.profit_abs ?? 0);
          const sign = net >= 0 ? '+' : '';
          setStatusNotification(`${coin}: Close (${sign}${net.toFixed(2)}$) ➔ Закрытые`);
        }
      };

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (wsRef.current === ws) wsRef.current = null;
        setWsLiveConnected(false);
        if (!disposed) {
          reconnectTimer = setTimeout(connectLiveWs, backoffMs);
          backoffMs = Math.min(5000, Math.round(backoffMs * 1.6));
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect cleanly
      };
    };

    connectLiveWs();

    return () => {
      disposed = true;
      setWsLiveConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [authState.loading, authState.require_login, authState.authenticated]);

  // Notify live WS hub immediately when selected pair/timeframe or auth scope changes
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(
          JSON.stringify({
            op: 'subscribe',
            pair: selectedPair,
            timeframe,
            token: authToken,
            client: authState.client_code || '',
          })
        );
      } catch {
        // ignore
      }
    }
  }, [selectedPair, timeframe, authToken, authState.client_code]);

  // Initial state hydration + gentle 30s backup poll (WS /ws/live pushes real-time updates)
  useEffect(() => {
    if (authState.loading || (authState.require_login && !authState.authenticated)) return;
    fetchBotState();
    fetchAccounts();
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      fetchPairBotLevelsRef.current();
      if (!wsLiveConnectedRef.current) {
        fetchBotState();
        fetchCandlesRef.current();
        fetchAccounts();
      } else {
        fetchBotState();
        fetchAccounts();
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [authState.loading, authState.require_login, authState.authenticated, autoRefresh, fetchBotState, fetchAccounts]);

  useEffect(() => {
    if (authState.loading || (authState.require_login && !authState.authenticated)) return;
    fetchCandles(selectedPair, timeframe, strategy);
    setBotLevels([]);
    fetchPairBotLevels(selectedPair, timeframe);
    fetchPairDrawings(selectedPair);
    // Таймфрейм графика — только для просмотра. Раньше здесь же менялся рабочий таймфрейм бота
    // (PATCH /api/v1/config): просмотр минутного графика переводил анализ бота на минутные свечи.
  }, [authState.loading, authState.require_login, authState.authenticated, selectedPair, timeframe, strategy, fetchCandles, fetchPairBotLevels, fetchPairDrawings]);

  const parsedCandles = useMemo(
    () => parseDataframeToCandles(dataframe),
    [dataframe]
  );

  const availablePairs = useMemo(
    () =>
      whitelist?.whitelist || [
        'ETH/USDT:USDT',
        'DOT/USDT:USDT',
        'AVAX/USDT:USDT',
        'LINK/USDT:USDT',
        'XRP/USDT:USDT',
        'BTC/USDT:USDT',
        'SOL/USDT:USDT',
        'DOGE/USDT:USDT',
        'ADA/USDT:USDT',
      ],
    [whitelist]
  );

  const handleBotCommand = async (endpoint: 'start' | 'stop' | 'stopbuy' | 'reload_config') => {
    const res = await fetch(`/api/v1/${endpoint}`, {
      method: 'POST',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (!res.ok) {
      try {
        const errData = await res.json();
        if (errData?.error) {
          setStatusNotification(`⚠️ ${errData.error}`);
        }
      } catch {
        // ignore parse error
      }
    } else if (endpoint === 'stopbuy') {
      try {
        const data = await res.json();
        setStatusNotification(
          data.pause_new_entries
            ? '⏸️ Остановлено открытие новых сделок (бот продолжает вести и закрывать в плюс текущие позиции)'
            : '▶️ Открытие новых сделок возобновлено'
        );
      } catch {
        // ignore
      }
    }
    await fetchBotState();
    if (endpoint === 'reload_config') {
      await fetchCandles();
    }
  };

  const handleTogglePauseNewEntries = async () => {
    const nextPause = !botConfig?.pause_new_entries;
    const res = await fetch('/api/v1/bot/pause_entries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ pause_new_entries: nextPause }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      setStatusNotification(
        data.pause_new_entries
          ? '⏸️ Новые сделки отключены владельцем: бот продолжает вести и закрывать в плюс текущие сделки'
          : '▶️ Открытие новых сделок включено владельцем'
      );
    }
    await fetchBotState();
  };

  const handleForceExit = async (tradeId: number | 'all') => {
    const res = await fetch('/api/v1/forceexit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ tradeid: tradeId }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setRightPanelTab('closed');
      if (data.trade) {
        const sign = data.trade.profit_abs >= 0 ? '+' : '';
        setStatusNotification(
          `${data.trade.pair.split('/')[0]}: Close (${sign}${data.trade.profit_abs}$) ➔ Закрытые`
        );
      } else {
        setStatusNotification(data.result || 'All profitable trades ➔ Закрытые');
      }
    } else if (data.error) {
      setStatusNotification(`🛡️ ${data.error}`);
    }
    await fetchBotState();
  };

  const handleAverageTrade = async (tradeId: number) => {
    const res = await fetch('/api/v1/dca', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ tradeid: tradeId }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.trade) {
        setSelectedPair(data.trade.pair);
        setRightPanelTab('averaged');
        setStatusNotification(
          `${data.trade.pair.split('/')[0]}: DCA ×${data.trade.dca_count} (${data.previous_open_rate}$ ➔ ${data.new_open_rate}$) ➔ Усреднённые`
        );
      }
    }
    await fetchBotState();
    await fetchCandles();
  };

  const handleUpdateTradeLevel = useCallback(async (payload: TradeLevelUpdatePayload) => {
    const prevTradeSnapshot = openTradesRef.current.find((t) => t.trade_id === payload.tradeId);
    lastLevelMutationTsRef.current = Date.now();
    pendingLevelMutationsRef.current += 1;
    // Optimistic update so the dragged level stays at the exact dropped price without snapping back
    setOpenTrades((prev) =>
      prev.map((t) => {
        if (t.trade_id !== payload.tradeId) return t;
        if (payload.levelType === 'tp') {
          return { ...t, take_profit_abs: payload.price, tp_manual_override: true };
        }
        if (payload.levelType === 'sl') {
          return { ...t, stop_loss_abs: payload.price, sl_manual_override: true };
        }
        if (payload.levelType === 'dca') {
          const targetStep = Number(payload.step) || (t.dca_count || 0) + 1;
          const nextPlanned = (t.planned_dca_levels || []).map((lvl) =>
            lvl.step === targetStep
              ? { ...lvl, price: payload.price, manual_override: true }
              : lvl
          );
          return {
            ...t,
            dca_manual_override: true,
            next_dca_price: targetStep === (t.dca_count || 0) + 1 ? payload.price : t.next_dca_price,
            planned_dca_levels: nextPlanned,
          };
        }
        return t;
      })
    );

    try {
      const res = await fetch('/api/v1/trade_levels', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          tradeid: payload.tradeId,
          level_type: payload.levelType,
          step: payload.step,
          price: payload.price,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const updatedTrade: FreqtradeTrade | undefined = data.trade;
        if (updatedTrade) {
          lastLevelMutationTsRef.current = Date.now();
          if (pendingLevelMutationsRef.current <= 1) {
            setOpenTrades((prev) =>
              prev.map((t) => (t.trade_id === updatedTrade.trade_id ? updatedTrade : t))
            );
          }
          const lvlName =
            payload.levelType === 'tp'
              ? 'TP'
              : payload.levelType === 'sl'
              ? 'SL'
              : `DCA ${payload.step || 1}`;
          if (data.warning) {
            setStatusNotification(`⚠️ ${data.warning}`);
          } else {
            setStatusNotification(
              `Бот обновил ${lvlName} по ${updatedTrade.pair.split('/')[0]}: ${data.previous_price}$ ➔ ${data.new_price}$ (бот отталкивается от вашего уровня)`
            );
          }
        }
      } else {
        if (prevTradeSnapshot) {
          setOpenTrades((prev) =>
            prev.map((t) => (t.trade_id === prevTradeSnapshot.trade_id ? prevTradeSnapshot : t))
          );
        }
        const errData = await res.json().catch(() => ({}));
        setStatusNotification(
          `Ошибка сохранения уровня: ${errData?.error || `HTTP ${res.status}`}`
        );
      }
    } catch {
      if (prevTradeSnapshot) {
        setOpenTrades((prev) =>
          prev.map((t) => (t.trade_id === prevTradeSnapshot.trade_id ? prevTradeSnapshot : t))
        );
      }
      setStatusNotification('Ошибка сети при сохранении уровня сделки');
    } finally {
      pendingLevelMutationsRef.current = Math.max(0, pendingLevelMutationsRef.current - 1);
      lastLevelMutationTsRef.current = Date.now();
    }
  }, [authToken]);

  const handleUpdateBotLevel = useCallback(async (id: string, price: number) => {
    const prevLevelSnapshot = botLevelsRef.current.find((lvl) => lvl.id === id);
    lastLevelMutationTsRef.current = Date.now();
    pendingLevelMutationsRef.current += 1;
    // Optimistic update so the dragged SUP/RES level stays immediately at the dropped price
    setBotLevels((prev) =>
      prev.map((lvl) => (lvl.id === id ? { ...lvl, price, manual_override: true } : lvl))
    );

    try {
      const res = await fetch('/api/v1/pair_levels', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ pair: selectedPair, timeframe, id, price }),
      });
      if (res.ok) {
        const data = await res.json();
        lastLevelMutationTsRef.current = Date.now();
        if (pendingLevelMutationsRef.current <= 1) {
          if (data.levels) setBotLevels(data.levels);
          if (Array.isArray(data.updated_trades) && data.updated_trades.length > 0) {
            const updatedMap = new Map<number, FreqtradeTrade>(
              data.updated_trades.map((ut: FreqtradeTrade) => [ut.trade_id, ut])
            );
            setOpenTrades((prev) =>
              prev.map((t) => updatedMap.get(t.trade_id) || t)
            );
          }
        }
        if (data.level) {
          setStatusNotification(
            `Бот обновил уровень ${data.level.label} (${selectedPair.split('/')[0]}): ${data.previous_price}$ ➔ ${data.level.price}$`
          );
        }
      } else {
        if (prevLevelSnapshot) {
          setBotLevels((prev) =>
            prev.map((lvl) => (lvl.id === prevLevelSnapshot.id ? prevLevelSnapshot : lvl))
          );
        }
        const errData = await res.json().catch(() => ({}));
        setStatusNotification(
          `Ошибка сохранения уровня: ${errData?.error || `HTTP ${res.status}`}`
        );
      }
    } catch {
      if (prevLevelSnapshot) {
        setBotLevels((prev) =>
          prev.map((lvl) => (lvl.id === prevLevelSnapshot.id ? prevLevelSnapshot : lvl))
        );
      }
      setStatusNotification('Ошибка сети при сохранении уровня на графике');
    } finally {
      pendingLevelMutationsRef.current = Math.max(0, pendingLevelMutationsRef.current - 1);
      lastLevelMutationTsRef.current = Date.now();
    }
  }, [authToken, selectedPair, timeframe]);

  const handleAddBotLevel = useCallback(async (price: number) => {
    lastLevelMutationTsRef.current = Date.now();
    pendingLevelMutationsRef.current += 1;
    try {
      const res = await fetch('/api/v1/pair_levels', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ pair: selectedPair, timeframe, price }),
      });
      if (res.ok) {
        const data = await res.json();
        lastLevelMutationTsRef.current = Date.now();
        if (data.levels) setBotLevels(data.levels);
        if (data.level) {
          setStatusNotification(
            `Добавлен уровень бота ${data.level.label} @ ${data.level.price}$ (${selectedPair.split('/')[0]})`
          );
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        setStatusNotification(
          `Ошибка добавления уровня: ${errData?.error || `HTTP ${res.status}`}`
        );
      }
    } catch {
      setStatusNotification('Ошибка сети при добавлении уровня');
    } finally {
      pendingLevelMutationsRef.current = Math.max(0, pendingLevelMutationsRef.current - 1);
      lastLevelMutationTsRef.current = Date.now();
    }
  }, [authToken, selectedPair, timeframe]);

  const handleDeleteBotLevel = useCallback(async (id: string) => {
    lastLevelMutationTsRef.current = Date.now();
    pendingLevelMutationsRef.current += 1;
    try {
      const res = await fetch(
        `/api/v1/pair_levels/${encodeURIComponent(id)}?pair=${encodeURIComponent(selectedPair)}&timeframe=${encodeURIComponent(timeframe)}`,
        {
          method: 'DELETE',
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        }
      );
      if (res.ok) {
        const data = await res.json();
        lastLevelMutationTsRef.current = Date.now();
        setBotLevels(data.levels || []);
        setStatusNotification(
          `Удалён уровень бота (${selectedPair.split('/')[0]}) — бот больше не использует его`
        );
      }
    } finally {
      pendingLevelMutationsRef.current = Math.max(0, pendingLevelMutationsRef.current - 1);
      lastLevelMutationTsRef.current = Date.now();
    }
  }, [authToken, selectedPair, timeframe]);

  const handleClearAllBotLevels = useCallback(async () => {
    lastLevelMutationTsRef.current = Date.now();
    pendingLevelMutationsRef.current += 1;
    try {
      const res = await fetch(`/api/v1/pair_levels?pair=${encodeURIComponent(selectedPair)}`, {
        method: 'DELETE',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      if (res.ok) {
        lastLevelMutationTsRef.current = Date.now();
        setBotLevels([]);
        setStatusNotification(`Все уровни бота (LVL) по ${selectedPair.split('/')[0]} удалены`);
      }
    } finally {
      pendingLevelMutationsRef.current = Math.max(0, pendingLevelMutationsRef.current - 1);
      lastLevelMutationTsRef.current = Date.now();
    }
  }, [authToken, selectedPair]);

  const handleAddDrawing = useCallback(async (drawing: Omit<ChartDrawingObject, 'id' | 'created_at'>) => {
    const res = await fetch('/api/v1/chart_drawings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify(drawing),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.drawings) setDrawings(data.drawings);
      if (drawing.tool === 'ruler') {
        setStatusNotification('Линейка зафиксирована на графике (удаление по кнопке × на замере)');
      }
    }
  }, [authToken]);

  const handleUpdateDrawing = useCallback(async (id: string, patch: Partial<ChartDrawingObject>) => {
    setDrawings((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
    const res = await fetch(`/api/v1/chart_drawings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ ...patch, pair: selectedPair }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.drawings) setDrawings(data.drawings);
    }
  }, [authToken, selectedPair]);

  const handleDeleteDrawing = async (id: string) => {
    const res = await fetch(
      `/api/v1/chart_drawings/${encodeURIComponent(id)}?pair=${encodeURIComponent(selectedPair)}`,
      {
        method: 'DELETE',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      }
    );
    if (res.ok) {
      const data = await res.json();
      setDrawings(data.drawings || []);
    }
  };

  const handleClearAllDrawings = async () => {
    const res = await fetch(`/api/v1/chart_drawings?pair=${encodeURIComponent(selectedPair)}`, {
      method: 'DELETE',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (res.ok) {
      setDrawings([]);
      setStatusNotification(`Все рисунки и линейки по ${selectedPair.split('/')[0]} очищены`);
    }
  };

  const handleQuickOrderFromChart = async (payload: QuickOrderFromChartPayload) => {
    const res = await fetch('/api/v1/forceenter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({
        pair: payload.pair,
        side: payload.side,
        price: payload.price,
        stakeamount: forceStake,
        leverage: forceLeverage,
        take_profit_abs: payload.take_profit_abs,
        stop_loss_abs: payload.stop_loss_abs,
      }),
    });
    if (res.ok) {
      const trade = await res.json();
      setSelectedPair(trade.pair);
      setRightPanelTab('open');
      setStatusNotification(
        `${trade.pair.split('/')[0]}: ${trade.is_short ? 'SHORT' : 'LONG'} ${
          trade.leverage
        }x открыт с графика (TP ${trade.take_profit_abs}$ · без SL, 2 стороны + DCA)`
      );
      await fetchBotState();
      await fetchCandles(trade.pair, timeframe, strategy);
    } else {
      try {
        const errData = await res.json();
        if (errData?.error) {
          setStatusNotification(`⚠️ ${errData.error}`);
        }
      } catch {
        // ignore
      }
    }
  };

  // Обработчики раздела API-ключей (изолированы по user_id)
  const handleAddAccount = async (
    payload: Partial<ExchangeAccount> & { api_key?: string; api_secret?: string; passphrase?: string }
  ) => {
    const res = await fetch('/api/v1/accounts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.accounts) setAccounts(data.accounts);
      await fetchBotState();
      return data;
    }
    try {
      const errData = await res.json();
      return { error: errData?.error || errData?.message || 'Ошибка подключения API-ключа', connection_check: errData?.connection_check };
    } catch {
      return { error: 'Ошибка подключения API-ключа' };
    }
  };

  const handleToggleAccount = async (id: string, enabled: boolean) => {
    const res = await fetch(`/api/v1/accounts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ enabled }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.accounts) setAccounts(data.accounts);
      await fetchBotState();
    }
  };

  const handleDeleteAccount = async (id: string) => {
    const res = await fetch(`/api/v1/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (res.ok) {
      const data = await res.json();
      if (data.accounts) setAccounts(data.accounts);
      await fetchBotState();
    }
  };

  const handleClearAllAccounts = async () => {
    const res = await fetch('/api/v1/accounts?confirm=true', {
      method: 'DELETE',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (res.ok) {
      setAccounts([]);
      await fetchBotState();
    }
  };

  const handleDeleteTrade = async (tradeId: number) => {
    setOpenTrades((prev) => prev.filter((t) => t.trade_id !== tradeId));
    setClosedTrades((prev) => prev.filter((t) => t.trade_id !== tradeId));
    await fetch(`/api/v1/trades/${tradeId}`, {
      method: 'DELETE',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    setStatusNotification(`🗑️ Сделка #${tradeId} удалена из базы`);
    await fetchBotState();
  };

  const handleOpenForceEnterModal = (defaultPair?: string) => {
    setForcePair(defaultPair || selectedPair);
    setShowForceEnterModal(true);
  };

  const handleForceEnterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingForce(true);
    try {
      const res = await fetch('/api/v1/forceenter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          pair: forcePair,
          side: forceSide,
          stakeamount: Number(forceStake),
          leverage: Number(forceLeverage),
        }),
      });
      if (res.ok) {
        const trade = await res.json();
        setShowForceEnterModal(false);
        setSelectedPair(trade.pair);
        setRightPanelTab('open');
        setStatusNotification(
          trade.hedge_campaign
            ? `⚖️ ${trade.pair.split('/')[0]}: 2-сторонний Хедж (LONG + SHORT ${trade.leverage}x) открыт параллельно ➔ Открытые`
            : `${trade.pair.split('/')[0]}: ${trade.is_short ? 'SHORT' : 'LONG'} ${trade.leverage}x ➔ Открытые`
        );
        await fetchBotState();
        await fetchCandles(trade.pair, timeframe, strategy);
      } else {
        try {
          const errData = await res.json();
          if (errData?.error) {
            setStatusNotification(`⚠️ ${errData.error}`);
            setShowForceEnterModal(false);
          }
        } catch {
          // ignore
        }
      }
    } finally {
      setSubmittingForce(false);
    }
  };

  if (authState.loading) {
    return <div className="min-h-screen w-full bg-[#0b0d10]" />;
  }

  if (authState.require_login && !authState.authenticated) {
    return (
      <>
        <SiteLoginScreen
          authState={authState}
          onLoginSuccess={(token, nextState) => {
            try {
              localStorage.setItem('scalpbot_auth_token', token);
            } catch {
              // ignore storage error
            }
            setAuthToken(token);
            setAuthState((prev) => ({
              ...prev,
              ...nextState,
              authenticated: true,
            }));
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="h-screen max-h-screen overflow-hidden flex flex-col bg-[#141619] text-[#e2e8f0] font-sans">
      <OfflineIndicator />
      {/* =====================================================================
          ШАПКА FREQTRADEUI НА РУССКОМ ЯЗЫКЕ
      ===================================================================== */}
      <header className="h-[44px] px-3 bg-[#1c1f24] border-b border-[#0d99a6] flex items-center justify-between select-none shrink-0">
        {/* Слева: Логотип + FreqtradeUI + Навигация */}
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setActiveRoute('trade')}
            className="flex items-center gap-2 focus:outline-none"
          >
            <FreqtradeLogoSVG />
            <span className="text-[16px] font-bold tracking-tight text-white">
              Freqtrade<span className="text-[#00a8b5]">UI</span>
            </span>
          </button>

          <nav className="flex items-center gap-5 text-[13px]">
            <button
              type="button"
              onClick={() => setActiveRoute('trade')}
              className={`inline-flex items-center gap-1.5 transition-colors ${
                activeRoute === 'trade'
                  ? 'text-[#00b4d8] font-medium'
                  : 'text-[#9ca3af] hover:text-[#e2e8f0]'
              }`}
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>Торговля</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveRoute('dashboard')}
              className={`inline-flex items-center gap-1.5 transition-colors ${
                activeRoute === 'dashboard'
                  ? 'text-[#00b4d8] font-medium'
                  : 'text-[#9ca3af] hover:text-[#e2e8f0]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Дашборд</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveRoute('chart')}
              className={`inline-flex items-center gap-1.5 transition-colors ${
                activeRoute === 'chart'
                  ? 'text-[#00b4d8] font-medium'
                  : 'text-[#9ca3af] hover:text-[#e2e8f0]'
              }`}
            >
              <LineChart className="w-3.5 h-3.5" />
              <span>График</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveRoute('accounts')}
              className={`inline-flex items-center gap-1.5 transition-colors ${
                activeRoute === 'accounts'
                  ? 'text-[#00b4d8] font-medium'
                  : 'text-[#9ca3af] hover:text-[#e2e8f0]'
              }`}
            >
              <Key className="w-3.5 h-3.5" />
              <span>{authState.role === 'owner' ? 'API / Аккаунты' : 'Мои API'}</span>
              {accounts.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#00b4d8]/20 border border-[#00b4d8]/50 text-[#38bdf8] text-[10px] font-mono">
                  {accounts.filter((a) => a.enabled).length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveRoute('logs')}
              className={`inline-flex items-center gap-1.5 transition-colors ${
                activeRoute === 'logs'
                  ? 'text-[#00b4d8] font-medium'
                  : 'text-[#9ca3af] hover:text-[#e2e8f0]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Журнал</span>
            </button>

            {showAccountSwitcher && (
              <select
                value={viewAccount ? viewAccount.id : 'all'}
                onChange={(e) => setViewAccountId(e.target.value)}
                title="Чьи сделки, график и баланс показывать"
                className="ml-1 max-w-[220px] px-2 py-0.5 rounded bg-[#252a32] hover:bg-[#2f3640] border border-[#343a44] text-[11px] text-[#e2e8f0] outline-none cursor-pointer"
              >
                {viewableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.exchange === 'binance' ? 'Binance' : a.exchange === 'bybit' ? 'Bybit' : a.exchange}
                    {a.network_label && /test|demo/i.test(a.network_label) ? (/demo/i.test(a.network_label) ? ' Demo' : ' Testnet') : ''}
                  </option>
                ))}
                <option value="all">Все аккаунты</option>
              </select>
            )}

            {authState.role === 'owner' && (
              <button
                type="button"
                onClick={() => setShowSiteSettingsModal(true)}
                title="Управление ссылками доступа и секретами владельца"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#252a32] hover:bg-[#2f3640] border border-[#343a44] text-[11px] text-[#38bdf8] ml-1"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Доступ / Ссылки</span>
              </button>
            )}
          </nav>
        </div>

        {/* Справа: Тумблер владельца «Стоп новые сделки», статус бота и профиль */}
        <div className="flex items-center gap-2.5">
          {authState.authenticated && (
            <button
              type="button"
              onClick={handleTogglePauseNewEntries}
              title={
                botConfig?.pause_new_entries
                  ? 'Новые сделки остановлены (бот продолжает вести и закрывать в плюс открытые сделки). Нажмите, чтобы снова разрешить открытие новых сделок.'
                  : 'Нажмите, чтобы бот прекратил открывать новые сделки (текущие сделки продолжат закрываться в плюс по TP).'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] border text-[11px] font-semibold transition-colors ${
                botConfig?.pause_new_entries
                  ? 'bg-amber-500/20 border-amber-500/70 text-amber-300 hover:bg-amber-500/30'
                  : 'bg-[#123524] border-[#10b981]/50 text-[#4ade80] hover:bg-[#16422d]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  botConfig?.pause_new_entries ? 'bg-amber-400 animate-pulse' : 'bg-[#10b981]'
                }`}
              />
              <span>
                {botConfig?.pause_new_entries
                  ? 'Новые сделки: СТОП (Только TP)'
                  : 'Новые сделки: ВКЛ'}
              </span>
            </button>
          )}

          <div className="text-[11px] leading-[1.15] text-right text-[#cfd6df] hidden sm:block">
            <div>scalp-</div>
            <div>bot</div>
          </div>

          {/* Переключатель автообновления */}
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
              autoRefresh ? 'bg-[#00b4d8] justify-end' : 'bg-[#374151] justify-start'
            }`}
            title="Автоматическое обновление данных"
          >
            <span className="w-4 h-4 rounded-full bg-[#1e293b] block" />
          </button>

          {/* Зелёный индикатор онлайна */}
          <span
            className={`w-3 h-3 rounded-full inline-block ${
              wsLiveConnected ? 'bg-[#10b981]' : 'bg-[#0ea5e9]'
            }`}
            title={wsLiveConnected ? 'Бот в сети · Live WebSocket' : 'Бот в сети · Резервный опрос'}
          />

          {/* Чекбокс динамического обновления */}
          <button
            type="button"
            onClick={() => setDynamicUpdate((v) => !v)}
            className={`w-4 h-4 rounded-[3px] flex items-center justify-center ml-1 ${
              dynamicUpdate ? 'bg-[#0ea5e9] text-[#090d11]' : 'border border-[#4b5563]'
            }`}
            title="Динамическое обновление свечей"
          >
            {dynamicUpdate && <Check className="w-3 h-3 stroke-[3]" />}
          </button>

          {/* Кнопка обновления всех данных */}
          <button
            type="button"
            onClick={() => {
              fetchBotState();
              fetchCandles();
            }}
            className="w-7 h-7 rounded-[4px] bg-[#21252b] hover:bg-[#2c313a] border border-[#383e48] flex items-center justify-center text-[#cfd6df]"
            title="Обновить все данные"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loadingChart ? 'animate-spin' : ''}`} />
          </button>

          {/* Профиль владельца / клиента */}
          {authState.role === 'owner' ? (
            <button
              type="button"
              onClick={() => setShowSiteSettingsModal(true)}
              className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-1 rounded-full bg-[#252a32] hover:bg-[#2f3640] border border-[#343a44] text-[11px] text-[#e2e8f0]"
              title="Настройки доступа, пароль владельца и ссылка на сайт"
            >
              <span className="w-5 h-5 rounded-full bg-[#00a8b5] text-[#090d11] flex items-center justify-center font-bold text-[10px]">
                OWN
              </span>
              <ChevronDown className="w-3 h-3 text-[#9ca3af]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('scalpbot_auth_token');
                } catch {
                  // ignore storage error
                }
                setAuthToken('');
                setAuthState({
                  loading: false,
                  require_login: true,
                  password_changed: false,
                  owner_login: 'admin',
                  authenticated: false,
                  role: 'owner',
                  login: 'admin',
                });
                if (window.history?.replaceState) {
                  window.history.replaceState({}, '', window.location.pathname);
                }
              }}
              className="inline-flex items-center gap-1.5 pl-2 pr-2.5 py-1 rounded-full bg-[#252a32] hover:bg-[#2f3640] border border-[#343a44] text-[11px] text-[#e2e8f0]"
              title={`Аккаунт клиента: ${authState.login} — нажмите для выхода`}
            >
              <span className="w-5 h-5 rounded-full bg-[#0ea5e9] text-[#090d11] flex items-center justify-center font-bold text-[10px]">
                CLI
              </span>
              <span className="hidden md:inline max-w-[110px] truncate">{authState.login}</span>
              <span className="text-[#9ca3af] text-[10px]">Выход</span>
            </button>
          )}
        </div>
      </header>

      {/* =====================================================================
          ОСНОВНОЙ РОУТЕР ВКЛАДОК
      ===================================================================== */}
      <main
        className={`flex-1 min-h-0 flex flex-col ${
          activeRoute === 'trade' || activeRoute === 'chart'
            ? 'overflow-hidden'
            : 'overflow-y-auto'
        }`}
      >
        {/* ВКЛАДКА 1: Торговля */}
        {activeRoute === 'trade' && (
          <TradeView
            selectedPair={selectedPair}
            paperAccountId={viewAccount?.id}
            authToken={authToken}
            onSelectPair={setSelectedPair}
            timeframe={timeframe}
            onSelectTimeframe={setTimeframe}
            strategy={strategy}
            exchangeSource={dataframe?.exchange_source}
            candles={parsedCandles}
            openTrades={viewOpenTrades}
            closedTrades={viewClosedTrades}
            botLevels={botLevels}
            drawings={drawings}
            balance={viewBalance}
            whitelist={whitelist}
            blacklist={blacklist}
            performance={performance}
            daily={daily}
            locks={locks}
            botConfig={botConfig}
            plotConfig={plotConfig}
            onChangePlotConfig={setPlotConfig}
            onBotCommand={handleBotCommand}
            onForceExit={handleForceExit}
            onAverageTrade={handleAverageTrade}
            onUpdateTradeLevel={handleUpdateTradeLevel}
            onUpdateBotLevel={handleUpdateBotLevel}
            onAddBotLevel={handleAddBotLevel}
            onDeleteBotLevel={handleDeleteBotLevel}
            onClearAllBotLevels={handleClearAllBotLevels}
            onAddDrawing={handleAddDrawing}
            onUpdateDrawing={handleUpdateDrawing}
            onDeleteDrawing={handleDeleteDrawing}
            onClearAllDrawings={handleClearAllDrawings}
            onQuickOrderFromChart={handleQuickOrderFromChart}
            onDeleteTrade={handleDeleteTrade}
            onOpenForceEnterModal={handleOpenForceEnterModal}
            onRefresh={() => {
              fetchCandles();
              fetchBotState();
              fetchPairBotLevels();
              fetchPairDrawings();
            }}
            loadingChart={loadingChart}
            rightPanelTab={rightPanelTab}
            onChangeRightPanelTab={setRightPanelTab}
            statusNotification={statusNotification}
            isOwner={authState.role === 'owner'}
          />
        )}

        {/* ВКЛАДКА 2: Дашборд */}
        {activeRoute === 'dashboard' && (
          <DashboardView
            openTrades={viewOpenTrades}
            closedTrades={viewClosedTrades}
            accounts={viewAccount ? [viewAccount] : accounts}
            balance={viewBalance}
            botConfig={botConfig}
            daily={daily}
            isOwner={authState.role === 'owner'}
            onTogglePauseNewEntries={handleTogglePauseNewEntries}
            onJumpToPair={(pair) => {
              setSelectedPair(pair);
              setActiveRoute('trade');
            }}
            onForceExit={(id) => handleForceExit(id)}
          />
        )}

        {/* ВКЛАДКА 3: Полноэкранный График */}
        {activeRoute === 'chart' && (
          <div className="flex-1 min-h-0 h-full max-h-full overflow-hidden bg-[#131722] flex flex-col">
            <CandleChart
              pair={selectedPair}
              availablePairs={availablePairs}
              pairMetrics={whitelist?.pair_metrics}
              onSelectPair={setSelectedPair}
              timeframe={timeframe}
              onSelectTimeframe={setTimeframe}
              strategy={strategy}
              exchangeSource={dataframe?.exchange_source}
              candles={parsedCandles}
              trades={[...viewOpenTrades, ...viewClosedTrades]}
              botLevels={botLevels}
              drawings={drawings}
              plotConfig={plotConfig}
              onChangePlotConfig={setPlotConfig}
              onRefresh={() => {
                fetchCandles();
                fetchPairBotLevels();
                fetchPairDrawings();
              }}
              onUpdateTradeLevel={handleUpdateTradeLevel}
              onUpdateBotLevel={handleUpdateBotLevel}
              onAddBotLevel={handleAddBotLevel}
              onDeleteBotLevel={handleDeleteBotLevel}
              onClearAllBotLevels={handleClearAllBotLevels}
              onAddDrawing={handleAddDrawing}
              onUpdateDrawing={handleUpdateDrawing}
              onDeleteDrawing={handleDeleteDrawing}
              onClearAllDrawings={handleClearAllDrawings}
              onQuickOrderFromChart={handleQuickOrderFromChart}
              loading={loadingChart}
            />
          </div>
        )}

        {/* ВКЛАДКА 4: API-ключи (изолированы по каждому пользователю) */}
        {activeRoute === 'accounts' && (
          <ExchangeAccountsView
            accounts={accounts}
            authToken={authToken}
            onAddAccount={handleAddAccount}
            onToggleAccount={handleToggleAccount}
            onDeleteAccount={handleDeleteAccount}
            onClearAllAccounts={handleClearAllAccounts}
            onRefreshAccounts={async () => {
              await fetchAccounts();
              await fetchBotState();
            }}
          />
        )}

        {/* ВКЛАДКА 5: Журнал работы бота и подключений к биржам */}
        {activeRoute === 'logs' && (
          <div className="p-4 space-y-4 bg-[#141619]">
            <PairlistLogsView
              logs={logs}
              accounts={accounts}
              botConfig={botConfig}
              openTradesCount={openTrades.length}
              onRefreshLogs={() => {
                fetchBotState();
                fetchAccounts();
              }}
            />
          </div>
        )}
      </main>

      {/* Модальное окно ручного открытия сделки */}
      {showForceEnterModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#1c2026] border border-[#323842] rounded-[4px] max-w-md w-full p-4 shadow-xl text-xs">
            <div className="flex items-center justify-between pb-2.5 border-b border-[#2e343c]">
              <h3 className="text-sm font-semibold text-white">
                Открыть новую сделку (добавится в «Открытые сделки» и на график)
              </h3>
              <button
                type="button"
                onClick={() => setShowForceEnterModal(false)}
                className="text-[#9ca3af] hover:text-white"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleForceEnterSubmit} className="mt-3 space-y-3">
              <div>
                <label className="block text-[#9ca3af] mb-1">Торговая пара</label>
                <select
                  value={forcePair}
                  onChange={(e) => setForcePair(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-[#141619] border border-[#323842] rounded text-white"
                >
                  {availablePairs.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-[#9ca3af] mb-1">Режим / Сторона сделки</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setForceSide('long')}
                      className={`py-1.5 rounded font-medium ${
                        forceSide === 'long'
                          ? 'bg-[#1fa866] text-white'
                          : 'bg-[#141619] border border-[#323842] text-[#9ca3af]'
                      }`}
                    >
                      Лонг (1H)
                    </button>
                    <button
                      type="button"
                      onClick={() => setForceSide('short')}
                      className={`py-1.5 rounded font-medium ${
                        forceSide === 'short'
                          ? 'bg-[#dc3545] text-white'
                          : 'bg-[#141619] border border-[#323842] text-[#9ca3af]'
                      }`}
                    >
                      Шорт (1H)
                    </button>
                    <button
                      type="button"
                      onClick={() => setForceSide('hedge')}
                      className={`py-1.5 rounded font-medium ${
                        forceSide === 'hedge'
                          ? 'bg-[#2962ff] text-white'
                          : 'bg-[#141619] border border-[#323842] text-[#9ca3af]'
                      }`}
                    >
                      2 стороны (Хедж)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#9ca3af] mb-1">Сумма ($ USDT)</label>
                  <input
                    type="number"
                    value={forceStake}
                    onChange={(e) => setForceStake(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-[#141619] border border-[#323842] rounded text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#9ca3af] mb-1">Плечо</label>
                  <select
                    value={forceLeverage}
                    onChange={(e) => setForceLeverage(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 bg-[#141619] border border-[#323842] rounded text-white font-mono"
                  >
                    {[1, 2, 3, 5, 10, 20, 25].map((lev) => (
                      <option key={lev} value={lev}>
                        {lev}x
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForceEnterModal(false)}
                  className="px-3 py-1.5 rounded bg-[#2a2f37] text-[#cfd6df]"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={submittingForce}
                  className="px-3 py-1.5 rounded bg-[#00a8b5] text-[#090d11] font-semibold"
                >
                  {submittingForce ? 'Открытие...' : 'Открыть сделку'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Модальное окно настроек сайта, пароля владельца и деплоя 24/7 */}
      <SiteSettingsModal
        isOpen={showSiteSettingsModal}
        onClose={() => setShowSiteSettingsModal(false)}
        authState={authState}
        token={authToken}
        onUpdated={(next, nextToken) => {
          setAuthState((prev) => ({ ...prev, ...next }));
          if (nextToken) {
            try {
              localStorage.setItem('scalpbot_auth_token', nextToken);
            } catch {
              // ignore
            }
            setAuthToken(nextToken);
          }
        }}
        onLogout={() => {
          try {
            localStorage.removeItem('scalpbot_auth_token');
          } catch {
            // ignore
          }
          setAuthToken('');
          setShowSiteSettingsModal(false);
          setAuthState((prev) => ({
            ...prev,
            authenticated: false,
            require_login: true,
          }));
        }}
      />
    </div>
  );
}

