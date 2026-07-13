import { useCallback, useMemo, useEffect } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  BackgroundVariant,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { nodeTypes } from './ArchNode';
import { GraphToolbar } from './GraphToolbar';
import { useExplorerStore } from '../store/explorer';
import { layoutGraph } from '../utils/layout';
import type { GraphEdge } from '@arch-atlas/core';

type EdgeRole = 'outgoing' | 'incoming' | 'none';

function getEdgeRole(edge: GraphEdge, selectedNodeId: string | null): EdgeRole {
  if (!selectedNodeId) return 'none';
  if (edge.source === selectedNodeId) return 'outgoing';
  if (edge.target === selectedNodeId) return 'incoming';
  return 'none';
}

function getEdgeStyle(role: EdgeRole, isCircular: boolean, showCircular: boolean, hasSelection: boolean) {
  if (isCircular && showCircular) {
    return {
      stroke: 'var(--danger)',
      strokeWidth: role !== 'none' ? 3 : 2,
      opacity: hasSelection && role === 'none' ? 0.25 : 1,
    };
  }

  if (role === 'outgoing') {
    return {
      stroke: 'var(--edge-outgoing)',
      strokeWidth: 2.5,
      opacity: 1,
    };
  }

  if (role === 'incoming') {
    return {
      stroke: 'var(--edge-incoming)',
      strokeWidth: 2.5,
      opacity: 1,
    };
  }

  if (!hasSelection) {
    return {
      stroke: 'var(--edge-default)',
      strokeWidth: 1,
      opacity: 1,
    };
  }

  return {
    stroke: 'var(--edge-dimmed)',
    strokeWidth: 1,
    opacity: 0.2,
  };
}

function collectNeighborhood(
  edges: GraphEdge[],
  startId: string,
  hops: number,
): Set<string> {
  const ids = new Set<string>([startId]);
  let frontier = new Set<string>([startId]);

  for (let hop = 0; hop < hops; hop++) {
    const next = new Set<string>();
    for (const edge of edges) {
      if (frontier.has(edge.source) && !ids.has(edge.target)) {
        next.add(edge.target);
      }
      if (frontier.has(edge.target) && !ids.has(edge.source)) {
        next.add(edge.source);
      }
    }
    for (const id of next) ids.add(id);
    frontier = next;
    if (frontier.size === 0) break;
  }

  return ids;
}

export function ArchitectureGraph() {
  const graph = useExplorerStore((s) => s.graph);
  const selectedNodeId = useExplorerStore((s) => s.selectedNodeId);
  const selectNode = useExplorerStore((s) => s.selectNode);
  const filterKind = useExplorerStore((s) => s.filterKind);
  const filterLayer = useExplorerStore((s) => s.filterLayer);
  const focusHops = useExplorerStore((s) => s.focusHops);
  const showCircular = useExplorerStore((s) => s.showCircular);

  const selectedNode = selectedNodeId
    ? graph?.nodes.find((n) => n.id === selectedNodeId) ?? null
    : null;

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const filteredGraph = useMemo(() => {
    if (!graph) return null;

    let filteredNodes = graph.nodes.filter((n) => {
      if (n.kind === 'layer') return true;
      if (filterKind !== 'all' && n.kind !== filterKind) return false;
      if (filterLayer !== 'all' && n.layer && n.layer !== filterLayer) return false;
      return true;
    });

    let nodeIds = new Set(filteredNodes.map((n) => n.id));
    let filteredEdges = graph.edges.filter(
      (e) => nodeIds.has(e.source) && nodeIds.has(e.target),
    );

    if (focusHops && selectedNodeId && nodeIds.has(selectedNodeId)) {
      const neighborhood = collectNeighborhood(filteredEdges, selectedNodeId, focusHops);
      filteredNodes = filteredNodes.filter((n) => neighborhood.has(n.id) || n.kind === 'layer');
      nodeIds = new Set(filteredNodes.map((n) => n.id));
      filteredEdges = filteredEdges.filter(
        (e) => nodeIds.has(e.source) && nodeIds.has(e.target),
      );
    }

    return { ...graph, nodes: filteredNodes, edges: filteredEdges };
  }, [graph, filterKind, filterLayer, focusHops, selectedNodeId]);

  const connectedNodeIds = useMemo(() => {
    if (!selectedNodeId || !filteredGraph) return new Set<string>();
    const ids = new Set<string>([selectedNodeId]);
    for (const edge of filteredGraph.edges) {
      if (edge.source === selectedNodeId) ids.add(edge.target);
      if (edge.target === selectedNodeId) ids.add(edge.source);
    }
    return ids;
  }, [selectedNodeId, filteredGraph]);

  useEffect(() => {
    if (!filteredGraph) return;

    const positioned = layoutGraph(filteredGraph.nodes, filteredGraph.edges);
    const hasSelection = !!selectedNodeId;

    setNodes(
      positioned.map((n) => {
        const isSelected = n.id === selectedNodeId;
        const isConnected = connectedNodeIds.has(n.id);
        const isDimmed = hasSelection && !isConnected && !focusHops;

        return {
          id: n.id,
          type: 'arch',
          position: n.position ?? { x: 0, y: 0 },
          zIndex: isSelected ? 10 : isConnected ? 5 : 0,
          data: {
            label: n.label,
            kind: n.kind,
            path: n.path,
            layer: n.layer,
            heat: n.heat,
            meta: n.meta,
            isDimmed,
            isConnected: isConnected && !isSelected,
            isCircular: filteredGraph.edges.some(
              (e) => e.isCircular && (e.source === n.id || e.target === n.id),
            ),
          },
          selected: isSelected,
        };
      }),
    );

    setEdges(
      filteredGraph.edges.map((e) => {
        const role = getEdgeRole(e, selectedNodeId);
        const isHighlighted = role !== 'none';
        const style = getEdgeStyle(role, !!e.isCircular, showCircular, hasSelection && !focusHops);

        return {
          id: e.id,
          source: e.source,
          target: e.target,
          animated: isHighlighted && role === 'outgoing',
          zIndex: isHighlighted ? 10 : 0,
          style,
          label: isHighlighted ? e.label : undefined,
          labelStyle: {
            fill: role === 'outgoing' ? 'var(--edge-outgoing)' : 'var(--edge-incoming)',
            fontSize: 10,
            fontWeight: 600,
          },
          labelBgStyle: {
            fill: 'var(--bg-secondary)',
            fillOpacity: 0.9,
          },
          labelBgPadding: [6, 4] as [number, number],
          labelBgBorderRadius: 4,
        };
      }),
    );
  }, [filteredGraph, selectedNodeId, showCircular, connectedNodeIds, focusHops, setNodes, setEdges]);

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => selectNode(node.id),
    [selectNode],
  );

  const onPaneClick = useCallback(() => selectNode(null), [selectNode]);

  if (!graph) return null;

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <GraphToolbar />

      {selectedNodeId && selectedNode && (
        <div style={{
          position: 'absolute',
          bottom: 16,
          left: 16,
          zIndex: 20,
          background: 'var(--bg-glass)',
          backdropFilter: 'blur(12px)',
          border: 'none',
          borderRadius: 'var(--radius-sm)',
          padding: '10px 14px',
          fontSize: 12,
          boxShadow: 'var(--shadow-soft)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
            {selectedNode.label}
          </div>
          <div style={{ display: 'flex', gap: 16 }}>
            <LegendItem color="var(--edge-outgoing)" label="Imports" />
            <LegendItem color="var(--edge-incoming)" label="Imported by" />
          </div>
        </div>
      )}

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.1}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--bg-dots)" />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeStrokeWidth={2}
          maskStrokeColor="var(--accent)"
          maskStrokeWidth={2}
          maskColor="var(--minimap-mask)"
          style={{
            width: 180,
            height: 120,
          }}
          nodeColor={(n) => {
            const kind = (n.data as { kind?: string })?.kind;
            const colors: Record<string, string> = {
              component: '#8B5CF6', screen: '#3B82F6', hook: '#F59E0B',
              package: '#EC4899', route: '#06B6D4', layer: '#A78BFA',
            };
            return colors[kind ?? ''] ?? '#374151';
          }}
        />
      </ReactFlow>
    </div>
  );
}

function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{
        width: 20,
        height: 3,
        borderRadius: 2,
        background: color,
      }} />
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
    </div>
  );
}
