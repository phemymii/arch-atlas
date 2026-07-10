import path from 'node:path';
import type { AssetInfo, AssetType, FileAnalysis } from '../types.js';
import { toFileId } from '../parser.js';

const ASSET_EXTENSIONS: Record<string, AssetType> = {
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image',
  '.svg': 'svg',
  '.ttf': 'font', '.otf': 'font', '.woff': 'font', '.woff2': 'font',
  '.mp4': 'video', '.mov': 'video', '.webm': 'video',
  '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio',
  '.lottie': 'lottie',
};

export function analyzeAssets(assetPaths: string[], files: FileAnalysis[]): AssetInfo[] {
  const assetMap = new Map<string, AssetInfo>();

  for (const assetPath of assetPaths) {
    const ext = path.extname(assetPath).toLowerCase();
    const type = ASSET_EXTENSIONS[ext] ?? (ext === '.json' && assetPath.includes('lottie') ? 'lottie' : 'other');

    assetMap.set(assetPath, {
      id: `asset:${assetPath}`,
      path: assetPath,
      type,
      usedBy: [],
    });
  }

  // Find asset references in imports
  for (const file of files) {
    for (const imp of file.imports) {
      if (imp.resolvedPath && assetMap.has(imp.resolvedPath)) {
        assetMap.get(imp.resolvedPath)!.usedBy.push(file.id);
      }

      // Check for asset path strings in source
      const basename = path.basename(imp.source);
      for (const [assetPath, asset] of assetMap) {
        if (assetPath.includes(basename) || imp.source.includes(path.basename(assetPath, path.extname(assetPath)))) {
          if (!asset.usedBy.includes(file.id)) {
            asset.usedBy.push(file.id);
          }
        }
      }
    }
  }

  return [...assetMap.values()];
}

export function getAssetType(filePath: string): AssetType {
  const ext = path.extname(filePath).toLowerCase();
  return ASSET_EXTENSIONS[ext] ?? 'other';
}
