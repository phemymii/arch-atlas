import { create } from 'zustand';
import type { ArchitectureGraph, GraphNode, NodeKind } from '@arch-atlas/core';

export type ViewMode = 'graph' | 'navigation' | 'packages' | 'dead-code' | 'folders';
export type PanelTab = 'inspector' | 'dependencies' | 'hooks' | 'contexts';
export type Theme = 'dark' | 'light';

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
