import { execFile, spawn } from 'child_process';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { promisify } from 'util';
import { assertNonCDrivePath } from './hostFs.js';

const execFileAsync = promisify(execFile);
const CONFIG_PATH = path.resolve(process.cwd(), 'backup-config.json');

export interface BackupConfig {
  backupDir: string | null;
  lastWifiBackupAt: number | null;
  lastUsbBackupAt: number | null;
  totalFilesBackedUp: number;
}

export async function loadBackupConfig(): Promise<BackupConfig> {
  try {
    const raw = await fsp.readFile(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<BackupConfig>;
    return {
      backupDir: parsed.backupDir || null,
      lastWifiBackupAt: parsed.lastWifiBackupAt || null,
      lastUsbBackupAt: parsed.lastUsbBackupAt || null,
      totalFilesBackedUp: parsed.totalFilesBackedUp || 0
    };
  } catch {
    return {
      backupDir: null,
      lastWifiBackupAt: null,
      lastUsbBackupAt: null,
      totalFilesBackedUp: 0
    };
  }
}

export async function saveBackupConfig(config: BackupConfig): Promise<void> {
  await fsp.writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
}

export async function setBackupDirectory(dirPath: string): Promise<BackupConfig> {
  const safePath = assertNonCDrivePath(dirPath);
  await fsp.mkdir(safePath, { recursive: true });
  const cfg = await loadBackupConfig();
  cfg.backupDir = safePath;
  await saveBackupConfig(cfg);
  return cfg;
}

export async function findExistingBackedUpFiles(
  backupDir: string,
  candidates: { name: string; size: number }[]
): Promise<Set<string>> {
  const safeDir = assertNonCDrivePath(backupDir);
  const wifiRoot = path.join(safeDir, 'iPhone-WiFi-Backup');
  const existing = new Set<string>();

  if (!fs.existsSync(wifiRoot)) return existing;

  // Walk WiFi backup subfolders to index filename+size for fast deduplication
  const indexMap = new Map<string, Set<number>>();
  async function walk(dir: string) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else {
        const stat = await fsp.stat(full);
        const sizes = indexMap.get(entry.name) || new Set<number>();
        sizes.add(stat.size);
        indexMap.set(entry.name, sizes);
      }
    }
  }
  await walk(wifiRoot);

  for (const c of candidates) {
    const sizes = indexMap.get(c.name);
    if (sizes && sizes.has(c.size)) {
      existing.add(`${c.name}:${c.size}`);
    }
  }
  return existing;
}

export interface UsbBackupStatus {
  toolsInstalled: boolean;
  connectedUdids: string[];
  isRunning: boolean;
  lastProgress: string;
}

let usbBackupRunning = false;
let lastUsbProgress = '';

async function resolveTool(toolName: string): Promise<string | null> {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    const { stdout } = await execFileAsync(cmd, [toolName]);
    const first = stdout.split(/\r?\n/).find((l) => l.trim().length > 0);
    return first ? first.trim() : null;
  } catch {
    return null;
  }
}

export async function getUsbBackupStatus(): Promise<UsbBackupStatus> {
  const ideviceId = await resolveTool('idevice_id');
  const ideviceBackup2 = await resolveTool('idevicebackup2');
  const toolsInstalled = Boolean(ideviceId && ideviceBackup2);

  let connectedUdids: string[] = [];
  if (ideviceId) {
    try {
      const { stdout } = await execFileAsync(ideviceId, ['-l']);
      connectedUdids = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    } catch {
      connectedUdids = [];
    }
  }

  return {
    toolsInstalled,
    connectedUdids,
    isRunning: usbBackupRunning,
    lastProgress: lastUsbProgress
  };
}

export async function startUsbBackup(
  backupDir: string,
  onProgress: (line: string) => void,
  onComplete: (ok: boolean, message: string) => void
): Promise<void> {
  if (usbBackupRunning) {
    throw new Error('A USB backup is already in progress');
  }
  const safeDir = assertNonCDrivePath(backupDir);
  const ideviceBackup2 = await resolveTool('idevicebackup2');
  if (!ideviceBackup2) {
    throw new Error('libimobiledevice (idevicebackup2) is not installed on this PC');
  }

  const dest = path.join(safeDir, 'iPhone-USB-Backup');
  await fsp.mkdir(dest, { recursive: true });

  usbBackupRunning = true;
  lastUsbProgress = 'Starting full iPhone USB backup...';
  onProgress(lastUsbProgress);

  const child = spawn(ideviceBackup2, ['backup', '--full', dest]);

  const handleChunk = (chunk: Buffer) => {
    const text = chunk.toString('utf8').trim();
    if (text) {
      lastUsbProgress = text.split(/\r?\n/).pop() || text;
      onProgress(lastUsbProgress);
    }
  };

  child.stdout.on('data', handleChunk);
  child.stderr.on('data', handleChunk);

  child.on('close', async (code) => {
    usbBackupRunning = false;
    if (code === 0) {
      const cfg = await loadBackupConfig();
      cfg.lastUsbBackupAt = Date.now();
      await saveBackupConfig(cfg);
      lastUsbProgress = 'Full USB backup completed';
      onComplete(true, lastUsbProgress);
    } else {
      lastUsbProgress = `USB backup exited with code ${code}`;
      onComplete(false, lastUsbProgress);
    }
  });

  child.on('error', (err) => {
    usbBackupRunning = false;
    lastUsbProgress = err.message;
    onComplete(false, err.message);
  });
}
