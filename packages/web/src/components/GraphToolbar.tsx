import type { CSSProperties, ReactNode } from 'react';
import type { NodeKind, ArchitectureLayer } from '@arch-atlas/core';
import { useExplorerStore, type FocusHops } from '../store/explorer';
import { downloadJson, exportGraphPng } from '../utils/export';

const KINDS: Array<NodeKind | 'all'> = [
  'all', 'component', 'screen', 'hook', 'provider', 'package', 'route', 'file',
];

const LAYERS: Array<ArchitectureLayer | 'all'> = [
  'all', 'presentation', 'business', 'state', 'networking', 'storage', 'utilities', 'navigation', 'assets',
];

const FOCUS: Array<{ value: FocusHops; label: string }> = [
  { value: null, label: 'All' },
  { value: 1, label: '1 hop' },
  { value: 2, label: '2 hops' },
];

const chipStyle = (active: boolean): CSSProperties => ({
  fontSize: 11,
  padding: '5px 10px',
  borderRadius: 8,
  border: 'none',
  background: active ? 'var(--accent-glow)' : 'var(--bg-tertiary)',
  color: active ? 'var(--accent)' : 'var(--text-secondary)',
  cursor: 'pointer',
  fontFamily: 'inherit',
  textTransform: 'capitalize',
});

export function GraphToolbar() {
  const graph = useExplorerStore((s) => s.graph);
  const filterKind = useExplorerStore((s) => s.filterKind);
  const filterLayer = useExplorerStore((s) => s.filterLayer);
  const focusHops = useExplorerStore((s) => s.focusHops);
  const showCircular = useExplorerStore((s) => s.showCircular);
  const setFilterKind = useExplorerStore((s) => s.setFilterKind);
  const setFilterLayer = useExplorerStore((s) => s.setFilterLayer);
  const setFocusHops = useExplorerStore((s) => s.setFocusHops);
  const toggleCircular = useExplorerStore((s) => s.toggleCircular);
  const selectedNodeId = useExplorerStore((s) => s.selectedNodeId);

  if (!graph) return null;

  const exportJson = () => {
    downloadJson(`arch-atlas-${graph.config.name || 'graph'}.json`, {
      config: graph.config,
      stats: graph.stats,
      nodes: graph.nodes,
      edges: graph.edges,
      deadCode: graph.deadCode,
      circularDependencies: graph.circularDependencies,
      packages: graph.packages,
      folders: graph.folders,
    });
  };

  const exportPng = async () => {
    try {
      await exportGraphPng(`arch-atlas-${graph.config.name || 'graph'}.png`);
    } catch (err) {
      console.error(err);
      alert(err instanceof Error ? err.message : 'PNG export failed');
    }
  };

  return (
    <div style={{
      position: 'absolute',
      top: 12,
      left: 12,
      right: 12,
      zIndex: 15,
      display: 'flex',
      flexWrap: 'wrap',
      gap: 8,
      alignItems: 'center',
      pointerEvents: 'none',
    }}>
      <ToolbarGroup label="Kind">
        {KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => setFilterKind(kind)}
            style={{ ...chipStyle(filterKind === kind), pointerEvents: 'auto' }}
          >
            {kind}
          </button>
        ))}
      </ToolbarGroup>

      <ToolbarGroup label="Layer">
        {LAYERS.map((layer) => (
          <button
            key={layer}
            type="button"
            onClick={() => setFilterLayer(layer)}
            style={{ ...chipStyle(filterLayer === layer), pointerEvents: 'auto' }}
          >
            {layer}
          </button>
        ))}
      </ToolbarGroup>

      <ToolbarGroup label="Focus">
        {FOCUS.map(({ value, label }) => (
          <button
            key={String(value)}
            type="button"
            onClick={() => setFocusHops(value)}
            disabled={value !== null && !selectedNodeId}
            title={value !== null && !selectedNodeId ? 'Select a node first' : undefined}
            style={{
              ...chipStyle(focusHops === value),
              pointerEvents: 'auto',
              opacity: value !== null && !selectedNodeId ? 0.4 : 1,
            }}
          >
            {label}
          </button>
        ))}
      </ToolbarGroup>

      <div style={{ display: 'flex', gap: 6, marginLeft: 'auto', pointerEvents: 'auto' }}>
        <button type="button" onClick={toggleCircular} style={chipStyle(showCircular)}>
          Circular
        </button>
        <button type="button" onClick={exportJson} style={chipStyle(false)}>
          Export JSON
        </button>
        <button type="button" onClick={() => void exportPng()} style={chipStyle(false)}>
          Export PNG
        </button>
      </div>
    </div>
  );
}

function ToolbarGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: 4,
      flexWrap: 'wrap',
      background: 'var(--bg-glass)',
      backdropFilter: 'blur(16px)',
      border: 'none',
      borderRadius: 'var(--radius-sm)',
      padding: '6px 8px',
      pointerEvents: 'auto',
      boxShadow: 'var(--shadow-soft)',
    }}>
      <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {label}
      </span>
      {children}
    </div>
  );
}
