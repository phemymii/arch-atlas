import { useExplorerStore } from '../store/explorer';

export function PackagesView() {
  const graph = useExplorerStore((s) => s.graph);
  const selectNode = useExplorerStore((s) => s.selectNode);

  if (!graph?.packages.length) return null;

  const maxFiles = Math.max(...graph.packages.map((p) => p.files.length));

  return (
    <div style={{ padding: 24, overflow: 'auto', height: '100%' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 24 }}>Package Explorer</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {graph.packages.slice(0, 50).map((pkg) => (
          <button
            key={pkg.name}
            onClick={() => selectNode(`pkg:${pkg.name.split('/')[0]}`)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              padding: '12px 16px',
              background: 'var(--bg-elevated)',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              textAlign: 'left',
              boxShadow: 'var(--shadow-soft)',
              transition: 'background 0.15s',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-tertiary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--bg-elevated)'; }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>
                {pkg.name}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                {pkg.consumers.slice(0, 3).join(', ')}
                {pkg.consumers.length > 3 && ` +${pkg.consumers.length - 3}`}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: '#EC4899' }}>{pkg.files.length}</div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>files</div>
            </div>
            <div style={{
              width: 80,
              height: 6,
              background: 'var(--bg-tertiary)',
              borderRadius: 3,
              overflow: 'hidden',
            }}>
              <div style={{
                width: `${(pkg.files.length / maxFiles) * 100}%`,
                height: '100%',
                background: '#EC4899',
                borderRadius: 3,
              }} />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
