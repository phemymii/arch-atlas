import { useExplorerStore } from '../store/explorer';

export function FoldersView() {
  const graph = useExplorerStore((s) => s.graph);

  if (!graph?.folders.length) return null;

  const maxComplexity = Math.max(...graph.folders.map((f) => f.complexity));

  return (
    <div style={{ padding: 24, overflow: 'auto', height: '100%' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 24 }}>Folder Heatmap</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
        {graph.folders.slice(0, 40).map((folder) => {
          const intensity = folder.complexity / maxComplexity;
          return (
            <div
              key={folder.path}
              style={{
                padding: '16px',
                background: `rgba(139, 92, 246, ${0.06 + intensity * 0.18})`,
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                boxShadow: 'var(--shadow-soft)',
              }}
            >
              <div style={{
                fontSize: 13,
                fontWeight: 600,
                fontFamily: 'var(--font-mono)',
                marginBottom: 8,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}>
                {folder.path || '/'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {[
                  ['Files', folder.fileCount],
                  ['Lines', folder.complexity],
                  ['Deps', folder.dependencyCount],
                  ['Coupling', folder.coupling],
                ].map(([label, value]) => (
                  <div key={String(label)}>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{label}</div>
                    <div style={{ fontSize: 16, fontWeight: 700 }}>{value}</div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
