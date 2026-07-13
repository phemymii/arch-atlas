export async function openFileInEditor(filePath: string): Promise<{ ok: boolean; error?: string; editor?: string }> {
  try {
    const res = await fetch('/api/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath }),
    });
    const data = await res.json() as { ok: boolean; error?: string; editor?: string };
    if (!res.ok || !data.ok) {
      const message = data.error ?? `Open failed (${res.status})`;
      window.alert(message);
      return { ok: false, error: message };
    }
    return data;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to open';
    window.alert(message);
    return { ok: false, error: message };
  }
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportGraphPng(filename: string): Promise<void> {
  const el = document.querySelector('.react-flow__viewport') as HTMLElement | null;
  if (!el) throw new Error('Graph not ready');

  // Prefer html-to-image when available; fallback to SVG snapshot via foreignObject is heavy —
  // use canvas draw from serialized SVG of the viewport bounds.
  const { toPng } = await import('html-to-image');
  const dataUrl = await toPng(el, {
    backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim() || '#0a0a0f',
    pixelRatio: 2,
    filter: (node) => {
      if (!(node instanceof HTMLElement)) return true;
      return !node.classList?.contains('react-flow__controls')
        && !node.classList?.contains('react-flow__minimap')
        && !node.classList?.contains('react-flow__panel');
    },
  });

  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}
