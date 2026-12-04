import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bookmark,
  BrainCircuit,
  CandlestickChart,
  Compass,
  Eye,
  History,
  LayoutDashboard,
  Menu,
  Radar,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  TrendingUp,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { useLens } from '../context/LensContext.tsx';
import {
  NAV_PAGES,
  NavPageId,
  formatPrice,
  formatTimeShort,
  getProviderLabel,
  getStatusColorClass,
} from '../utils/format.ts';

const LOGO_SRC =
  '/assets/aistudio/file_000000005f648211950f8ba992aaa1ec_0a1a5f1e.png';

const PAGE_ICONS: Record<NavPageId, React.ReactNode> = {
  dashboard: <LayoutDashboard className="w-[18px] h-[18px] shrink-0" />,
  'live-markets': <CandlestickChart className="w-[18px] h-[18px] shrink-0" />,
  'ai-analyzer': <BrainCircuit className="w-[18px] h-[18px] shrink-0" />,
  'ai-scanner': <Radar className="w-[18px] h-[18px] shrink-0" />,
  'ai-signals': <Activity className="w-[18px] h-[18px] shrink-0" />,
  watchtower: <Eye className="w-[18px] h-[18px] shrink-0" />,
  'ai-risk-manager': <ShieldAlert className="w-[18px] h-[18px] shrink-0" />,
  'ai-trading-journal': <BookOpen className="w-[18px] h-[18px] shrink-0" />,
  watchlist: <Bookmark className="w-[18px] h-[18px] shrink-0" />,
  'market-intelligence': <Compass className="w-[18px] h-[18px] shrink-0" />,
  'analysis-history': <History className="w-[18px] h-[18px] shrink-0" />,
  performance: <TrendingUp className="w-[18px] h-[18px] shrink-0" />,
  'demo-trading': <Wallet className="w-[18px] h-[18px] shrink-0" />,
  notifications: <Bell className="w-[18px] h-[18px] shrink-0" />,
  settings: <Settings className="w-[18px] h-[18px] shrink-0" />,
};

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activePage,
    setActivePage,
    assets,
    quotesMap,
    health,
    wsConnected,
    transportMode,
    selectedAssetId,
    setSelectedAssetId,
    notifications,
    arrivalToasts,
    dismissArrivalToast,
    unreadCount,
    markAllNotificationsRead,
    settings,
    refreshMarkets,
  } = useLens();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<{
    label: string;
    top: number;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [connOpen, setConnOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const connRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) {
        setSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (connRef.current && !connRef.current.contains(target)) {
        setConnOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return assets.slice(0, 8);
    return assets
      .filter(
        (a) =>
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.providerSymbol.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [assets, searchQuery]);

  const activePageLabel =
    NAV_PAGES.find((p) => p.id === activePage)?.label ?? 'Dashboard';

  const overallStatus =
    transportMode === 'ws' && !wsConnected
      ? 'CONNECTION ERROR'
      : (health?.overallStatus ?? 'DELAYED DATA');

  const handleSelectAsset = (assetId: string) => {
    setSelectedAssetId(assetId);
    setSearchQuery('');
    setSearchFocused(false);
    if (
      activePage !== 'dashboard' &&
      activePage !== 'live-markets' &&
      activePage !== 'ai-analyzer' &&
      activePage !== 'ai-risk-manager' &&
      activePage !== 'demo-trading'
    ) {
      setActivePage('live-markets');
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshMarkets();
    } finally {
      setRefreshing(false);
    }
  };

  const PRIMARY_BOTTOM_NAV = useMemo(
    () =>
      NAV_PAGES.filter((p) =>
        [
          'dashboard',
          'live-markets',
          'ai-analyzer',
          'ai-signals',
          'demo-trading',
          'settings',
        ].includes(p.id)
      ),
    []
  );

  return (
    <div className="min-h-screen bg-[#080808] text-white flex flex-col overflow-x-hidden">
      {/* Mobile Full Section Drawer (hidden on desktop) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#111111] border-r border-[#1F1F1F] h-full flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-[#1F1F1F]">
              <div className="flex items-center gap-3">
                <img
                  src={LOGO_SRC}
                  alt="LENS AI"
                  className="w-7 h-7 rounded object-contain bg-[#080808]"
                />
                <span className="text-base font-bold tracking-tight text-white">
                  LENS AI
                </span>
              </div>
              <button
                type="button"
                aria-label="Fermer le menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-[#858585] hover:text-white rounded-lg min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {NAV_PAGES.map((item) => {
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActivePage(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap min-h-[44px] ${
                      active
                        ? 'bg-[#FFD400] text-[#080808] font-semibold'
                        : 'text-[#858585] hover:text-white hover:bg-[#191919]'
                    }`}
                  >
                    <span className="flex items-center gap-3 truncate">
                      {PAGE_ICONS[item.id]}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          active ? 'text-[#080808]' : 'text-[#FFD400]'
                        }`}
                      >
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#1F1F1F] text-[11px] leading-relaxed text-[#858585]">
              Plateforme d’analyse financière. Aucun dépôt, aucun fonds conservé.
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Floating Collapsible Icon Sidebar */}
      <aside
        aria-label="Navigation latérale LENS AI"
        className={`hidden lg:flex flex-col fixed left-3 top-[68px] bottom-3 z-40 rounded-xl bg-[#080808]/95 backdrop-blur border border-[#1F1F1F] shadow-2xl transition-[width] duration-300 ease-out ${
          sidebarExpanded ? 'w-[240px]' : 'w-[72px]'
        }`}
      >
        {sidebarExpanded && (
          <div className="h-12 px-4 flex items-center justify-between border-b border-[#1A1A1A] shrink-0">
            <span className="text-xs font-bold tracking-wider uppercase text-[#FFD400] whitespace-nowrap">
              Navigation
            </span>
            <button
              type="button"
              aria-label="Réduire la sidebar"
              onClick={() => {
                setSidebarExpanded(false);
                setHoveredNav(null);
              }}
              className="p-1.5 rounded-lg text-white/80 hover:text-[#FFD400] hover:bg-[#161616] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto overflow-x-hidden py-3 px-2.5 space-y-1.5">
          {NAV_PAGES.map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={!sidebarExpanded ? item.label : undefined}
                aria-label={item.label}
                onClick={() => {
                  setActivePage(item.id);
                  setSidebarExpanded(true);
                  setHoveredNav(null);
                }}
                onMouseEnter={(e) => {
                  if (sidebarExpanded) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHoveredNav({
                    label: item.label,
                    top: rect.top + rect.height / 2,
                  });
                }}
                onMouseLeave={() => setHoveredNav(null)}
                className={`group relative flex items-center rounded-lg transition-all duration-200 min-h-[42px] ${
                  sidebarExpanded
                    ? 'w-full px-3 justify-between gap-2.5'
                    : 'w-11 h-11 mx-auto justify-center'
                } ${
                  active
                    ? 'bg-[#FFD400] text-[#080808] font-semibold shadow-sm'
                    : 'text-white hover:text-[#FFD400] hover:bg-[#141414]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="shrink-0">
                    {PAGE_ICONS[item.id]}
                  </span>
                  {sidebarExpanded && (
                    <span className="text-xs truncate whitespace-nowrap">
                      {item.label}
                    </span>
                  )}
                </span>

                {item.id === 'notifications' && unreadCount > 0 && (
                  sidebarExpanded ? (
                    <span
                      className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                        active
                          ? 'bg-[#080808] text-[#FFD400]'
                          : 'bg-[#FFD400] text-[#080808] font-bold'
                      }`}
                    >
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  ) : (
                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#FFD400]" />
                  )
                )}
              </button>
            );
          })}
        </nav>

        {/* Compact Hover Tooltip rendered outside scroll container so never clipped */}
        {!sidebarExpanded && hoveredNav && (
          <div
            style={{ top: `${hoveredNav.top}px` }}
            className="fixed left-[92px] -translate-y-1/2 z-50 px-3 py-1.5 rounded-lg bg-[#111111] border border-[#FFD400]/60 text-xs font-medium text-white whitespace-nowrap shadow-2xl pointer-events-none"
          >
            {hoveredNav.label}
          </div>
        )}
      </aside>

      {/* Top Header */}
      <header className="h-14 bg-[#111111] border-b border-[#1F1F1F] px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-30">
        {/* Left: Mobile Hamburger (hidden on desktop) + LENS AI Logo + Current Section */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
          <button
            type="button"
            aria-label="Ouvrir le menu mobile"
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden p-2 rounded-lg text-white hover:bg-[#1E1E1E] min-w-[36px] min-h-[36px] flex items-center justify-center"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setActivePage('dashboard')}
            className="flex items-center gap-2 shrink-0"
          >
            <img
              src={LOGO_SRC}
              alt="LENS AI"
              className="w-7 h-7 rounded object-contain bg-[#080808]"
            />
            <span className="font-bold tracking-tight text-sm sm:text-base text-white whitespace-nowrap">
              LENS AI
            </span>
          </button>

          <div className="hidden md:flex items-center gap-2 text-xs text-[#858585] pl-2 border-l border-[#242424]">
            <span className="font-medium text-white whitespace-nowrap">
              {activePageLabel}
            </span>
          </div>
        </div>

        {/* Center: Asset Search Bar */}
        <div ref={searchRef} className="relative flex-1 max-w-md mx-1 sm:mx-2 min-w-0">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-[#858585] absolute left-2.5 sm:left-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchFocused(true);
              }}
              placeholder="Rechercher un actif..."
              className="w-full bg-[#080808] border border-[#242424] focus:border-[#FFD400] rounded-lg pl-8 sm:pl-9 pr-2.5 py-1.5 text-xs sm:text-sm text-white placeholder-[#858585] outline-none transition-colors"
            />
          </div>

          {searchFocused && (
            <div className="absolute left-0 right-0 mt-1.5 bg-[#111111] border border-[#262626] rounded-lg shadow-2xl max-h-80 overflow-y-auto z-50">
              {searchResults.length === 0 ? (
                <div className="px-4 py-3 text-xs text-[#858585]">
                  Aucun actif correspondant.
                </div>
              ) : (
                searchResults.map((asset) => {
                  const q = quotesMap[asset.id];
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => handleSelectAsset(asset.id)}
                      className={`w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-[#191919] transition-colors border-b border-[#1A1A1A] last:border-b-0 ${
                        selectedAssetId === asset.id ? 'bg-[#171717]' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white flex items-center gap-2">
                          <span>{asset.symbol}</span>
                          <span className="text-xs font-normal text-[#858585]">
                            · {getProviderLabel(asset.provider)}
                          </span>
                        </div>
                        <div className="text-xs text-[#858585] truncate">
                          {asset.name}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums text-xs shrink-0 ml-3">
                        {q && q.price !== null ? (
                          <span className="text-white">
                            {formatPrice(q.price, asset.decimals)}
                          </span>
                        ) : (
                          <span className="text-[#858585]">
                            {q?.status ?? 'DATA UNAVAILABLE'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Right: Data Connection Indicator, Notifications, User Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Connection Status Button */}
          <div ref={connRef} className="relative">
            <button
              type="button"
              onClick={() => setConnOpen((v) => !v)}
              className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#080808] border border-[#242424] hover:border-[#3A3A3A] text-xs font-medium whitespace-nowrap min-h-[36px]"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  overallStatus === 'LIVE DATA'
                    ? 'bg-emerald-400'
                    : overallStatus === 'DELAYED DATA'
                      ? 'bg-[#FFD400]'
                      : 'bg-red-500'
                }`}
              />
              <span
                className={`hidden sm:inline font-mono ${getStatusColorClass(
                  overallStatus
                )}`}
              >
                {overallStatus}
              </span>
            </button>

            {connOpen && (
              <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-[#111111] border border-[#262626] rounded-lg shadow-2xl p-4 z-50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">
                    État des flux de données
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleManualRefresh()}
                    disabled={refreshing}
                    className="flex items-center gap-1.5 text-xs text-[#FFD400] hover:text-[#F5B800]"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                    />
                    <span>Actualiser</span>
                  </button>
                </div>

                <div className="space-y-2.5 divide-y divide-[#1E1E1E]">
                  {health?.providers.map((p) => (
                    <div key={p.provider} className="pt-2.5 first:pt-0 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-white">
                          {p.label}
                        </span>
                        <span
                          className={`font-mono ${getStatusColorClass(
                            p.status
                          )}`}
                        >
                          {p.status}
                        </span>
                      </div>
                      <div className="mt-1 text-[#858585] flex items-center justify-between">
                        <span>
                          WebSocket : {p.wsConnected ? 'Connecté' : 'Inactif'}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatTimeShort(p.lastMessageAt)}
                        </span>
                      </div>
                      {p.errorMessage && (
                        <div className="mt-1 text-red-400 text-[11px] leading-snug">
                          {p.errorMessage}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="pt-2.5 border-t border-[#1E1E1E] space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between text-[#858585]">
                    <span>Transport temps réel</span>
                    <span className="font-mono text-white">
                      {transportMode === 'ws'
                        ? 'WebSocket Live'
                        : transportMode === 'http'
                          ? 'SSE + Direct Live'
                          : 'Initialisation'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[#858585]">
                    <span>Base Supabase</span>
                    <span
                      className={`font-mono ${
                        health?.supabaseConnected
                          ? 'text-emerald-400'
                          : health?.supabaseConfigured
                            ? 'text-red-400'
                            : 'text-[#858585]'
                      }`}
                    >
                      {health?.supabaseConnected
                        ? 'Connectée'
                        : health?.supabaseConfigured
                          ? 'Erreur'
                          : 'Stockage local'}
                    </span>
                  </div>
                  {health?.supabaseError && (
                    <div className="text-red-400 leading-snug">
                      {health.supabaseError}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Notification Center */}
          <div ref={notifRef} className="relative">
            <button
              type="button"
              aria-label="Centre de notifications"
              onClick={() => setNotifOpen((v) => !v)}
              className="relative p-2 rounded-lg bg-[#080808] border border-[#242424] hover:border-[#3A3A3A] text-white min-w-[36px] min-h-[36px] flex items-center justify-center"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] rounded-full bg-[#FFD400] text-[#080808] text-[10px] font-bold font-mono flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#111111] border border-[#262626] rounded-lg shadow-2xl z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-[#1E1E1E] flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">
                    Smart Alerts ({unreadCount} non lues)
                  </span>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead()}
                      className="text-[#FFD400] hover:underline"
                    >
                      Tout lire
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        setActivePage('notifications');
                      }}
                      className="text-[#858585] hover:text-white"
                    >
                      Configurer
                    </button>
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#1A1A1A]">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-[#858585]">
                      Aucune alerte pour le moment.
                    </div>
                  ) : (
                    notifications.slice(0, 8).map((n) => (
                      <div
                        key={n.id}
                        className={`px-4 py-3 text-xs ${
                          !n.read ? 'bg-[#161616]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">
                            {n.title}
                          </span>
                          <span className="text-[#858585] font-mono tabular-nums shrink-0">
                            {n.timeframe ? `${n.timeframe} · ` : ''}
                            {formatTimeShort(n.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-[#858585] leading-relaxed">
                          {n.message}
                        </p>
                        {n.assetId && (
                          <div className="mt-2 flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAssetId(n.assetId!);
                                setNotifOpen(false);
                                setActivePage('demo-trading');
                              }}
                              className="text-[11px] font-semibold text-[#FFD400] hover:underline"
                            >
                              Ouvrir sur MT5 →
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAssetId(n.assetId!);
                                setNotifOpen(false);
                                setActivePage('live-markets');
                              }}
                              className="text-[11px] text-white hover:underline"
                            >
                              Graphique
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* User Profile */}
          <div ref={profileRef} className="relative">
            <button
              type="button"
              aria-label="Profil utilisateur"
              onClick={() => setProfileOpen((v) => !v)}
              className="flex items-center gap-2 px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#080808] border border-[#242424] hover:border-[#3A3A3A] min-h-[36px]"
            >
              <User className="w-4 h-4 text-[#FFD400]" />
              <span className="hidden md:inline text-xs font-medium text-white max-w-[110px] truncate">
                {settings.displayName}
              </span>
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-[#111111] border border-[#262626] rounded-lg shadow-2xl p-4 z-50 space-y-3">
                <div>
                  <div className="text-sm font-semibold text-white">
                    {settings.displayName}
                  </div>
                  <div className="text-xs text-[#858585] truncate">
                    {settings.email}
                  </div>
                  <div className="text-xs text-[#FFD400] mt-1">
                    {settings.role}
                  </div>
                </div>
                <div className="border-t border-[#1E1E1E] pt-2.5 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setActivePage('demo-trading');
                    }}
                    className="w-full text-left px-2.5 py-2 rounded text-xs text-white hover:bg-[#191919] flex items-center gap-2"
                  >
                    <BarChart3 className="w-3.5 h-3.5 text-[#858585]" />
                    <span>MetaTrader 5 Demo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setActivePage('settings');
                    }}
                    className="w-full text-left px-2.5 py-2 rounded text-xs text-white hover:bg-[#191919] flex items-center gap-2"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#858585]" />
                    <span>Paramètres & Connexions</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content with smooth offset for desktop floating sidebar & mobile bottom padding */}
      <div
        className={`flex-1 flex flex-col transition-[padding] duration-300 ease-out ${
          sidebarExpanded ? 'lg:pl-[256px]' : 'lg:pl-[88px]'
        }`}
      >
        <main className="flex-1 p-3 sm:p-4 lg:p-6 pb-20 lg:pb-8 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Proactive 24/7 AI & Market Alert Toasts */}
      {arrivalToasts.length > 0 && (
        <div className="fixed bottom-16 right-3 left-3 sm:left-auto sm:w-96 z-40 space-y-2 pointer-events-none">
          {arrivalToasts.map((toast) => {
            const borderClass =
              toast.severity === 'positive'
                ? 'border-emerald-500/70'
                : toast.severity === 'error'
                  ? 'border-red-500/70'
                  : 'border-[#FFD400]/70';
            const titleClass =
              toast.severity === 'positive'
                ? 'text-emerald-400'
                : toast.severity === 'error'
                  ? 'text-red-400'
                  : 'text-[#FFD400]';
            return (
            <div
              key={toast.id}
              className={`pointer-events-auto bg-[#111111] border ${borderClass} rounded-lg p-3.5 shadow-2xl space-y-2`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className={`text-xs font-bold ${titleClass}`}>
                  {toast.title}
                </div>
                <button
                  type="button"
                  aria-label="Fermer la notification"
                  onClick={() => dismissArrivalToast(toast.id)}
                  className="text-[#858585] hover:text-white p-0.5 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-white leading-relaxed">
                {toast.message}
              </p>
              {toast.assetId && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] font-mono text-[#858585]">
                    {toast.entryHint ? `Zone : ${toast.entryHint}` : toast.assetId}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAssetId(toast.assetId!);
                        dismissArrivalToast(toast.id);
                        setActivePage('demo-trading');
                      }}
                      className="px-2.5 py-1 rounded bg-[#FFD400] hover:bg-[#F5B800] text-[#080808] text-[11px] font-semibold"
                    >
                      Ouvrir MT5
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAssetId(toast.assetId!);
                        dismissArrivalToast(toast.id);
                        setActivePage('ai-analyzer');
                      }}
                      className="px-2.5 py-1 rounded bg-[#1A1A1A] text-white text-[11px] hover:bg-[#242424]"
                    >
                      Analyser
                    </button>
                  </div>
                </div>
              )}
            </div>
            );
          })}
        </div>
      )}

      {/* Mobile Fixed Bottom Icon-Only Navigation Bar (6 principal sections) */}
      <nav
        aria-label="Navigation principale mobile"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-13 bg-[#111111]/95 backdrop-blur border-t border-[#1F1F1F]"
      >
        <div className="h-full max-w-lg mx-auto px-2 grid grid-cols-6 gap-1 items-center">
          {PRIMARY_BOTTOM_NAV.map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => setActivePage(item.id)}
                className={`relative flex items-center justify-center h-10 w-full rounded-lg transition-colors ${
                  active
                    ? 'bg-[#FFD400] text-[#080808]'
                    : 'text-[#858585] hover:text-white hover:bg-[#1A1A1A]'
                }`}
              >
                {PAGE_ICONS[item.id]}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
