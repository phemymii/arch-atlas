import { useExplorerStore } from '../store/explorer';

export function BoundariesView() {
  const graph = useExplorerStore((s) => s.graph);
  const selectNode = useExplorerStore((s) => s.selectNode);
  const boundaries = graph?.packageBoundaries;

  if (!graph) return null;

  if (!boundaries || boundaries.packages.length === 0) {
    return (
      <div style={{ padding: 24, color: 'var(--text-muted)', fontSize: 13 }}>
        No monorepo packages detected under apps/, packages/, libs/, modules/, or services/.
      </div>
    );
  }

  const deep = boundaries.deepImports;

  return (
    <div style={{ padding: 24, overflow: 'auto', height: '100%' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Package boundaries</h2>
      <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6, marginBottom: 24 }}>
        Cross-package imports and deep imports that skip public entry points
      </p>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
        gap: 12,
        marginBottom: 28,
      }}>
        {boundaries.packages.map((pkg) => {
          const deps = boundaries.dependencies[pkg] ?? [];
          const dependents = boundaries.dependents[pkg] ?? [];
          return (
            <div
              key={pkg}
              style={{
                padding: 14,
                background: 'var(--bg-elevated)',
                borderRadius: 'var(--radius-sm)',
                boxShadow: 'var(--shadow-soft)',
              }}
            >
              <div style={{
                fontSize: 13,
                fontWeight: 600,
                fontFamily: 'var(--font-mono)',
                marginBottom: 8,
              }}>
                {pkg}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>
                Depends on: {deps.length ? deps.join(', ') : '—'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Used by: {dependents.length ? dependents.join(', ') : '—'}
              </div>
            </div>
          );
        })}
      </div>

      <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>
        Deep imports ({deep.length})
      </h3>
      {deep.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          No deep cross-package imports detected.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {deep.slice(0, 80).map((edge, i) => (
            <button
              key={`${edge.fromFile}->${edge.toFile}-${i}`}
              type="button"
              onClick={() => selectNode(`file:${edge.fromFile}`)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
                padding: '10px 12px',
                background: 'var(--bg-elevated)',
                border: 'none',
                borderRadius: 8,
                cursor: 'pointer',
                textAlign: 'left',
                fontFamily: 'inherit',
                boxShadow: 'var(--shadow-soft)',
              }}
            >
              <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>
                  {edge.fromPackage}
                </span>
                {' → '}
                <span style={{ fontFamily: 'var(--font-mono)', color: '#F59E0B' }}>
                  {edge.toPackage}
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                {edge.fromFile} → {edge.toFile}
              </div>
            </button>
          ))}
          {deep.length > 80 && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 8 }}>
              …and {deep.length - 80} more
            </div>
          )}
        </div>
      )}

      <h3 style={{ fontSize: 14, fontWeight: 600, margin: '28px 0 12px' }}>
        All cross-package edges ({boundaries.edges.length})
      </h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {boundaries.edges.slice(0, 40).map((edge, i) => (
          <div
            key={`all-${edge.fromFile}-${edge.toFile}-${i}`}
            style={{
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-secondary)',
              padding: '6px 8px',
            }}
          >
            {edge.fromPackage} → {edge.toPackage}
            {edge.isDeepImport ? ' (deep)' : ''}
            <span style={{ color: 'var(--text-muted)' }}> · {edge.fromFile}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
