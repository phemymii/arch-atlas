import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { useExplorerStore } from '../store/explorer';
import { searchApi } from '../hooks/useGraphData';

const KIND_BADGE: Record<string, string> = {
  component: '#8B5CF6', screen: '#3B82F6', hook: '#F59E0B',
  package: '#EC4899', route: '#06B6D4', file: '#6B7280',
  provider: '#10B981', asset: '#F472B6',
};

export function SearchBar() {
  const searchQuery = useExplorerStore((s) => s.searchQuery);
  const searchResults = useExplorerStore((s) => s.searchResults);
  const setSearchQuery = useExplorerStore((s) => s.setSearchQuery);
  const setSearchResults = useExplorerStore((s) => s.setSearchResults);
  const selectNode = useExplorerStore((s) => s.selectNode);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!searchQuery) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const results = await searchApi(searchQuery);
      setSearchResults(results);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, setSearchResults]);

  const handleSelect = useCallback((id: string) => {
    selectNode(id);
    setSearchQuery('');
    setSearchResults([]);
    setFocused(false);
  }, [selectNode, setSearchQuery, setSearchResults]);

  return (
    <div style={{ position: 'relative', flex: 1, maxWidth: 480 }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        background: 'var(--bg-tertiary)',
        border: `1px solid ${focused ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 'var(--radius-sm)',
        padding: '8px 12px',
        transition: 'border-color 0.2s',
      }}>
        <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        <input
          type="text"
          placeholder="Search components, screens, hooks, packages..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 200)}
          style={{
            flex: 1,
            background: 'transparent',
            border: 'none',
            outline: 'none',
            color: 'var(--text-primary)',
            fontSize: 14,
            fontFamily: 'var(--font-sans)',
          }}
        />
        {searchQuery && (
          <button
            onClick={() => { setSearchQuery(''); setSearchResults([]); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
          >
            <X size={14} />
          </button>
        )}
      </div>

      <AnimatePresence>
        {focused && searchResults.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            style={{
              position: 'absolute',
              top: 'calc(100% + 4px)',
              left: 0,
              right: 0,
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              boxShadow: 'var(--shadow)',
              zIndex: 100,
              maxHeight: 320,
              overflow: 'auto',
            }}
          >
            {searchResults.map((result) => (
              <button
                key={result.id}
                onClick={() => handleSelect(result.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  width: '100%',
                  padding: '10px 14px',
                  background: 'transparent',
                  border: 'none',
                  borderBottom: '1px solid var(--border)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-tertiary)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
              >
                <span style={{
                  fontSize: 10,
                  fontWeight: 600,
                  padding: '2px 6px',
                  borderRadius: 4,
                  background: `${KIND_BADGE[result.kind] ?? '#374151'}20`,
                  color: KIND_BADGE[result.kind] ?? '#9CA3AF',
                  textTransform: 'uppercase',
                }}>
                  {result.kind}
                </span>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
                    {result.label}
                  </div>
                  {result.path && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {result.path}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
