import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { X, ArrowRight, ArrowLeft, Zap, GitBranch, Package } from 'lucide-react';
import { useExplorerStore } from '../store/explorer';
import { fetchFileDetail } from '../hooks/useGraphData';

interface FileDetail {
  file?: {
    relativePath: string;
    exports: string[];
    hooks: Array<{ name: string; isCustom: boolean }>;
    contexts: Array<{ name: string }>;
    lineCount: number;
    layer: string;
  };
  importedBy?: Array<{ id: string; label: string; path: string }>;
  imports?: Array<{ source: string; specifiers: string[]; isPackage: boolean }>;
  packages?: string[];
}

export function InspectorPanel() {
  const selectedNodeId = useExplorerStore((s) => s.selectedNodeId);
  const graph = useExplorerStore((s) => s.graph);
  const selectNode = useExplorerStore((s) => s.selectNode);
  const [detail, setDetail] = useState<FileDetail | null>(null);

  const node = selectedNodeId
    ? graph?.nodes.find((n) => n.id === selectedNodeId) ?? null
    : null;

  useEffect(() => {
    if (!node) {
      setDetail(null);
      return;
    }

    if (node.kind === 'package' || !node.path) {
      setDetail(null);
      return;
    }

    let cancelled = false;
    fetchFileDetail(node.id).then((data) => {
      if (!cancelled) setDetail(data?.error ? null : data);
    });
    return () => { cancelled = true; };
  }, [node?.id, node?.path, node?.kind]);

  if (!node) {
    return (
      <div style={{
        width: 320,
        background: 'var(--bg-glass)',
        backdropFilter: 'blur(16px)',
        borderLeft: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'var(--text-muted)',
        fontSize: 13,
        flexShrink: 0,
      }}>
        Select a node to inspect
      </div>
    );
  }

  const isPackage = node.kind === 'package';
  const pkgInfo = isPackage
    ? graph?.packages.find((p) => p.name === node.label || node.id === `pkg:${p.name}`)
    : null;
  const localFile = !isPackage ? graph?.files.find((f) => f.id === node.id) : null;

  return (
    <motion.aside
      initial={{ x: 320 }}
      animate={{ x: 0 }}
      style={{
        width: 320,
        background: 'var(--bg-glass)',
        backdropFilter: 'blur(16px)',
        borderLeft: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <div style={{
        padding: '16px',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
      }}>
        <div>
          <div style={{
            fontSize: 10,
            fontWeight: 600,
            textTransform: 'uppercase',
            color: 'var(--accent)',
            letterSpacing: '0.05em',
          }}>
            {node.kind}
          </div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{node.label}</div>
          {node.path && (
            <div style={{
              fontSize: 11,
              color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
              marginTop: 4,
              wordBreak: 'break-all',
            }}>
              {node.path}
            </div>
          )}
        </div>
        <button
          onClick={() => selectNode(null)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: '16px' }}>
        {isPackage && pkgInfo && (
          <>
            <Section title="Used In" icon={Package} count={pkgInfo.files.length}>
              {pkgInfo.consumers.slice(0, 8).map((c) => (
                <Item key={c} label={c} />
              ))}
            </Section>
            <Section title="Features Used" icon={Zap}>
              {pkgInfo.symbols.slice(0, 12).map((s) => (
                <Item key={s} label={s} mono />
              ))}
            </Section>
          </>
        )}

        {detail && !isPackage && (
          <>
            {detail.importedBy && detail.importedBy.length > 0 && (
              <Section title="Imported By" icon={ArrowLeft} count={detail.importedBy.length}>
                {detail.importedBy.map((item) => (
                  <Item
                    key={item.id}
                    label={item.label}
                    sub={item.path}
                    onClick={() => selectNode(item.id)}
                  />
                ))}
              </Section>
            )}

            {detail.imports && detail.imports.length > 0 && (
              <Section title="Imports" icon={ArrowRight} count={detail.imports.length}>
                {detail.imports.slice(0, 15).map((imp) => (
                  <Item
                    key={imp.source}
                    label={imp.source}
                    sub={imp.specifiers.join(', ')}
                    mono
                  />
                ))}
              </Section>
            )}

            {detail.file?.hooks && detail.file.hooks.length > 0 && (
              <Section title="Hooks" icon={Zap} count={detail.file.hooks.length}>
                {detail.file.hooks.map((h) => (
                  <Item
                    key={h.name}
                    label={h.name}
                    badge={h.isCustom ? 'custom' : 'react'}
                  />
                ))}
              </Section>
            )}

            {detail.file?.contexts && detail.file.contexts.length > 0 && (
              <Section title="Contexts" icon={GitBranch}>
                {detail.file.contexts.map((c) => (
                  <Item key={c.name} label={c.name} />
                ))}
              </Section>
            )}
          </>
        )}

        {!detail && localFile && !isPackage && (
          <>
            {localFile.hooks.length > 0 && (
              <Section title="Hooks" icon={Zap} count={localFile.hooks.length}>
                {localFile.hooks.map((h) => (
                  <Item
                    key={h.name}
                    label={h.name}
                    badge={h.isCustom ? 'custom' : 'react'}
                  />
                ))}
              </Section>
            )}

            {localFile.imports.length > 0 && (
              <Section title="Imports" icon={ArrowRight} count={localFile.imports.length}>
                {localFile.imports.slice(0, 15).map((imp) => (
                  <Item
                    key={imp.source}
                    label={imp.source}
                    sub={imp.specifiers.join(', ')}
                    mono
                  />
                ))}
              </Section>
            )}

            {localFile.contexts.length > 0 && (
              <Section title="Contexts" icon={GitBranch}>
                {localFile.contexts.map((c) => (
                  <Item key={c.name} label={c.name} />
                ))}
              </Section>
            )}
          </>
        )}

        {node.meta && (
          <Section title="Metadata">
            {Object.entries(node.meta).slice(0, 6).map(([key, value]) => (
              <Item key={key} label={key} sub={String(value)} />
            ))}
          </Section>
        )}
      </div>
    </motion.aside>
  );
}

function Section({
  title,
  icon: Icon,
  count,
  children,
}: {
  title: string;
  icon?: typeof Zap;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        marginBottom: 8,
      }}>
        {Icon && <Icon size={12} style={{ color: 'var(--text-muted)' }} />}
        <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {title}
        </span>
        {count !== undefined && (
          <span style={{
            fontSize: 10,
            background: 'var(--bg-tertiary)',
            padding: '1px 6px',
            borderRadius: 10,
            color: 'var(--text-muted)',
          }}>
            {count}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function Item({
  label,
  sub,
  mono,
  badge,
  onClick,
}: {
  label: string;
  sub?: string;
  mono?: boolean;
  badge?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      style={{
        padding: '6px 8px',
        borderRadius: 6,
        cursor: onClick ? 'pointer' : 'default',
        marginBottom: 2,
        transition: 'background 0.15s',
      }}
      onMouseEnter={(e) => { if (onClick) e.currentTarget.style.background = 'var(--bg-tertiary)'; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{
          fontSize: 12,
          fontWeight: 500,
          color: 'var(--text-primary)',
          fontFamily: mono ? 'var(--font-mono)' : 'var(--font-sans)',
        }}>
          {label}
        </span>
        {badge && (
          <span style={{
            fontSize: 9,
            padding: '1px 5px',
            borderRadius: 4,
            background: badge === 'custom' ? 'rgba(245,158,11,0.2)' : 'rgba(59,130,246,0.2)',
            color: badge === 'custom' ? '#F59E0B' : '#3B82F6',
          }}>
            {badge}
          </span>
        )}
      </div>
      {sub && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2, fontFamily: 'var(--font-mono)' }}>
          {sub}
        </div>
      )}
    </div>
  );
}
