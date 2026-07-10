import type { GraphNode, GraphEdge } from '@arch-atlas/core';

const LAYER_Y: Record<string, number> = {
  navigation: 0,
  presentation: 200,
  business: 400,
  state: 600,
  networking: 800,
  storage: 1000,
  utilities: 1200,
  assets: 1400,
  unknown: 1600,
};

export function layoutGraph(
  nodes: GraphNode[],
  _edges: GraphEdge[],
): GraphNode[] {
  const layers = nodes.filter((n) => n.kind === 'layer');
  const fileNodes = nodes.filter((n) => n.kind !== 'layer' && n.kind !== 'package');
  const packageNodes = nodes.filter((n) => n.kind === 'package');

  const layerGroups = new Map<string, GraphNode[]>();
  for (const node of fileNodes) {
    const layer = node.layer ?? 'unknown';
    if (!layerGroups.has(layer)) layerGroups.set(layer, []);
    layerGroups.get(layer)!.push(node);
  }

  const positioned: GraphNode[] = [];

  // Position layer labels
  for (const layer of layers) {
    const layerKey = layer.layer ?? 'unknown';
    positioned.push({
      ...layer,
      position: { x: -200, y: LAYER_Y[layerKey] ?? 0 },
    });
  }

  // Position nodes in grid within layers
  for (const [layer, group] of layerGroups) {
    const y = LAYER_Y[layer] ?? 0;
    const cols = Math.ceil(Math.sqrt(group.length));
    group.forEach((node, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      positioned.push({
        ...node,
        position: node.position ?? {
          x: col * 200 + 50,
          y: y + row * 100,
        },
      });
    });
  }

  // Packages on the right
  packageNodes.forEach((node, i) => {
    positioned.push({
      ...node,
      position: { x: 1200, y: i * 80 },
    });
  });

  return positioned;
}
