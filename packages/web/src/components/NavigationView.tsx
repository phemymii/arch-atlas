import { useExplorerStore } from '../store/explorer';
import { ChevronRight } from 'lucide-react';

export function NavigationView() {
  const graph = useExplorerStore((s) => s.graph);
  const selectNode = useExplorerStore((s) => s.selectNode);

  if (!graph?.routes.length) {
    return (
      <div style={{ padding: 40, color: 'var(--text-muted)', textAlign: 'center' }}>
        No navigation routes detected. Supports Expo Router and React Navigation.
      </div>
    );
  }

  return (
    <div style={{ padding: 32, overflow: 'auto', height: '100%' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Navigation Flow</h2>
      <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 32 }}>
        {graph.config.type === 'expo-router' ? 'Expo Router' : 'React Navigation'} — {graph.routes.length} routes
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0 }}>
        {graph.routes.filter((r) => r.type === 'screen' || r.type === 'expo-router').map((route, i) => (
          <div key={route.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <button
              onClick={() => selectNode(route.id)}
              style={{
                background: 'rgba(6, 182, 212, 0.12)',
                border: 'none',
                borderRadius: 12,
                padding: '14px 28px',
                cursor: 'pointer',
                color: 'var(--text-primary)',
                fontSize: 14,
                fontWeight: 600,
                minWidth: 180,
                textAlign: 'center',
                transition: 'all 0.15s',
                boxShadow: 'var(--shadow-soft)',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(6, 182, 212, 0.22)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(6, 182, 212, 0.12)'; }}
            >
              {route.name}
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, fontFamily: 'var(--font-mono)' }}>
                {route.path}
              </div>
            </button>
            {i < graph.routes.length - 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 0' }}>
                <div style={{ width: 1, height: 20, background: 'var(--border)' }} />
                <ChevronRight size={14} style={{ color: 'var(--text-muted)', transform: 'rotate(90deg)' }} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
