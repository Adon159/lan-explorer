import crypto from 'crypto';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import fsp from 'fs/promises';
import http from 'http';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  assertNonCDrivePath,
  createHostDirectory,
  listHostDirectories,
  listNonCDrives
} from './hostFs.js';
import {
  findExistingBackedUpFiles,
  getUsbBackupStatus,
  loadBackupConfig,
  saveBackupConfig,
  setBackupDirectory,
  startUsbBackup
} from './iphoneBackup.js';
import { generateQrDataUrl, getLanAddresses } from './network.js';
import {
  createDropFolder,
  deleteDropEntry,
  ensureSharedDropRoot,
  listDropEntries,
  renameDropEntry,
  resolveSafeDropPath
} from './sharedDrop.js';
import { DeviceInfo, DeviceType, TransferFileMeta, TransferOffer } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const TEMP_TRANSFERS_ROOT = path.resolve(process.cwd(), 'temp-transfers');

let activePin: string | null = process.env.LAN_PIN ? String(process.env.LAN_PIN).slice(0, 4) : null;

interface ClientSession {
  ws: WebSocket;
  device: DeviceInfo | null;
  authenticated: boolean;
}

interface StagedTransfer extends TransferOffer {
  dirPath: string;
  filePaths: string[];
  downloadedIndices: Set<number>;
}

const sessions = new Map<string, ClientSession>();
const stagedTransfers = new Map<string, StagedTransfer>();

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded || req.socket.remoteAddress || '';
  return raw.replace(/^::ffff:/, '') || '127.0.0.1';
}

function broadcastDevices(): void {
  const devices: DeviceInfo[] = [];
  for (const session of sessions.values()) {
    if (session.authenticated && session.device) {
      devices.push(session.device);
    }
  }
  const payload = JSON.stringify({ type: 'devices:update', devices });
  for (const session of sessions.values()) {
    if (session.authenticated && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(payload);
    }
  }
}

function broadcastDropUpdated(): void {
  const payload = JSON.stringify({ type: 'drop:updated', timestamp: Date.now() });
  for (const session of sessions.values()) {
    if (session.authenticated && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(payload);
    }
  }
}

function broadcastMessage(message: unknown): void {
  const payload = JSON.stringify(message);
  for (const session of sessions.values()) {
    if (session.authenticated && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(payload);
    }
  }
}

function sendToDevice(deviceId: string, message: unknown): boolean {
  for (const session of sessions.values()) {
    if (session.authenticated && session.device?.id === deviceId && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(JSON.stringify(message));
      return true;
    }
  }
  return false;
}

function requirePinMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!activePin) {
    next();
    return;
  }
  const provided = String(req.headers['x-lan-pin'] || req.query.pin || '');
  if (provided !== activePin) {
    res.status(401).json({ error: 'PIN required or invalid' });
    return;
  }
  next();
}

async function cleanupTransfer(transferId: string): Promise<void> {
  const transfer = stagedTransfers.get(transferId);
  if (!transfer) return;
  stagedTransfers.delete(transferId);
  try {
    await fsp.rm(transfer.dirPath, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
}

async function startServer(): Promise<void> {
  await ensureSharedDropRoot();
  await fsp.rm(TEMP_TRANSFERS_ROOT, { recursive: true, force: true });
  await fsp.mkdir(TEMP_TRANSFERS_ROOT, { recursive: true });

  const app = express();
  app.use(express.json());

  // Network & QR info (public so login/PIN screen knows if PIN is required)
  app.get('/api/info', async (req, res) => {
    const addresses = getLanAddresses();
    const primaryIp = addresses[0]?.address || 'localhost';
    const hostHeader = req.headers.host;
    const portPart = hostHeader && hostHeader.includes(':') ? hostHeader.split(':')[1] : String(PORT);
    const joinUrl = `http://${primaryIp}:${portPart}`;
    const qrDataUrl = await generateQrDataUrl(joinUrl);

    res.json({
      joinUrl,
      addresses: addresses.map((a) => ({ ...a, url: `http://${a.address}:${portPart}` })),
      qrDataUrl,
      pinRequired: Boolean(activePin)
    });
  });

  // Update optional 4-digit PIN
  app.post('/api/settings/pin', requirePinMiddleware, (req, res) => {
    const { pin } = req.body as { pin?: string | null };
    if (!pin) {
      activePin = null;
      res.json({ pinRequired: false });
      return;
    }
    const cleaned = String(pin).trim();
    if (!/^\d{4}$/.test(cleaned)) {
      res.status(400).json({ error: 'PIN must be exactly 4 digits' });
      return;
    }
    activePin = cleaned;
    res.json({ pinRequired: true });
  });

  // Shared Drop endpoints
  app.get('/api/drop', requirePinMiddleware, async (req, res) => {
    try {
      const relPath = String(req.query.path || '');
      const entries = await listDropEntries(relPath);
      res.json({ path: relPath, entries });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list directory' });
    }
  });

  app.post('/api/drop/folder', requirePinMiddleware, async (req, res) => {
    try {
      const { path: relPath = '', name } = req.body as { path?: string; name: string };
      const entry = await createDropFolder(relPath, name);
      broadcastDropUpdated();
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder' });
    }
  });

  const dropStorage = multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const baseRelPath = String(req.query.path || '');
        const reqWithMeta = req as Request & { _dropFileIndex?: number; _parsedRelPaths?: string[] };
        if (reqWithMeta._dropFileIndex === undefined) {
          reqWithMeta._dropFileIndex = 0;
          try {
            const rawPaths = req.body?.relativePaths;
            reqWithMeta._parsedRelPaths = typeof rawPaths === 'string' ? JSON.parse(rawPaths) : [];
          } catch {
            reqWithMeta._parsedRelPaths = [];
          }
        }
        const idx = reqWithMeta._dropFileIndex++;
        const relEntry = reqWithMeta._parsedRelPaths?.[idx] || '';
        const cleanedRel = relEntry.replace(/\\/g, '/').replace(/^\/+/, '');
        const subDir = cleanedRel.includes('/') ? path.posix.dirname(cleanedRel) : '';
        const combinedRel = subDir && subDir !== '.' ? path.posix.join(baseRelPath, subDir) : baseRelPath;
        const dest = resolveSafeDropPath(combinedRel);
        fs.mkdirSync(dest, { recursive: true });
        cb(null, dest);
      } catch (err) {
        cb(err instanceof Error ? err : new Error('Invalid destination'), '');
      }
    },
    filename: (_req, file, cb) => {
      const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const safe = path.basename(original).replace(/[<>:"/\\|?*]/g, '_');
      cb(null, safe || `file-${Date.now()}`);
    }
  });
  const dropUpload = multer({ storage: dropStorage });

  app.post('/api/drop/upload', requirePinMiddleware, (req, res) => {
    dropUpload.array('files')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed' });
        return;
      }
      broadcastDropUpdated();
      res.json({ ok: true });
    });
  });

  app.get('/api/drop/download', requirePinMiddleware, (req, res) => {
    try {
      const relPath = String(req.query.path || '');
      const absPath = resolveSafeDropPath(relPath);
      if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      res.download(absPath, path.basename(absPath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Download failed' });
    }
  });

  app.patch('/api/drop/rename', requirePinMiddleware, async (req, res) => {
    try {
      const { path: relPath, newName } = req.body as { path: string; newName: string };
      const entry = await renameDropEntry(relPath, newName);
      broadcastDropUpdated();
      res.json({ entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rename failed' });
    }
  });

  app.delete('/api/drop', requirePinMiddleware, async (req, res) => {
    try {
      const relPath = String(req.query.path || '');
      await deleteDropEntry(relPath);
      broadcastDropUpdated();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed' });
    }
  });

  // Host Non-C Drive Folder Browser endpoints
  app.get('/api/host-fs/drives', requirePinMiddleware, async (_req, res) => {
    try {
      const drives = await listNonCDrives();
      res.json({ drives });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list drives' });
    }
  });

  app.get('/api/host-fs/list', requirePinMiddleware, async (req, res) => {
    try {
      const dirPath = String(req.query.path || '');
      if (!dirPath) {
        const drives = await listNonCDrives();
        res.json({ currentPath: '', parentPath: null, folders: drives });
        return;
      }
      const result = await listHostDirectories(dirPath);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list directory' });
    }
  });

  app.post('/api/host-fs/folder', requirePinMiddleware, async (req, res) => {
    try {
      const { path: parentPath, name } = req.body as { path: string; name: string };
      const folder = await createHostDirectory(parentPath, name);
      res.json({ folder });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder' });
    }
  });

  // iPhone Backup endpoints
  app.get('/api/backup/config', requirePinMiddleware, async (_req, res) => {
    const [config, usbStatus] = await Promise.all([loadBackupConfig(), getUsbBackupStatus()]);
    res.json({ config, usbStatus });
  });

  app.post('/api/backup/config', requirePinMiddleware, async (req, res) => {
    try {
      const { backupDir } = req.body as { backupDir: string };
      const config = await setBackupDirectory(backupDir);
      broadcastMessage({ type: 'backup:config', config });
      res.json({ config });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid backup folder' });
    }
  });

  app.post('/api/backup/check-existing', requirePinMiddleware, async (req, res) => {
    try {
      const cfg = await loadBackupConfig();
      if (!cfg.backupDir) {
        res.status(400).json({ error: 'No backup folder selected yet' });
        return;
      }
      const { files } = req.body as { files: { name: string; size: number }[] };
      const existing = await findExistingBackedUpFiles(cfg.backupDir, files || []);
      res.json({ existingKeys: Array.from(existing) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to check existing files' });
    }
  });

  const backupUploadStorage = multer.diskStorage({
    destination: async (_req, _file, cb) => {
      try {
        const cfg = await loadBackupConfig();
        if (!cfg.backupDir) {
          cb(new Error('No backup folder selected on host PC'), '');
          return;
        }
        const safeBase = assertNonCDrivePath(cfg.backupDir);
        const dateFolder = new Date().toISOString().slice(0, 10);
        const dest = path.join(safeBase, 'iPhone-WiFi-Backup', dateFolder);
        await fsp.mkdir(dest, { recursive: true });
        cb(null, dest);
      } catch (err) {
        cb(err instanceof Error ? err : new Error('Invalid backup destination'), '');
      }
    },
    filename: (_req, file, cb) => {
      const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const safe = path.basename(original).replace(/[<>:"/\\|?*]/g, '_');
      cb(null, safe || `iphone-file-${Date.now()}`);
    }
  });
  const backupUpload = multer({ storage: backupUploadStorage });

  app.post('/api/backup/wifi-upload', requirePinMiddleware, backupUpload.array('files'), async (req, res) => {
    const uploaded = (req.files as Express.Multer.File[]) || [];
    const cfg = await loadBackupConfig();
    cfg.lastWifiBackupAt = Date.now();
    cfg.totalFilesBackedUp = (cfg.totalFilesBackedUp || 0) + uploaded.length;
    await saveBackupConfig(cfg);
    broadcastMessage({ type: 'backup:config', config: cfg });
    res.json({ ok: true, count: uploaded.length, config: cfg });
  });

  app.post('/api/backup/usb-start', requirePinMiddleware, async (_req, res) => {
    try {
      const cfg = await loadBackupConfig();
      if (!cfg.backupDir) {
        res.status(400).json({ error: 'Please choose a non-C backup folder first' });
        return;
      }
      void startUsbBackup(
        cfg.backupDir,
        (line) => broadcastMessage({ type: 'backup:usb-progress', line }),
        (ok, message) => broadcastMessage({ type: 'backup:usb-done', ok, message })
      );
      res.json({ started: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start USB backup' });
    }
  });

  // Direct Push Transfer endpoints
  const transferStorage = multer.diskStorage({
    destination: (req, _file, cb) => {
      const transferId = (req as Request & { transferId?: string }).transferId || crypto.randomUUID();
      (req as Request & { transferId?: string }).transferId = transferId;
      const dir = path.join(TEMP_TRANSFERS_ROOT, transferId);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const safe = path.basename(original).replace(/[<>:"/\\|?*]/g, '_');
      cb(null, `${Date.now()}-${safe || 'file'}`);
    }
  });
  const transferUpload = multer({ storage: transferStorage });

  app.post('/api/transfers/upload', requirePinMiddleware, transferUpload.array('files'), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    const { toId, fromId, fromName } = req.body as { toId?: string; fromId?: string; fromName?: string };
    const transferId = (req as Request & { transferId?: string }).transferId;

    if (!transferId || !toId || !fromId || files.length === 0) {
      if (transferId) {
        await fsp.rm(path.join(TEMP_TRANSFERS_ROOT, transferId), { recursive: true, force: true });
      }
      res.status(400).json({ error: 'Missing target device or files' });
      return;
    }

    const metaFiles: TransferFileMeta[] = files.map((f, idx) => ({
      index: idx,
      name: Buffer.from(f.originalname, 'latin1').toString('utf8'),
      size: f.size,
      mime: f.mimetype || 'application/octet-stream'
    }));

    const offer: StagedTransfer = {
      transferId,
      fromId,
      fromName: fromName || 'Unknown Device',
      toId,
      files: metaFiles,
      totalSize: metaFiles.reduce((acc, f) => acc + f.size, 0),
      createdAt: Date.now(),
      dirPath: path.join(TEMP_TRANSFERS_ROOT, transferId),
      filePaths: files.map((f) => f.path),
      downloadedIndices: new Set<number>()
    };

    stagedTransfers.set(transferId, offer);

    // Expire unaccepted/undownloaded staged transfers after 30 minutes
    setTimeout(() => {
      void cleanupTransfer(transferId);
    }, 30 * 60 * 1000);

    const delivered = sendToDevice(toId, {
      type: 'transfer:offer',
      offer: {
        transferId: offer.transferId,
        fromId: offer.fromId,
        fromName: offer.fromName,
        toId: offer.toId,
        files: offer.files,
        totalSize: offer.totalSize,
        createdAt: offer.createdAt
      }
    });

    if (!delivered) {
      await cleanupTransfer(transferId);
      res.status(404).json({ error: 'Target device is no longer connected' });
      return;
    }

    res.json({ transferId, files: metaFiles });
  });

  app.get('/api/transfers/:transferId/file/:index', requirePinMiddleware, (req, res) => {
    const transferId = String(req.params.transferId);
    const idx = Number(req.params.index);
    const transfer = stagedTransfers.get(transferId);
    if (!transfer || Number.isNaN(idx) || !transfer.filePaths[idx]) {
      res.status(404).json({ error: 'Transfer file not found or expired' });
      return;
    }

    const filePath = transfer.filePaths[idx];
    const fileName = transfer.files[idx].name;
    res.download(filePath, fileName, (err) => {
      if (!err) {
        transfer.downloadedIndices.add(idx);
        if (transfer.downloadedIndices.size >= transfer.filePaths.length) {
          sendToDevice(transfer.fromId, { type: 'transfer:completed', transferId });
          void cleanupTransfer(transferId);
        }
      }
    });
  });

  // Serve built frontend in production
  const clientDist = path.resolve(__dirname, '../client');
  const devClientDist = path.resolve(process.cwd(), 'dist/client');
  const staticDir = fs.existsSync(clientDist) ? clientDist : fs.existsSync(devClientDist) ? devClientDist : null;

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const sessionId = crypto.randomUUID();
    const ip = getClientIp(req);
    sessions.set(sessionId, { ws, device: null, authenticated: !activePin });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type: string;
          pin?: string;
          device?: { id: string; name: string; deviceType: DeviceType; os: string; autoAccept: boolean };
          name?: string;
          autoAccept?: boolean;
          transferId?: string;
        };

        const session = sessions.get(sessionId);
        if (!session) return;

        if (msg.type === 'register' && msg.device) {
          if (activePin && msg.pin !== activePin) {
            ws.send(JSON.stringify({ type: 'auth:required', error: msg.pin ? 'Incorrect PIN' : undefined }));
            return;
          }
          session.authenticated = true;
          session.device = {
            id: msg.device.id,
            name: msg.device.name.trim() || `Device (${ip})`,
            deviceType: msg.device.deviceType === 'phone' ? 'phone' : 'desktop',
            os: msg.device.os || 'Unknown OS',
            ip,
            autoAccept: Boolean(msg.device.autoAccept),
            connectedAt: Date.now()
          };
          ws.send(JSON.stringify({ type: 'auth:ok', device: session.device }));
          broadcastDevices();
          return;
        }

        if (!session.authenticated || !session.device) {
          ws.send(JSON.stringify({ type: 'auth:required' }));
          return;
        }

        if (msg.type === 'device:update') {
          if (typeof msg.name === 'string' && msg.name.trim()) {
            session.device.name = msg.name.trim().slice(0, 40);
          }
          if (typeof msg.autoAccept === 'boolean') {
            session.device.autoAccept = msg.autoAccept;
          }
          broadcastDevices();
          return;
        }

        if (msg.type === 'transfer:accept' && msg.transferId) {
          const transfer = stagedTransfers.get(msg.transferId);
          if (transfer) {
            sendToDevice(transfer.fromId, { type: 'transfer:accepted', transferId: msg.transferId });
          }
          return;
        }

        if (msg.type === 'transfer:decline' && msg.transferId) {
          const transfer = stagedTransfers.get(msg.transferId);
          if (transfer) {
            sendToDevice(transfer.fromId, { type: 'transfer:declined', transferId: msg.transferId });
            void cleanupTransfer(msg.transferId);
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', () => {
      sessions.delete(sessionId);
      broadcastDevices();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    const addrs = getLanAddresses();
    console.log('\n  LAN Explorer is running:');
    console.log(`  Local:   http://localhost:${PORT}`);
    for (const addr of addrs) {
      console.log(`  Network: http://${addr.address}:${PORT}  (${addr.name})`);
    }
    console.log('');
  });
}

void startServer();
