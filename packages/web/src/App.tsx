import { useEffect } from 'react';
import { useGraphData } from './hooks/useGraphData';
import { useExplorerStore } from './store/explorer';
import { Sidebar } from './components/Sidebar';
import { SearchBar } from './components/SearchBar';
import { MainView } from './components/MainView';
import { InspectorPanel } from './components/InspectorPanel';
import { ThemeToggle } from './components/ThemeToggle';

export function App() {
  useGraphData();
  const scanning = useExplorerStore((s) => s.scanning);
  const theme = useExplorerStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100vh',
      background: 'var(--bg-primary)',
    }}>
      {/* Header */}
      <header style={{
        height: 56,
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        padding: '0 16px',
        borderBottom: 'none',
        background: 'var(--bg-glass)',
        backdropFilter: 'blur(16px)',
        boxShadow: 'var(--shadow-soft)',
        flexShrink: 0,
        position: 'relative',
        zIndex: 40,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          <img
            src="/favicon.svg"
            alt="Arch Atlas"
            width={32}
            height={32}
            style={{ borderRadius: 8, flexShrink: 0 }}
          />
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1 }}>Arch Atlas</div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Architecture Explorer</div>
          </div>
        </div>

        <SearchBar />

        <ThemeToggle />

        {scanning && (
          <div style={{
            fontSize: 11,
            color: 'var(--accent)',
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}>
            <div style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'var(--accent)',
              animation: 'pulse 1s ease infinite',
            }} />
            Live
            <style>{`@keyframes pulse { 0%,100% { opacity:1 } 50% { opacity:0.3 } }`}</style>
          </div>
        )}
      </header>

      {/* Body */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <Sidebar />
        <MainView />
        <InspectorPanel />
      </div>
    </div>
  );
}
