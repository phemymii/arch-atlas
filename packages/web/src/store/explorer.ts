import { create } from 'zustand';
import type { ArchitectureGraph, ArchitectureLayer, GraphNode, NodeKind } from '@arch-atlas/core';

export type ViewMode = 'graph' | 'navigation' | 'packages' | 'dead-code' | 'folders' | 'boundaries';
export type PanelTab = 'inspector' | 'dependencies' | 'hooks' | 'contexts';
export type Theme = 'dark' | 'light';
/** null = dim unrelated; 1/2 = show only neighborhood hops */
export type FocusHops = null | 1 | 2;

interface ExplorerState {
  graph: ArchitectureGraph | null;
  loading: boolean;
  scanning: boolean;
  selectedNodeId: string | null;
  viewMode: ViewMode;
  panelTab: PanelTab;
  searchQuery: string;
  searchResults: Array<{ id: string; label: string; kind: NodeKind; path?: string }>;
  filterKind: NodeKind | 'all';
  filterLayer: ArchitectureLayer | 'all';
  focusHops: FocusHops;
  showCircular: boolean;
  sidebarOpen: boolean;
  theme: Theme;

  setGraph: (graph: ArchitectureGraph) => void;
  setLoading: (loading: boolean) => void;
  setScanning: (scanning: boolean) => void;
  selectNode: (id: string | null) => void;
  setViewMode: (mode: ViewMode) => void;
  setPanelTab: (tab: PanelTab) => void;
  setSearchQuery: (query: string) => void;
  setSearchResults: (results: ExplorerState['searchResults']) => void;
  setFilterKind: (kind: NodeKind | 'all') => void;
  setFilterLayer: (layer: ArchitectureLayer | 'all') => void;
  setFocusHops: (hops: FocusHops) => void;
  toggleCircular: () => void;
  toggleSidebar: () => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  getSelectedNode: () => GraphNode | null;
}

export const useExplorerStore = create<ExplorerState>((set, get) => ({
  graph: null,
  loading: true,
  scanning: false,
  selectedNodeId: null,
  viewMode: 'graph',
  panelTab: 'inspector',
  searchQuery: '',
  searchResults: [],
  filterKind: 'all',
  filterLayer: 'all',
  focusHops: null,
  showCircular: true,
  sidebarOpen: true,
  theme: (typeof localStorage !== 'undefined'
    ? (localStorage.getItem('arch-atlas-theme') as Theme) ?? 'dark'
    : 'dark'),

  setGraph: (graph) => set({ graph, loading: false, scanning: false }),
  setLoading: (loading) => set({ loading }),
  setScanning: (scanning) => set({ scanning }),
  selectNode: (id) => set({ selectedNodeId: id }),
  setViewMode: (mode) => set({ viewMode: mode }),
  setPanelTab: (tab) => set({ panelTab: tab }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setSearchResults: (results) => set({ searchResults: results }),
  setFilterKind: (kind) => set({ filterKind: kind }),
  setFilterLayer: (layer) => set({ filterLayer: layer }),
  setFocusHops: (hops) => set({ focusHops: hops }),
  toggleCircular: () => set((s) => ({ showCircular: !s.showCircular })),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setTheme: (theme) => {
    localStorage.setItem('arch-atlas-theme', theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('arch-atlas-theme', next);
    set({ theme: next });
  },
  getSelectedNode: () => {
    const { graph, selectedNodeId } = get();
    if (!graph || !selectedNodeId) return null;
    return graph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  },
}));
