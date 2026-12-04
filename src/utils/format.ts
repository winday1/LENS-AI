import { FeedStatus, Timeframe } from '../types/market.ts';

export type NavPageId =
  | 'dashboard'
  | 'live-markets'
  | 'ai-analyzer'
  | 'ai-scanner'
  | 'ai-signals'
  | 'watchtower'
  | 'ai-risk-manager'
  | 'ai-trading-journal'
  | 'watchlist'
  | 'market-intelligence'
  | 'analysis-history'
  | 'performance'
  | 'demo-trading'
  | 'notifications'
  | 'settings';

export const NAV_PAGES: Array<{ id: NavPageId; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'live-markets', label: 'Live Markets' },
  { id: 'ai-analyzer', label: 'AI Analyzer' },
  { id: 'ai-scanner', label: 'AI Scanner' },
  { id: 'ai-signals', label: 'AI Signals' },
  { id: 'watchtower', label: 'Watchtower' },
  { id: 'ai-risk-manager', label: 'AI Risk Manager' },
  { id: 'ai-trading-journal', label: 'AI Trading Journal' },
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'market-intelligence', label: 'Market Intelligence' },
  { id: 'analysis-history', label: 'Analysis History' },
  { id: 'performance', label: 'Performance' },
  { id: 'demo-trading', label: 'Demo Trading' },
  { id: 'notifications', label: 'Smart Alerts' },
  { id: 'settings', label: 'Settings' },
];

export const TIMEFRAMES: Timeframe[] = [
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '4h',
  '1D',
  '1W',
];

export function formatPrice(
  value: number | null | undefined,
  decimals = 2
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'DATA UNAVAILABLE';
  }
  return value.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCurrencyUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const sign = value < 0 ? '-' : '';
  return `${sign}$${Math.abs(value).toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedChange(
  value: number | null | undefined,
  decimals = 2
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return 'Jamais';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getStatusColorClass(status: FeedStatus): string {
  switch (status) {
    case 'LIVE DATA':
      return 'text-emerald-400';
    case 'DELAYED DATA':
      return 'text-[#FFD400]';
    case 'CONNECTION ERROR':
      return 'text-red-400';
    case 'DATA UNAVAILABLE':
    default:
      return 'text-[#858585]';
  }
}

export function getProviderLabel(
  provider: 'binance' | 'twelvedata' | 'yahoo'
): string {
  if (provider === 'binance') return 'Binance';
  if (provider === 'yahoo') return 'Yahoo Finance';
  return 'Twelve Data';
}
