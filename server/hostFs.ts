import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';

export interface HostDrive {
  name: string;
  path: string;
}

export interface HostFolderEntry {
  name: string;
  path: string;
}

export function assertNonCDrivePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (process.platform === 'win32') {
    const driveLetter = resolved.slice(0, 2).toUpperCase();
    if (driveLetter === 'C:') {
      throw new Error('C: drive is blocked for backups. Please choose another drive (e.g. D:\\).');
    }
    if (!/^[A-Z]:\\/.test(resolved)) {
      throw new Error('Invalid Windows drive path.');
    }
  }
  return resolved;
}

export async function listNonCDrives(): Promise<HostDrive[]> {
  if (process.platform !== 'win32') {
    return [{ name: 'Home', path: process.env.HOME || '/' }];
  }

  const drives: HostDrive[] = [];
  // Check D through Z (explicitly skipping C:)
  for (let code = 68; code <= 90; code++) {
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    try {
      await fsp.access(root, fs.constants.R_OK);
      drives.push({ name: `Local Disk (${letter}:)`, path: root });
    } catch {
      // Drive not mounted
    }
  }
  return drives;
}

const IGNORED_SYSTEM_DIRS = new Set([
  '$recycle.bin',
  'system volume information',
  '$windows.~bt',
  'recovery',
  'config.msi',
  'msocache'
]);

export async function listHostDirectories(dirPath: string): Promise<{
  currentPath: string;
  parentPath: string | null;
  folders: HostFolderEntry[];
}> {
  const safePath = assertNonCDrivePath(dirPath);
  const dirents = await fsp.readdir(safePath, { withFileTypes: true });

  const folders: HostFolderEntry[] = [];
  for (const d of dirents) {
    if (!d.isDirectory()) continue;
    if (IGNORED_SYSTEM_DIRS.has(d.name.toLowerCase())) continue;
    if (d.name.startsWith('.')) continue;
    folders.push({
      name: d.name,
      path: path.join(safePath, d.name)
    });
  }

  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const parsed = path.parse(safePath);
  const isDriveRoot = safePath.toLowerCase() === parsed.root.toLowerCase();
  const parentPath = isDriveRoot ? null : path.dirname(safePath);

  return { currentPath: safePath, parentPath, folders };
}

export async function createHostDirectory(parentPath: string, folderName: string): Promise<HostFolderEntry> {
  const safeParent = assertNonCDrivePath(parentPath);
  const cleaned = folderName.trim().replace(/[<>:"/\\|?*]/g, '_');
  if (!cleaned) throw new Error('Folder name cannot be empty');
  const fullPath = assertNonCDrivePath(path.join(safeParent, cleaned));
  await fsp.mkdir(fullPath, { recursive: true });
  return { name: cleaned, path: fullPath };
}
