import { useState } from 'react';
import { AlertTriangle, ChevronRight, Folder, ExternalLink, HelpCircle } from 'lucide-react';
import { useExplorerStore } from '../store/explorer';
import type { DeadCodeItem } from '@arch-atlas/core';
import { openFileInEditor } from '../utils/export';

function dirname(filePath: string): string {
  const parts = filePath.split('/');
  if (parts.length <= 1) return '.';
  return parts.slice(0, -1).join('/') || '.';
}

function basename(filePath: string): string {
  return filePath.split('/').pop() ?? filePath;
}

function groupByDirectory(items: DeadCodeItem[]): Map<string, DeadCodeItem[]> {
  const groups = new Map<string, DeadCodeItem[]>();
  for (const item of items) {
    const dir = dirname(item.path);
    const list = groups.get(dir) ?? [];
    list.push(item);
    groups.set(dir, list);
  }
  return new Map(
    [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)),
  );
}

export function DeadCodeView() {
  const graph = useExplorerStore((s) => s.graph);
  const selectNode = useExplorerStore((s) => s.selectNode);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [whyOpen, setWhyOpen] = useState<Set<string>>(new Set());

  const groups = graph ? groupByDirectory(graph.deadCode) : new Map<string, DeadCodeItem[]>();

  if (!graph) return null;

  const toggle = (dir: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  };

  const toggleWhy = (id: string) => {
    setWhyOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => setCollapsed(new Set(groups.keys()));

  return (
    <div style={{ padding: 24, overflow: 'auto', height: '100%' }}>
      <div style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 16,
        marginBottom: 24,
      }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Dead Code</h2>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>
            {graph.deadCode.length} unused file{graph.deadCode.length === 1 ? '' : 's'} —
            not an entry, not a route, and unreachable from entries
          </p>
        </div>
        {groups.size > 0 && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={expandAll} style={chipBtn}>Expand all</button>
            <button type="button" onClick={collapseAll} style={chipBtn}>Collapse all</button>
          </div>
        )}
      </div>

      {graph.deadCode.length === 0 ? (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: 16,
          color: 'var(--text-secondary)',
          fontSize: 13,
        }}>
          <AlertTriangle size={16} style={{ color: 'var(--accent)' }} />
          No unused files detected from current entries and routes.
        </div>
      ) : (
        <section>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {[...groups.entries()].map(([dir, items]) => {
              const isCollapsed = collapsed.has(dir);
              return (
                <div
                  key={dir}
                  style={{
                    background: 'var(--bg-elevated)',
                    borderRadius: 'var(--radius-sm)',
                    boxShadow: 'var(--shadow-soft)',
                    overflow: 'hidden',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => toggle(dir)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      width: '100%',
                      padding: '10px 12px',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-primary)',
                      fontFamily: 'inherit',
                      textAlign: 'left',
                    }}
                  >
                    <ChevronRight
                      size={14}
                      style={{
                        transform: isCollapsed ? undefined : 'rotate(90deg)',
                        transition: 'transform 0.15s',
                        color: 'var(--text-muted)',
                        flexShrink: 0,
                      }}
                    />
                    <Folder size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    <span style={{
                      flex: 1,
                      fontSize: 12,
                      fontFamily: 'var(--font-mono)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {dir}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>
                      {items.length} {items.length === 1 ? 'file' : 'files'}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div style={{ padding: '0 6px 6px' }}>
                      {items.map((item) => {
                        const open = whyOpen.has(item.id);
                        const checks = item.explanation?.checks ?? [];
                        return (
                          <div key={item.id} style={{ marginBottom: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <button
                                type="button"
                                onClick={() => selectNode(item.id)}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 12,
                                  flex: 1,
                                  minWidth: 0,
                                  padding: '8px 10px',
                                  background: 'transparent',
                                  border: 'none',
                                  borderRadius: 6,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                  color: 'var(--text-primary)',
                                  fontFamily: 'inherit',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.background = 'var(--bg-tertiary)';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.background = 'transparent';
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
                                  <div style={{
                                    fontSize: 13,
                                    fontWeight: 500,
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}>
                                    {basename(item.path)}
                                  </div>
                                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                    {item.reason}
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                title="Why is this dead?"
                                onClick={() => toggleWhy(item.id)}
                                style={{
                                  background: open ? 'var(--accent-glow)' : 'none',
                                  border: 'none',
                                  cursor: 'pointer',
                                  color: open ? 'var(--accent)' : 'var(--text-muted)',
                                  padding: 8,
                                  flexShrink: 0,
                                  borderRadius: 6,
                                }}
                              >
                                <HelpCircle size={14} />
                              </button>
                              <button
                                type="button"
                                title="Open in editor"
                                onClick={() => void openFileInEditor(item.path)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  cursor: 'pointer',
                                  color: 'var(--text-muted)',
                                  padding: 8,
                                  flexShrink: 0,
                                }}
                              >
                                <ExternalLink size={14} />
                              </button>
                            </div>
                            {open && checks.length > 0 && (
                              <div style={{
                                margin: '0 10px 8px 42px',
                                padding: '10px 12px',
                                background: 'var(--bg-tertiary)',
                                borderRadius: 8,
                              }}>
                                <div style={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: 'var(--text-secondary)',
                                  marginBottom: 8,
                                }}>
                                  Why is this dead?
                                </div>
                                <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                                  {checks.map((check) => (
                                    <li
                                      key={check.id}
                                      style={{
                                        display: 'flex',
                                        gap: 8,
                                        alignItems: 'flex-start',
                                        marginBottom: 6,
                                        fontSize: 12,
                                      }}
                                    >
                                      <span style={{
                                        color: check.ok ? '#10B981' : '#EF4444',
                                        fontWeight: 700,
                                        flexShrink: 0,
                                      }}>
                                        {check.ok ? '✓' : '✗'}
                                      </span>
                                      <span>
                                        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                                          {check.label}
                                        </span>
                                        {check.detail && (
                                          <span style={{ color: 'var(--text-muted)' }}>
                                            {' — '}{check.detail}
                                          </span>
                                        )}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

const chipBtn: React.CSSProperties = {
  fontSize: 11,
  padding: '6px 10px',
  borderRadius: 8,
  border: 'none',
  background: 'var(--bg-elevated)',
  color: 'var(--text-secondary)',
  cursor: 'pointer',
  fontFamily: 'inherit',
  boxShadow: 'var(--shadow-soft)',
};
