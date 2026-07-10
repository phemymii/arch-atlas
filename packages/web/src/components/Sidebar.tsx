import { motion } from 'framer-motion';
import {
  Map, Layers, Package, Skull, FolderTree, PanelLeftClose, PanelLeft,
} from 'lucide-react';
import { useExplorerStore, type ViewMode } from '../store/explorer';

const VIEWS: { id: ViewMode; label: string; icon: typeof Map }[] = [
  { id: 'graph', label: 'Architecture', icon: Map },
  { id: 'navigation', label: 'Navigation', icon: Layers },
  { id: 'packages', label: 'Packages', icon: Package },
  { id: 'dead-code', label: 'Dead Code', icon: Skull },
  { id: 'folders', label: 'Folders', icon: FolderTree },
];

export function Sidebar() {
  const viewMode = useExplorerStore((s) => s.viewMode);
  const setViewMode = useExplorerStore((s) => s.setViewMode);
  const sidebarOpen = useExplorerStore((s) => s.sidebarOpen);
  const toggleSidebar = useExplorerStore((s) => s.toggleSidebar);
  const graph = useExplorerStore((s) => s.graph);

  if (!sidebarOpen) {
    return (
      <button
        onClick={toggleSidebar}
        style={{
          position: 'absolute',
          left: 12,
          top: 72,
          zIndex: 10,
          background: 'var(--bg-glass)',
          backdropFilter: 'blur(12px)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          padding: 8,
          cursor: 'pointer',
          color: 'var(--text-secondary)',
        }}
      >
        <PanelLeft size={18} />
      </button>
    );
  }

  return (
    <motion.aside
      initial={{ x: -240 }}
      animate={{ x: 0 }}
      style={{
        width: 240,
        background: 'var(--bg-glass)',
        backdropFilter: 'blur(16px)',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
      }}
    >
      <div style={{
        padding: '16px',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Project
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, marginTop: 2 }}>
            {graph?.config.name ?? '...'}
          </div>
          <div style={{ fontSize: 11, color: 'var(--accent)', marginTop: 2 }}>
            {graph?.config.type ?? ''}
          </div>
        </div>
        <button
          onClick={toggleSidebar}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
        >
          <PanelLeftClose size={16} />
        </button>
      </div>

      <nav style={{ padding: '8px', flex: 1 }}>
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setViewMode(id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              width: '100%',
              padding: '10px 12px',
              background: viewMode === id ? 'rgba(139, 92, 246, 0.15)' : 'transparent',
              border: viewMode === id ? '1px solid rgba(139, 92, 246, 0.3)' : '1px solid transparent',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              color: viewMode === id ? 'var(--accent-hover)' : 'var(--text-secondary)',
              fontSize: 13,
              fontWeight: 500,
              marginBottom: 4,
              transition: 'all 0.15s',
            }}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>

      {graph && (
        <div style={{ padding: '16px', borderTop: '1px solid var(--border)' }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>STATS</div>
          {[
            ['Files', graph.stats.totalFiles],
            ['Components', graph.stats.totalComponents],
            ['Screens', graph.stats.totalScreens],
            ['Hooks', graph.stats.totalHooks],
            ['Packages', graph.stats.totalPackages],
          ].map(([label, value]) => (
            <div key={String(label)} style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 12,
              marginBottom: 4,
            }}>
              <span style={{ color: 'var(--text-muted)' }}>{label}</span>
              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{value}</span>
            </div>
          ))}
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8 }}>
            Scanned in {graph.stats.scanDurationMs}ms
          </div>
        </div>
      )}
    </motion.aside>
  );
}
