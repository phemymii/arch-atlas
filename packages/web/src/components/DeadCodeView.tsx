import { useExplorerStore } from '../store/explorer';
import { AlertTriangle } from 'lucide-react';

export function DeadCodeView() {
  const graph = useExplorerStore((s) => s.graph);
  const selectNode = useExplorerStore((s) => s.selectNode);

  if (!graph) return null;

  return (
    <div style={{ padding: 24, overflow: 'auto', height: '100%' }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Dead Code & Issues</h2>
      <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 24 }}>
        {graph.deadCode.length} unused files · {graph.circularDependencies.length} circular dependencies
      </p>

      {graph.circularDependencies.length > 0 && (
        <section style={{ marginBottom: 32 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, color: '#EF4444', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={14} /> Circular Dependencies
          </h3>
          {graph.circularDependencies.map((cycle, i) => (
            <div key={i} style={{
              padding: '12px 16px',
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.2)',
              borderRadius: 'var(--radius-sm)',
              marginBottom: 8,
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
            }}>
              {cycle.files.map((f, j) => (
                <span key={f}>
                  {j > 0 && <span style={{ color: '#EF4444' }}> → </span>}
                  <span style={{ color: 'var(--text-primary)' }}>{f.split('/').pop()}</span>
                </span>
              ))}
            </div>
          ))}
        </section>
      )}

      <section>
        <h3 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 12 }}>Unused Files</h3>
        {graph.deadCode.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No dead code detected.</p>
        ) : (
          graph.deadCode.map((item) => (
            <button
              key={item.id}
              onClick={() => selectNode(item.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                width: '100%',
                padding: '10px 14px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                cursor: 'pointer',
                marginBottom: 6,
                textAlign: 'left',
                color: 'var(--text-primary)',
                fontFamily: 'inherit',
              }}
            >
              <span style={{
                fontSize: 10,
                fontWeight: 600,
                padding: '2px 6px',
                borderRadius: 4,
                background: 'rgba(239, 68, 68, 0.15)',
                color: '#EF4444',
                textTransform: 'uppercase',
                flexShrink: 0,
              }}>
                {item.kind}
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
                  {item.path}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.reason}</div>
              </div>
            </button>
          ))
        )}
      </section>
    </div>
  );
}
