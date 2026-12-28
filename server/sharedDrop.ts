import fs from 'fs/promises';
import path from 'path';
import { DropEntry } from './types.js';

export const SHARED_DROP_ROOT = path.resolve(process.cwd(), 'shared-drop');

export async function ensureSharedDropRoot(): Promise<void> {
  await fs.mkdir(SHARED_DROP_ROOT, { recursive: true });
}

export function resolveSafeDropPath(relPath = ''): string {
  const cleaned = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const target = path.resolve(SHARED_DROP_ROOT, cleaned);
  if (target !== SHARED_DROP_ROOT && !target.startsWith(SHARED_DROP_ROOT + path.sep)) {
    throw new Error('Invalid path: outside shared drop directory');
  }
  return target;
}

export function toRelativeDropPath(absPath: string): string {
  const rel = path.relative(SHARED_DROP_ROOT, absPath);
  return rel.replace(/\\/g, '/');
}

export async function listDropEntries(relPath = ''): Promise<DropEntry[]> {
  await ensureSharedDropRoot();
  const dirPath = resolveSafeDropPath(relPath);
  const dirents = await fs.readdir(dirPath, { withFileTypes: true });

  const entries: DropEntry[] = await Promise.all(
    dirents.map(async (d) => {
      const full = path.join(dirPath, d.name);
      const stat = await fs.stat(full);
      const isDirectory = d.isDirectory();
      return {
        name: d.name,
        path: toRelativeDropPath(full),
        isDirectory,
        size: isDirectory ? 0 : stat.size,
        modifiedAt: stat.mtimeMs,
        extension: isDirectory ? '' : path.extname(d.name).toLowerCase()
      };
    })
  );

  // Folders first, then alphabetical (Windows File Explorer convention)
  return entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export async function createDropFolder(parentRelPath: string, folderName: string): Promise<DropEntry> {
  const safeName = folderName.trim().replace(/[<>:"/\\|?*]/g, '_');
  if (!safeName) throw new Error('Folder name cannot be empty');
  const target = resolveSafeDropPath(path.posix.join(parentRelPath, safeName));
  await fs.mkdir(target, { recursive: true });
  const stat = await fs.stat(target);
  return {
    name: safeName,
    path: toRelativeDropPath(target),
    isDirectory: true,
    size: 0,
    modifiedAt: stat.mtimeMs,
    extension: ''
  };
}

export async function deleteDropEntry(relPath: string): Promise<void> {
  if (!relPath || relPath === '/' || relPath === '.') {
    throw new Error('Cannot delete root shared drop folder');
  }
  const target = resolveSafeDropPath(relPath);
  await fs.rm(target, { recursive: true, force: true });
}

export async function renameDropEntry(relPath: string, newName: string): Promise<DropEntry> {
  const safeName = newName.trim().replace(/[<>:"/\\|?*]/g, '_');
  if (!safeName) throw new Error('New name cannot be empty');
  const target = resolveSafeDropPath(relPath);
  const parentDir = path.dirname(target);
  const dest = path.join(parentDir, safeName);
  if (dest !== SHARED_DROP_ROOT && !dest.startsWith(SHARED_DROP_ROOT + path.sep)) {
    throw new Error('Invalid destination path');
  }
  await fs.rename(target, dest);
  const stat = await fs.stat(dest);
  const isDirectory = stat.isDirectory();
  return {
    name: safeName,
    path: toRelativeDropPath(dest),
    isDirectory,
    size: isDirectory ? 0 : stat.size,
    modifiedAt: stat.mtimeMs,
    extension: isDirectory ? '' : path.extname(safeName).toLowerCase()
  };
}
