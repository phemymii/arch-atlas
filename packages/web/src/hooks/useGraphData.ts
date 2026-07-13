import { useEffect } from 'react';
import { useExplorerStore } from '../store/explorer';
import type { ArchitectureGraph } from '@arch-atlas/core';

export function useGraphData() {
  const setGraph = useExplorerStore((s) => s.setGraph);
  const setLoading = useExplorerStore((s) => s.setLoading);
  const setScanning = useExplorerStore((s) => s.setScanning);

  useEffect(() => {
    let ws: WebSocket | null = null;

    async function fetchGraph() {
      setLoading(true);
      try {
        const res = await fetch('/api/graph');
        const data = await res.json() as ArchitectureGraph;
        setGraph(data);
      } catch (err) {
        console.error('Failed to fetch graph:', err);
        setLoading(false);
      }
    }

    fetchGraph();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type === 'scanning') {
        setScanning(true);
      } else if (message.type === 'graph-update') {
        setGraph(message.data);
      }
    };

    ws.onerror = () => {
      // WebSocket optional in dev
    };

    return () => ws?.close();
  }, [setGraph, setLoading, setScanning]);
}

export async function searchApi(query: string) {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
  return res.json();
}

export async function fetchFileDetail(fileId: string) {
  const id = fileId.startsWith('file:') ? fileId.slice(5) : fileId;
  const res = await fetch(`/api/file/${encodeURIComponent(id)}`);
  return res.json();
}

export async function fetchPackageDetail(name: string) {
  const res = await fetch(`/api/package/${encodeURIComponent(name)}`);
  return res.json();
}

export async function fetchImpactTree(fileId: string, depth = 3) {
  const id = fileId.startsWith('file:') ? fileId.slice(5) : fileId;
  const res = await fetch(`/api/impact/${encodeURIComponent(id)}?depth=${depth}`);
  return res.json();
}
