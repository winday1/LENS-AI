import React from 'react';
import { Layout } from './components/Layout.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { LensProvider, useLens } from './context/LensContext.tsx';
import { AiAnalyzerPage } from './pages/AiAnalyzerPage.tsx';
import { AiRiskManagerPage } from './pages/AiRiskManagerPage.tsx';
import { AiScannerPage } from './pages/AiScannerPage.tsx';
import { AiSignalsPage } from './pages/AiSignalsPage.tsx';
import { AiTradingJournalPage } from './pages/AiTradingJournalPage.tsx';
import { AnalysisHistoryPage } from './pages/AnalysisHistoryPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { DemoTradingPage } from './pages/DemoTradingPage.tsx';
import { LiveMarketsPage } from './pages/LiveMarketsPage.tsx';
import { MarketIntelligencePage } from './pages/MarketIntelligencePage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { PerformancePage } from './pages/PerformancePage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { WatchlistPage } from './pages/WatchlistPage.tsx';
import { WatchtowerPage } from './pages/WatchtowerPage.tsx';

const PageRouter: React.FC = () => {
  const { activePage } = useLens();

  switch (activePage) {
    case 'dashboard':
      return <DashboardPage />;
    case 'live-markets':
      return <LiveMarketsPage />;
    case 'ai-analyzer':
      return <AiAnalyzerPage />;
    case 'ai-scanner':
      return <AiScannerPage />;
    case 'ai-signals':
      return <AiSignalsPage />;
    case 'watchtower':
      return <WatchtowerPage />;
    case 'ai-risk-manager':
      return <AiRiskManagerPage />;
    case 'ai-trading-journal':
      return <AiTradingJournalPage />;
    case 'watchlist':
      return <WatchlistPage />;
    case 'market-intelligence':
      return <MarketIntelligencePage />;
    case 'analysis-history':
      return <AnalysisHistoryPage />;
    case 'performance':
      return <PerformancePage />;
    case 'demo-trading':
      return <DemoTradingPage />;
    case 'notifications':
      return <NotificationsPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <DashboardPage />;
  }
};

export default function App() {
  return (
    <LensProvider>
      <SplashScreen />
      <Layout>
        <PageRouter />
      </Layout>
    </LensProvider>
  );
}
