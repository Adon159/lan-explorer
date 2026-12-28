import { DeviceType } from '../types';

export function detectDeviceProfile(): { deviceType: DeviceType; os: string; defaultName: string } {
  const ua = navigator.userAgent || '';
  const isPhone = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry/i.test(ua);

  let os = 'Desktop';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const deviceType: DeviceType = isPhone ? 'phone' : 'desktop';
  const defaultName = deviceType === 'phone' ? `${os} Phone` : `${os} PC`;

  return { deviceType, os, defaultName };
}

export function getOrCreateDeviceId(): string {
  const key = 'lan_explorer_device_id';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `dev-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

export function getSavedDeviceName(fallback: string): string {
  return localStorage.getItem('lan_explorer_device_name') || fallback;
}

export function saveDeviceName(name: string): void {
  localStorage.setItem('lan_explorer_device_name', name);
}

export function getSavedAutoAccept(): boolean {
  return localStorage.getItem('lan_explorer_auto_accept') === 'true';
}

export function saveAutoAccept(val: boolean): void {
  localStorage.setItem('lan_explorer_auto_accept', String(val));
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatDate(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export interface DroppedFileItem {
  file: File;
  relativePath: string;
}

async function readAllDirectoryEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  const entries: FileSystemEntry[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    entries.push(...batch);
  }
  return entries;
}

async function traverseEntry(entry: FileSystemEntry, prefix: string): Promise<DroppedFileItem[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject);
    });
    const rel = prefix ? `${prefix}/${file.name}` : file.name;
    return [{ file, relativePath: rel }];
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const nextPrefix = prefix ? `${prefix}/${dirEntry.name}` : dirEntry.name;
    const results: DroppedFileItem[] = [];
    for (const child of children) {
      const nested = await traverseEntry(child, nextPrefix);
      results.push(...nested);
    }
    return results;
  }
  return [];
}

export async function extractDroppedFiles(dataTransfer: DataTransfer): Promise<DroppedFileItem[]> {
  const items = dataTransfer.items;
  if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === 'function') {
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry();
      if (entry) entries.push(entry);
    }
    if (entries.length > 0) {
      const collected: DroppedFileItem[] = [];
      for (const entry of entries) {
        const res = await traverseEntry(entry, '');
        collected.push(...res);
      }
      if (collected.length > 0) return collected;
    }
  }

  return Array.from(dataTransfer.files || []).map((file) => ({
    file,
    relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
  }));
}
