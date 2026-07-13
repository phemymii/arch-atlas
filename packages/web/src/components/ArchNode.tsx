import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { motion } from 'framer-motion';
import {
  Box, Layers, Navigation, Package, Image, Zap, GitBranch, Folder, AlertTriangle,
} from 'lucide-react';
import type { NodeKind } from '@arch-atlas/core';

export interface ArchNodeData {
  label: string;
  kind: NodeKind;
  path?: string;
  layer?: string;
  heat?: number;
  isCircular?: boolean;
  isDimmed?: boolean;
  isConnected?: boolean;
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

const KIND_CONFIG: Record<NodeKind, { icon: typeof Box; color: string; bg: string }> = {
  file: { icon: Box, color: '#6B7280', bg: 'rgba(107, 114, 128, 0.15)' },
  component: { icon: Box, color: '#8B5CF6', bg: 'rgba(139, 92, 246, 0.15)' },
  screen: { icon: Layers, color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.15)' },
  hook: { icon: Zap, color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.15)' },
  provider: { icon: GitBranch, color: '#10B981', bg: 'rgba(16, 185, 129, 0.15)' },
  context: { icon: GitBranch, color: '#10B981', bg: 'rgba(16, 185, 129, 0.12)' },
  package: { icon: Package, color: '#EC4899', bg: 'rgba(236, 72, 153, 0.15)' },
  asset: { icon: Image, color: '#F472B6', bg: 'rgba(244, 114, 182, 0.15)' },
  route: { icon: Navigation, color: '#06B6D4', bg: 'rgba(6, 182, 212, 0.15)' },
  navigator: { icon: Navigation, color: '#06B6D4', bg: 'rgba(6, 182, 212, 0.12)' },
  folder: { icon: Folder, color: '#71717A', bg: 'rgba(113, 113, 122, 0.15)' },
  layer: { icon: Layers, color: '#A78BFA', bg: 'rgba(167, 139, 250, 0.1)' },
};

function ArchNodeComponent({ data, selected }: NodeProps) {
  const nodeData = data as ArchNodeData;
  const config = KIND_CONFIG[nodeData.kind] ?? KIND_CONFIG.file;
  const Icon = config.icon;
  const isDimmed = nodeData.isDimmed ?? false;
  const isConnected = nodeData.isConnected ?? false;

  const borderColor = selected
    ? config.color
    : isConnected
      ? `${config.color}66`
      : 'transparent';

  return (
    <>
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{
          scale: 1,
          opacity: isDimmed ? 'var(--node-dimmed-opacity)' : 1,
        }}
        transition={{ duration: 0.2 }}
        style={{
          background: nodeData.kind === 'layer'
            ? 'transparent'
            : selected
              ? config.bg
              : 'var(--bg-elevated)',
          border: selected || isConnected ? `1.5px solid ${borderColor}` : '1.5px solid transparent',
          borderRadius: nodeData.kind === 'layer' ? 16 : 12,
          padding: nodeData.kind === 'layer' ? '12px 20px' : '10px 14px',
          minWidth: nodeData.kind === 'layer' ? 160 : 120,
          boxShadow: selected
            ? `0 0 24px ${config.color}35, var(--shadow-soft)`
            : isConnected
              ? `0 0 16px ${config.color}22, var(--shadow-soft)`
              : 'var(--shadow-soft)',
          cursor: 'pointer',
          position: 'relative',
          transition: 'opacity 0.2s, box-shadow 0.2s, border-color 0.2s, background 0.2s',
        }}
      >
        {nodeData.isCircular && (
          <AlertTriangle
            size={12}
            style={{ position: 'absolute', top: -6, right: -6, color: '#EF4444' }}
          />
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon size={14} style={{ color: config.color, flexShrink: 0 }} />
          <span style={{
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--text-primary)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: 140,
          }}>
            {nodeData.label}
          </span>
        </div>
        {nodeData.path && nodeData.kind !== 'layer' && (
          <div style={{
            fontSize: 10,
            color: 'var(--text-muted)',
            marginTop: 4,
            fontFamily: 'var(--font-mono)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            maxWidth: 140,
          }}>
            {nodeData.path}
          </div>
        )}
      </motion.div>
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
    </>
  );
}

export const ArchNode = memo(ArchNodeComponent);
ArchNode.displayName = 'ArchNode';

export const nodeTypes = { arch: ArchNode };
