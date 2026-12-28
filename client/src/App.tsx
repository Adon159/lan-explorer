import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Download,
  FolderOpen,
  FolderPlus,
  HardDrive,
  HardDriveDownload,
  History,
  LayoutGrid,
  List,
  Lock,
  LockOpen,
  Monitor,
  Moon,
  PanelRight,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  Usb,
  Wifi,
  Zap
} from 'lucide-react';
import { DeviceIllustration } from './components/DeviceIllustration';
import { FileTypeIcon } from './components/FileTypeIcon';
import { FolderBrowserModal } from './components/FolderBrowserModal';
import {
  IncomingOfferToast,
  PinPromptGate,
  PinSettingsModal,
  QrModal
} from './components/Modals';
import {
  BackupConfig,
  DeviceInfo,
  DropEntry,
  LanInfo,
  TransferHistoryItem,
  TransferOffer,
  UsbBackupStatus
} from './types';
import {
  detectDeviceProfile,
  DroppedFileItem,
  extractDroppedFiles,
  formatBytes,
  formatDate,
  getOrCreateDeviceId,
  getSavedAutoAccept,
  getSavedDeviceName,
  saveAutoAccept,
  saveDeviceName
} from './utils/device';

type NavSection = 'network' | 'drop' | 'backup' | 'transfers';
type ViewMode = 'grid' | 'details';

export const App: React.FC = () => {
  const profile = useMemo(() => detectDeviceProfile(), []);
  const deviceId = useMemo(() => getOrCreateDeviceId(), []);

  const [deviceName, setDeviceName] = useState(() => getSavedDeviceName(profile.defaultName));
  const [editingSelfName, setEditingSelfName] = useState(false);
  const [selfNameDraft, setSelfNameDraft] = useState(deviceName);
  const [autoAccept, setAutoAccept] = useState(() => getSavedAutoAccept());

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('lan_explorer_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [section, setSection] = useState<NavSection>('network');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [showDetailsPane, setShowDetailsPane] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [authPin, setAuthPin] = useState<string>(() => sessionStorage.getItem('lan_explorer_pin') || '');
  const [needsPinPrompt, setNeedsPinPrompt] = useState(false);
  const [pinError, setPinError] = useState<string | undefined>(undefined);

  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [dragTargetDeviceId, setDragTargetDeviceId] = useState<string | null>(null);

  const [dropPath, setDropPath] = useState('');
  const [dropEntries, setDropEntries] = useState<DropEntry[]>([]);
  const [selectedDropPath, setSelectedDropPath] = useState<string | null>(null);
  const [isDropDragging, setIsDropDragging] = useState(false);
  const [dropLoading, setDropLoading] = useState(false);
  const [dropUploadProgress, setDropUploadProgress] = useState<{
    active: boolean;
    percent: number;
    loaded: number;
    total: number;
    label: string;
  }>({ active: false, percent: 0, loaded: 0, total: 0, label: '' });

  const [backupConfig, setBackupConfig] = useState<BackupConfig>({
    backupDir: null,
    lastWifiBackupAt: null,
    lastUsbBackupAt: null,
    totalFilesBackedUp: 0
  });
  const [usbStatus, setUsbStatus] = useState<UsbBackupStatus>({
    toolsInstalled: false,
    connectedUdids: [],
    isRunning: false,
    lastProgress: ''
  });
  const [wifiBackupProgress, setWifiBackupProgress] = useState<{
    active: boolean;
    percent: number;
    statusText: string;
  }>({ active: false, percent: 0, statusText: '' });
  const [showFolderPicker, setShowFolderPicker] = useState(false);

  const [incomingOffers, setIncomingOffers] = useState<TransferOffer[]>([]);
  const [transfers, setTransfers] = useState<TransferHistoryItem[]>([]);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Ready');

  const wsRef = useRef<WebSocket | null>(null);
  const sendFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadDropInputRef = useRef<HTMLInputElement | null>(null);
  const uploadFolderInputRef = useRef<HTMLInputElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const dropDragDepthRef = useRef(0);
  const dropPathRef = useRef(dropPath);
  const pendingSendTargetRef = useRef<DeviceInfo | null>(null);
  const autoAcceptRef = useRef(autoAccept);
  const authPinRef = useRef(authPin);

  useEffect(() => {
    dropPathRef.current = dropPath;
  }, [dropPath]);

  useEffect(() => {
    autoAcceptRef.current = autoAccept;
  }, [autoAccept]);

  useEffect(() => {
    authPinRef.current = authPin;
  }, [authPin]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('lan_explorer_theme', theme);
  }, [theme]);

  const pinHeaders = useCallback((): Record<string, string> => {
    return authPinRef.current ? { 'x-lan-pin': authPinRef.current } : {};
  }, []);

  const fetchLanInfo = useCallback(async () => {
    try {
      const res = await fetch('/api/info');
      if (res.ok) {
        const data = (await res.json()) as LanInfo;
        setLanInfo(data);
        setPinRequired(data.pinRequired);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const fetchDropEntries = useCallback(
    async (targetPath: string) => {
      setDropLoading(true);
      try {
        const res = await fetch(`/api/drop?path=${encodeURIComponent(targetPath)}`, {
          headers: pinHeaders()
        });
        if (res.ok) {
          const data = (await res.json()) as { path: string; entries: DropEntry[] };
          setDropEntries(data.entries);
          setSelectedDropPath(null);
        }
      } finally {
        setDropLoading(false);
      }
    },
    [pinHeaders]
  );

  const fetchBackupConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/backup/config', { headers: pinHeaders() });
      if (res.ok) {
        const data = (await res.json()) as {
          config: BackupConfig;
          usbStatus: UsbBackupStatus;
        };
        setBackupConfig(data.config);
        setUsbStatus(data.usbStatus);
      }
    } catch {
      // Ignore transient errors
    }
  }, [pinHeaders]);

  const triggerDownload = useCallback((url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const acceptOffer = useCallback(
    (offer: TransferOffer) => {
      wsRef.current?.send(JSON.stringify({ type: 'transfer:accept', transferId: offer.transferId }));
      setIncomingOffers((prev) => prev.filter((o) => o.transferId !== offer.transferId));

      setTransfers((prev) => [
        {
          id: offer.transferId,
          direction: 'received',
          peerName: offer.fromName,
          files: offer.files,
          totalSize: offer.totalSize,
          status: 'completed',
          progress: 100,
          timestamp: Date.now()
        },
        ...prev
      ]);

      offer.files.forEach((f, idx) => {
        setTimeout(() => {
          const pinParam = authPinRef.current ? `?pin=${encodeURIComponent(authPinRef.current)}` : '';
          triggerDownload(`/api/transfers/${offer.transferId}/file/${f.index}${pinParam}`, f.name);
        }, idx * 250);
      });
      setStatusMessage(`Saved ${offer.files.length} file(s) from ${offer.fromName}`);
    },
    [triggerDownload]
  );

  const declineOffer = useCallback((offer: TransferOffer) => {
    wsRef.current?.send(JSON.stringify({ type: 'transfer:decline', transferId: offer.transferId }));
    setIncomingOffers((prev) => prev.filter((o) => o.transferId !== offer.transferId));
    setTransfers((prev) => [
      {
        id: offer.transferId,
        direction: 'received',
        peerName: offer.fromName,
        files: offer.files,
        totalSize: offer.totalSize,
        status: 'declined',
        progress: 0,
        timestamp: Date.now()
      },
      ...prev
    ]);
  }, []);

  // WebSocket connection
  const connectWs = useCallback(
    (pinOverride?: string) => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'register',
            pin: pinOverride ?? authPinRef.current,
            device: {
              id: deviceId,
              name: deviceName,
              deviceType: profile.deviceType,
              os: profile.os,
              autoAccept: autoAcceptRef.current
            }
          })
        );
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          error?: string;
          devices?: DeviceInfo[];
          offer?: TransferOffer;
          transferId?: string;
          config?: BackupConfig;
          line?: string;
          ok?: boolean;
          message?: string;
        };

        if (msg.type === 'auth:required') {
          setNeedsPinPrompt(true);
          setPinError(msg.error);
          return;
        }

        if (msg.type === 'auth:ok') {
          setNeedsPinPrompt(false);
          setPinError(undefined);
          void fetchDropEntries(dropPathRef.current);
          void fetchBackupConfig();
          return;
        }

        if (msg.type === 'devices:update' && msg.devices) {
          setDevices(msg.devices);
          return;
        }

        if (msg.type === 'drop:updated') {
          void fetchDropEntries(dropPathRef.current);
          return;
        }

        if (msg.type === 'transfer:offer' && msg.offer) {
          if (autoAcceptRef.current) {
            acceptOffer(msg.offer);
          } else {
            setIncomingOffers((prev) => [...prev, msg.offer!]);
          }
          return;
        }

        if (msg.type === 'transfer:accepted' && msg.transferId) {
          setTransfers((prev) =>
            prev.map((t) => (t.id === msg.transferId ? { ...t, status: 'accepted' } : t))
          );
          return;
        }

        if (msg.type === 'transfer:declined' && msg.transferId) {
          setTransfers((prev) =>
            prev.map((t) => (t.id === msg.transferId ? { ...t, status: 'declined' } : t))
          );
          setStatusMessage('Transfer was declined by recipient');
          return;
        }

        if (msg.type === 'transfer:completed' && msg.transferId) {
          setTransfers((prev) =>
            prev.map((t) =>
              t.id === msg.transferId ? { ...t, status: 'completed', progress: 100 } : t
            )
          );
          setStatusMessage('Transfer completed');
          return;
        }

        if (msg.type === 'backup:config' && msg.config) {
          setBackupConfig(msg.config);
          return;
        }

        if (msg.type === 'backup:usb-progress' && msg.line) {
          setUsbStatus((prev) => ({ ...prev, isRunning: true, lastProgress: msg.line! }));
          return;
        }

        if (msg.type === 'backup:usb-done') {
          setUsbStatus((prev) => ({
            ...prev,
            isRunning: false,
            lastProgress: msg.message || 'USB backup finished'
          }));
          void fetchBackupConfig();
          setStatusMessage(msg.message || 'iPhone USB backup finished');
        }
      };

      ws.onclose = () => {
        setTimeout(() => {
          if (wsRef.current === ws) {
            connectWs();
          }
        }, 2000);
      };
    },
    [acceptOffer, deviceId, deviceName, fetchDropEntries, profile.deviceType, profile.os]
  );

  useEffect(() => {
    void fetchLanInfo();
    connectWs();
    return () => {
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    };
  }, [connectWs, fetchLanInfo]);

  useEffect(() => {
    if (!needsPinPrompt && section === 'drop') {
      void fetchDropEntries(dropPath);
    }
    if (!needsPinPrompt && section === 'backup') {
      void fetchBackupConfig();
    }
  }, [dropPath, fetchBackupConfig, fetchDropEntries, needsPinPrompt, section]);

  const handleSaveSelfName = () => {
    const cleaned = selfNameDraft.trim().slice(0, 40) || profile.defaultName;
    setDeviceName(cleaned);
    setSelfNameDraft(cleaned);
    saveDeviceName(cleaned);
    setEditingSelfName(false);
    wsRef.current?.send(JSON.stringify({ type: 'device:update', name: cleaned }));
  };

  const handleToggleAutoAccept = () => {
    const next = !autoAccept;
    setAutoAccept(next);
    saveAutoAccept(next);
    wsRef.current?.send(JSON.stringify({ type: 'device:update', autoAccept: next }));
    setStatusMessage(next ? 'Auto-accept enabled for incoming files' : 'Auto-accept disabled');
  };

  const handleSendFilesToDevice = async (target: DeviceInfo, fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const tempId = `up-${Date.now()}`;
    const totalSize = files.reduce((acc, f) => acc + f.size, 0);
    const metaFiles = files.map((f, idx) => ({
      index: idx,
      name: f.name,
      size: f.size,
      mime: f.type || 'application/octet-stream'
    }));

    setTransfers((prev) => [
      {
        id: tempId,
        direction: 'sent',
        peerName: target.name,
        files: metaFiles,
        totalSize,
        status: 'uploading',
        progress: 0,
        timestamp: Date.now()
      },
      ...prev
    ]);
    setStatusMessage(`Sending ${files.length} file(s) to ${target.name}...`);

    const formData = new FormData();
    formData.append('toId', target.id);
    formData.append('fromId', deviceId);
    formData.append('fromName', deviceName);
    files.forEach((f) => formData.append('files', f));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/transfers/upload');
    if (authPinRef.current) {
      xhr.setRequestHeader('x-lan-pin', authPinRef.current);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100);
        setTransfers((prev) => prev.map((t) => (t.id === tempId ? { ...t, progress: pct } : t)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const resp = JSON.parse(xhr.responseText) as { transferId: string };
        setTransfers((prev) =>
          prev.map((t) =>
            t.id === tempId ? { ...t, id: resp.transferId, status: 'pending', progress: 100 } : t
          )
        );
        setStatusMessage(`Waiting for ${target.name} to accept...`);
      } else {
        setTransfers((prev) => prev.filter((t) => t.id !== tempId));
        setStatusMessage(`Failed to send files to ${target.name}`);
      }
    };

    xhr.onerror = () => {
      setTransfers((prev) => prev.filter((t) => t.id !== tempId));
      setStatusMessage('Network error during upload');
    };

    xhr.send(formData);
  };

  const handleUploadToDrop = (input: FileList | File[] | DroppedFileItem[]) => {
    const items: DroppedFileItem[] =
      Array.isArray(input) && input.length > 0 && 'file' in input[0]
        ? (input as DroppedFileItem[])
        : Array.from(input as FileList | File[]).map((file) => ({
            file,
            relativePath:
              (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
          }));

    if (items.length === 0) return;

    const totalBytes = items.reduce((acc, item) => acc + item.file.size, 0);
    const firstRoot = items[0].relativePath.includes('/')
      ? items[0].relativePath.split('/')[0]
      : items[0].file.name;
    const label =
      items.length === 1
        ? items[0].file.name
        : items.every((i) => i.relativePath.startsWith(`${firstRoot}/`))
          ? `${firstRoot} (${items.length} files)`
          : `${items.length} files`;

    setDropUploadProgress({
      active: true,
      percent: 0,
      loaded: 0,
      total: totalBytes,
      label
    });
    setStatusMessage(`Uploading ${label} to Shared Drop...`);

    const formData = new FormData();
    formData.append(
      'relativePaths',
      JSON.stringify(items.map((item) => item.relativePath))
    );
    items.forEach((item) => formData.append('files', item.file));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/drop/upload?path=${encodeURIComponent(dropPathRef.current)}`);
    if (authPinRef.current) {
      xhr.setRequestHeader('x-lan-pin', authPinRef.current);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const percent = Math.round((ev.loaded / ev.total) * 100);
        setDropUploadProgress({
          active: true,
          percent,
          loaded: ev.loaded,
          total: ev.total,
          label
        });
      }
    };

    xhr.onload = () => {
      setDropUploadProgress((prev) => ({ ...prev, active: false }));
      if (xhr.status >= 200 && xhr.status < 300) {
        setStatusMessage(`Uploaded ${label} to Shared Drop`);
        void fetchDropEntries(dropPathRef.current);
      } else {
        setStatusMessage('Upload to Shared Drop failed');
      }
    };

    xhr.onerror = () => {
      setDropUploadProgress((prev) => ({ ...prev, active: false }));
      setStatusMessage('Upload to Shared Drop failed');
    };

    xhr.send(formData);
  };

  const handleSelectBackupFolder = async (dirPath: string) => {
    const res = await fetch('/api/backup/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...pinHeaders() },
      body: JSON.stringify({ backupDir: dirPath })
    });
    const data = (await res.json()) as { config?: BackupConfig; error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save backup folder');
    }
    if (data.config) setBackupConfig(data.config);
    setStatusMessage(`iPhone backup folder set to ${dirPath}`);
  };

  const handleWifiBackupFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    if (!backupConfig.backupDir) {
      setShowFolderPicker(true);
      return;
    }

    setWifiBackupProgress({
      active: true,
      percent: 0,
      statusText: `Checking ${files.length} item(s) for duplicates...`
    });

    try {
      const checkRes = await fetch('/api/backup/check-existing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...pinHeaders() },
        body: JSON.stringify({
          files: files.map((f) => ({ name: f.name, size: f.size }))
        })
      });
      let existingSet = new Set<string>();
      if (checkRes.ok) {
        const checkData = (await checkRes.json()) as { existingKeys: string[] };
        existingSet = new Set(checkData.existingKeys);
      }

      const toUpload = files.filter((f) => !existingSet.has(`${f.name}:${f.size}`));
      const skipped = files.length - toUpload.length;

      if (toUpload.length === 0) {
        setWifiBackupProgress({
          active: false,
          percent: 100,
          statusText: `All ${files.length} item(s) are already backed up.`
        });
        setStatusMessage(`iPhone backup up to date (${skipped} already backed up)`);
        return;
      }

      const formData = new FormData();
      toUpload.forEach((f) => formData.append('files', f));

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/backup/wifi-upload');
      if (authPinRef.current) {
        xhr.setRequestHeader('x-lan-pin', authPinRef.current);
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.round((ev.loaded / ev.total) * 100);
          setWifiBackupProgress({
            active: true,
            percent: pct,
            statusText: `Backing up ${toUpload.length} new item(s) (${formatBytes(ev.loaded)} / ${formatBytes(ev.total)})${skipped > 0 ? ` · ${skipped} skipped` : ''}`
          });
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          setWifiBackupProgress({
            active: false,
            percent: 100,
            statusText: `Backed up ${toUpload.length} new item(s)${skipped > 0 ? ` (${skipped} duplicates skipped)` : ''}`
          });
          void fetchBackupConfig();
          setStatusMessage(`iPhone Wi-Fi backup complete (${toUpload.length} files saved)`);
        } else {
          setWifiBackupProgress({
            active: false,
            percent: 0,
            statusText: 'Backup failed. Check your non-C backup folder.'
          });
        }
      };

      xhr.onerror = () => {
        setWifiBackupProgress({
          active: false,
          percent: 0,
          statusText: 'Network error during Wi-Fi backup'
        });
      };

      xhr.send(formData);
    } catch {
      setWifiBackupProgress({
        active: false,
        percent: 0,
        statusText: 'Failed to start Wi-Fi backup'
      });
    }
  };

  const handleStartUsbBackup = async () => {
    if (!backupConfig.backupDir) {
      setShowFolderPicker(true);
      return;
    }
    const res = await fetch('/api/backup/usb-start', {
      method: 'POST',
      headers: pinHeaders()
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setStatusMessage(data.error || 'Could not start USB backup');
    } else {
      setUsbStatus((prev) => ({ ...prev, isRunning: true, lastProgress: 'Starting USB backup...' }));
    }
  };

  const handleCreateFolder = async () => {
    const name = window.prompt('New folder name:');
    if (!name || !name.trim()) return;
    const res = await fetch('/api/drop/folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...pinHeaders() },
      body: JSON.stringify({ path: dropPath, name: name.trim() })
    });
    if (res.ok) {
      await fetchDropEntries(dropPath);
    }
  };

  const handleDeleteDrop = async (entry: DropEntry) => {
    if (!window.confirm(`Delete "${entry.name}" from Shared Drop?`)) return;
    const res = await fetch(`/api/drop?path=${encodeURIComponent(entry.path)}`, {
      method: 'DELETE',
      headers: pinHeaders()
    });
    if (res.ok) {
      await fetchDropEntries(dropPath);
    }
  };

  const handleRenameDrop = async (entry: DropEntry) => {
    const newName = window.prompt('Rename to:', entry.name);
    if (!newName || !newName.trim() || newName.trim() === entry.name) return;
    const res = await fetch('/api/drop/rename', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...pinHeaders() },
      body: JSON.stringify({ path: entry.path, newName: newName.trim() })
    });
    if (res.ok) {
      await fetchDropEntries(dropPath);
    }
  };

  const handleUpdatePin = async (newPin: string | null) => {
    const res = await fetch('/api/settings/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...pinHeaders() },
      body: JSON.stringify({ pin: newPin })
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      throw new Error(data.error || 'Failed to update PIN');
    }
    if (newPin) {
      setAuthPin(newPin);
      sessionStorage.setItem('lan_explorer_pin', newPin);
      setPinRequired(true);
      setStatusMessage('4-digit Wi-Fi PIN enabled');
    } else {
      setAuthPin('');
      sessionStorage.removeItem('lan_explorer_pin');
      setPinRequired(false);
      setStatusMessage('Wi-Fi PIN disabled');
    }
    void fetchLanInfo();
  };

  const handlePinGateSubmit = (pin: string) => {
    setAuthPin(pin);
    authPinRef.current = pin;
    sessionStorage.setItem('lan_explorer_pin', pin);
    connectWs(pin);
  };

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...devices].sort((a, b) => {
      if (a.id === deviceId) return -1;
      if (b.id === deviceId) return 1;
      return a.name.localeCompare(b.name);
    });
    if (!q) return sorted;
    return sorted.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.os.toLowerCase().includes(q) ||
        d.ip.includes(q)
    );
  }, [deviceId, devices, searchQuery]);

  const filteredDropEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dropEntries;
    return dropEntries.filter((e) => e.name.toLowerCase().includes(q));
  }, [dropEntries, searchQuery]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) || null,
    [devices, selectedDeviceId]
  );

  const selectedDropEntry = useMemo(
    () => dropEntries.find((e) => e.path === selectedDropPath) || null,
    [dropEntries, selectedDropPath]
  );

  const breadcrumbs = useMemo(() => {
    if (section === 'network') return [{ label: 'Network', path: '' }];
    if (section === 'backup') return [{ label: 'iPhone Backup', path: '' }];
    if (section === 'transfers') return [{ label: 'Transfers', path: '' }];
    const parts = dropPath ? dropPath.split('/').filter(Boolean) : [];
    const crumbs = [{ label: 'Shared Drop', path: '' }];
    let acc = '';
    for (const p of parts) {
      acc = acc ? `${acc}/${p}` : p;
      crumbs.push({ label: p, path: acc });
    }
    return crumbs;
  }, [dropPath, section]);

  const goUpDirectory = () => {
    if (section !== 'drop' || !dropPath) return;
    const parts = dropPath.split('/').filter(Boolean);
    parts.pop();
    setDropPath(parts.join('/'));
  };

  if (needsPinPrompt) {
    return <PinPromptGate error={pinError} onSubmit={handlePinGateSubmit} />;
  }

  return (
    <div className="explorer-shell">
      {/* Hidden file inputs */}
      <input
        ref={sendFileInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files && pendingSendTargetRef.current) {
            void handleSendFilesToDevice(pendingSendTargetRef.current, e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={uploadDropInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) {
            handleUploadToDrop(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={uploadFolderInputRef}
        type="file"
        {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) {
            handleUploadToDrop(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={backupFileInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) {
            void handleWifiBackupFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Top Window Titlebar */}
      <header className="titlebar">
        <div className="titlebar-left">
          <div className="app-mark">
            <Wifi size={14} strokeWidth={2} />
          </div>
          <span className="app-title">LAN Explorer</span>
          <div className="tab-strip">
            <button
              className={`explorer-tab ${section === 'network' ? 'active' : ''}`}
              onClick={() => setSection('network')}
            >
              <Monitor size={13} />
              <span>Network</span>
            </button>
            <button
              className={`explorer-tab ${section === 'drop' ? 'active' : ''}`}
              onClick={() => setSection('drop')}
            >
              <HardDrive size={13} />
              <span>Shared Drop</span>
            </button>
            <button
              className={`explorer-tab ${section === 'backup' ? 'active' : ''}`}
              onClick={() => setSection('backup')}
            >
              <HardDriveDownload size={13} />
              <span>iPhone Backup</span>
            </button>
            <button
              className={`explorer-tab ${section === 'transfers' ? 'active' : ''}`}
              onClick={() => setSection('transfers')}
            >
              <History size={13} />
              <span>Transfers</span>
              {transfers.some((t) => t.status === 'pending' || t.status === 'uploading') && (
                <span className="tab-dot" />
              )}
            </button>
          </div>
        </div>

        <div className="titlebar-right">
          {editingSelfName ? (
            <form
              className="self-name-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveSelfName();
              }}
            >
              <input
                value={selfNameDraft}
                onChange={(e) => setSelfNameDraft(e.target.value)}
                onBlur={handleSaveSelfName}
                className="self-name-input"
                maxLength={40}
                autoFocus
              />
              <button type="submit" className="icon-btn" title="Save name">
                <Check size={13} />
              </button>
            </form>
          ) : (
            <button
              className="self-badge"
              onClick={() => {
                setSelfNameDraft(deviceName);
                setEditingSelfName(true);
              }}
              title="Click to rename this device"
            >
              {profile.deviceType === 'phone' ? <Smartphone size={13} /> : <Monitor size={13} />}
              <span>{deviceName}</span>
              <Pencil size={11} className="self-edit-icon" />
            </button>
          )}
        </div>
      </header>

      {/* Windows 11 Style Command Bar */}
      <div className="command-bar">
        <div className="command-group">
          {section === 'network' && (
            <button
              className="cmd-btn cmd-primary"
              disabled={!selectedDevice || selectedDevice.id === deviceId}
              onClick={() => {
                if (selectedDevice && selectedDevice.id !== deviceId) {
                  pendingSendTargetRef.current = selectedDevice;
                  sendFileInputRef.current?.click();
                }
              }}
            >
              <Send size={14} />
              <span>Send Files</span>
            </button>
          )}

          {section === 'drop' && (
            <>
              <button
                className="cmd-btn cmd-primary"
                onClick={() => uploadDropInputRef.current?.click()}
              >
                <Upload size={14} />
                <span>Upload Files</span>
              </button>
              <button
                className="cmd-btn"
                onClick={() => uploadFolderInputRef.current?.click()}
              >
                <FolderOpen size={14} />
                <span>Upload Folder</span>
              </button>
              <button className="cmd-btn" onClick={handleCreateFolder}>
                <FolderPlus size={14} />
                <span>New Folder</span>
              </button>
              {selectedDropEntry && !selectedDropEntry.isDirectory && (
                <button
                  className="cmd-btn"
                  onClick={() => {
                    const pinParam = authPinRef.current
                      ? `&pin=${encodeURIComponent(authPinRef.current)}`
                      : '';
                    triggerDownload(
                      `/api/drop/download?path=${encodeURIComponent(selectedDropEntry.path)}${pinParam}`,
                      selectedDropEntry.name
                    );
                  }}
                >
                  <Download size={14} />
                  <span>Download</span>
                </button>
              )}
              {selectedDropEntry && (
                <>
                  <button className="cmd-btn" onClick={() => handleRenameDrop(selectedDropEntry)}>
                    <Pencil size={14} />
                    <span>Rename</span>
                  </button>
                  <button className="cmd-btn" onClick={() => handleDeleteDrop(selectedDropEntry)}>
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                </>
              )}
              {dropUploadProgress.active && (
                <div className="inline-upload-progress" title={dropUploadProgress.label}>
                  <span className="inline-upload-label">{dropUploadProgress.label}</span>
                  <div className="inline-progress-track">
                    <div
                      className="inline-progress-fill"
                      style={{ width: `${dropUploadProgress.percent}%` }}
                    />
                  </div>
                  <span className="inline-upload-pct mono-text">
                    {dropUploadProgress.percent}% ({formatBytes(dropUploadProgress.loaded)} /{' '}
                    {formatBytes(dropUploadProgress.total)})
                  </span>
                </div>
              )}
            </>
          )}

          {section === 'backup' && (
            <>
              <button
                className="cmd-btn cmd-primary"
                onClick={() => {
                  if (!backupConfig.backupDir) {
                    setShowFolderPicker(true);
                  } else {
                    backupFileInputRef.current?.click();
                  }
                }}
              >
                <HardDriveDownload size={14} />
                <span>Back Up iPhone (Wi-Fi)</span>
              </button>
              <button className="cmd-btn" onClick={() => setShowFolderPicker(true)}>
                <FolderOpen size={14} />
                <span>Choose Backup Folder</span>
              </button>
            </>
          )}
        </div>

        <div className="command-group">
          <button
            className={`cmd-btn ${autoAccept ? 'cmd-active' : ''}`}
            onClick={handleToggleAutoAccept}
            title="Automatically accept and download incoming files"
          >
            <Zap size={14} />
            <span className="hide-sm">Auto-Accept: {autoAccept ? 'On' : 'Off'}</span>
          </button>

          <button
            className="cmd-btn"
            onClick={() => {
              void fetchLanInfo();
              setShowQrModal(true);
            }}
            title="Show QR code & Wi-Fi URL"
          >
            <QrCode size={14} />
            <span className="hide-sm">QR Connect</span>
          </button>

          <button
            className={`cmd-btn ${pinRequired ? 'cmd-active' : ''}`}
            onClick={() => setShowPinModal(true)}
            title="Configure 4-digit Wi-Fi PIN"
          >
            {pinRequired ? <Lock size={14} /> : <LockOpen size={14} />}
            <span className="hide-sm">{pinRequired ? 'PIN On' : 'PIN'}</span>
          </button>

          <div className="cmd-divider" />

          <button
            className={`icon-btn ${viewMode === 'grid' ? 'active' : ''}`}
            onClick={() => setViewMode('grid')}
            title="Grid view"
          >
            <LayoutGrid size={15} />
          </button>
          <button
            className={`icon-btn ${viewMode === 'details' ? 'active' : ''}`}
            onClick={() => setViewMode('details')}
            title="Details view"
          >
            <List size={15} />
          </button>
          <button
            className={`icon-btn ${showDetailsPane ? 'active' : ''}`}
            onClick={() => setShowDetailsPane((v) => !v)}
            title="Toggle details pane"
          >
            <PanelRight size={15} />
          </button>
          <button
            className="icon-btn"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} monotone`}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </div>

      {/* Address & Search Bar */}
      <div className="address-bar-row">
        <div className="nav-buttons">
          <button
            className="icon-btn"
            disabled={section !== 'drop' || !dropPath}
            onClick={goUpDirectory}
            title="Up one folder"
          >
            <ArrowUp size={15} />
          </button>
          <button
            className="icon-btn"
            onClick={() => {
              if (section === 'drop') void fetchDropEntries(dropPath);
              else void fetchLanInfo();
            }}
            title="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>

        <div className="address-breadcrumbs">
          <Wifi size={13} className="crumb-root-icon" />
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={crumb.path + idx}>
              {idx > 0 && <span className="crumb-sep">›</span>}
              <button
                className="crumb-btn"
                onClick={() => {
                  if (section === 'drop') setDropPath(crumb.path);
                }}
              >
                {crumb.label}
              </button>
            </React.Fragment>
          ))}
        </div>

        <div className="search-box">
          <Search size={14} className="search-icon" />
          <input
            type="text"
            placeholder={section === 'network' ? 'Search devices...' : 'Search Shared Drop...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Main 3-Pane Body */}
      <div className="explorer-body">
        {/* Left Sidebar */}
        <aside className="sidebar">
          <div className="sidebar-section">
            <div className="sidebar-heading">Wi-Fi Workspace</div>
            <button
              className={`sidebar-item ${section === 'network' ? 'active' : ''}`}
              onClick={() => setSection('network')}
            >
              <Wifi size={15} />
              <span>Network Devices</span>
              <span className="sidebar-count">{devices.length}</span>
            </button>
            <button
              className={`sidebar-item ${section === 'drop' ? 'active' : ''}`}
              onClick={() => setSection('drop')}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={async (e) => {
                e.preventDefault();
                const items = await extractDroppedFiles(e.dataTransfer);
                if (items.length > 0) {
                  setSection('drop');
                  handleUploadToDrop(items);
                }
              }}
            >
              <HardDrive size={15} />
              <span>Shared Drop</span>
            </button>
            <button
              className={`sidebar-item ${section === 'backup' ? 'active' : ''}`}
              onClick={() => setSection('backup')}
            >
              <HardDriveDownload size={15} />
              <span>iPhone Backup</span>
            </button>
            <button
              className={`sidebar-item ${section === 'transfers' ? 'active' : ''}`}
              onClick={() => setSection('transfers')}
            >
              <History size={15} />
              <span>Transfers</span>
              {transfers.length > 0 && <span className="sidebar-count">{transfers.length}</span>}
            </button>
          </div>

          <div className="sidebar-section">
            <div className="sidebar-heading">Online Devices</div>
            <div className="sidebar-devices">
              {devices.map((d) => (
                <button
                  key={d.id}
                  className={`sidebar-item ${
                    section === 'network' && selectedDeviceId === d.id ? 'active' : ''
                  }`}
                  onClick={() => {
                    setSection('network');
                    setSelectedDeviceId(d.id);
                  }}
                >
                  {d.deviceType === 'phone' ? <Smartphone size={14} /> : <Monitor size={14} />}
                  <span className="truncate">{d.name}</span>
                  {d.id === deviceId && <span className="you-pill">You</span>}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Canvas */}
        <main
          className={`canvas ${isDropDragging ? 'canvas-dragover' : ''}`}
          onDragEnter={(e) => {
            if (section === 'drop') {
              e.preventDefault();
              dropDragDepthRef.current += 1;
              setIsDropDragging(true);
            }
          }}
          onDragOver={(e) => {
            if (section === 'drop') {
              e.preventDefault();
            }
          }}
          onDragLeave={() => {
            if (section === 'drop') {
              dropDragDepthRef.current = Math.max(0, dropDragDepthRef.current - 1);
              if (dropDragDepthRef.current === 0) {
                setIsDropDragging(false);
              }
            }
          }}
          onDrop={async (e) => {
            if (section === 'drop') {
              e.preventDefault();
              dropDragDepthRef.current = 0;
              setIsDropDragging(false);
              const items = await extractDroppedFiles(e.dataTransfer);
              if (items.length > 0) {
                handleUploadToDrop(items);
              }
            }
          }}
        >
          {/* NETWORK DEVICES VIEW */}
          {section === 'network' && (
            <>
              {filteredDevices.length === 0 ? (
                <div className="empty-state">
                  <Wifi size={36} strokeWidth={1.25} />
                  <p>No matching devices found on the Wi-Fi network.</p>
                </div>
              ) : viewMode === 'grid' ? (
                <div className="device-grid">
                  {filteredDevices.map((d) => {
                    const isSelf = d.id === deviceId;
                    const isSelected = selectedDeviceId === d.id;
                    const isDragTarget = dragTargetDeviceId === d.id;
                    return (
                      <div
                        key={d.id}
                        className={`device-tile ${isSelected ? 'selected' : ''} ${
                          isDragTarget ? 'drag-target' : ''
                        }`}
                        onClick={() => setSelectedDeviceId(d.id)}
                        onDoubleClick={() => {
                          if (!isSelf) {
                            pendingSendTargetRef.current = d;
                            sendFileInputRef.current?.click();
                          }
                        }}
                        onDragOver={(e) => {
                          if (!isSelf) {
                            e.preventDefault();
                            setDragTargetDeviceId(d.id);
                          }
                        }}
                        onDragLeave={() => setDragTargetDeviceId(null)}
                        onDrop={async (e) => {
                          e.preventDefault();
                          setDragTargetDeviceId(null);
                          if (!isSelf) {
                            const items = await extractDroppedFiles(e.dataTransfer);
                            if (items.length > 0) {
                              void handleSendFilesToDevice(
                                d,
                                items.map((i) => i.file)
                              );
                            }
                          }
                        }}
                      >
                        <div className="device-tile-art">
                          <DeviceIllustration type={d.deviceType} size={68} isSelf={isSelf} />
                        </div>
                        <div className="device-tile-name" title={d.name}>
                          {d.name}
                        </div>
                        <div className="device-tile-meta">
                          <span>{d.os}</span>
                          <span>·</span>
                          <span>{isSelf ? 'This device' : d.ip}</span>
                        </div>
                        {!isSelf && (
                          <div className="device-tile-hint">Drop files or double-click to send</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <table className="details-table">
                  <thead>
                    <tr>
                      <th>Device Name</th>
                      <th>Type</th>
                      <th>System</th>
                      <th>IP Address</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDevices.map((d) => {
                      const isSelf = d.id === deviceId;
                      return (
                        <tr
                          key={d.id}
                          className={selectedDeviceId === d.id ? 'selected' : ''}
                          onClick={() => setSelectedDeviceId(d.id)}
                          onDoubleClick={() => {
                            if (!isSelf) {
                              pendingSendTargetRef.current = d;
                              sendFileInputRef.current?.click();
                            }
                          }}
                        >
                          <td className="cell-name">
                            {d.deviceType === 'phone' ? (
                              <Smartphone size={16} />
                            ) : (
                              <Monitor size={16} />
                            )}
                            <span>{d.name}</span>
                            {isSelf && <span className="you-pill">You</span>}
                          </td>
                          <td>{d.deviceType === 'phone' ? 'Mobile' : 'Desktop'}</td>
                          <td>{d.os}</td>
                          <td className="mono-text">{d.ip}</td>
                          <td>{d.autoAccept ? 'Auto-Accept' : 'Online'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </>
          )}

          {/* SHARED DROP VIEW */}
          {section === 'drop' && (
            <>
              {dropUploadProgress.active && (
                <div className="drop-live-banner">
                  <div className="drop-live-header">
                    <span>Uploading to Shared Drop: <strong>{dropUploadProgress.label}</strong></span>
                    <span className="mono-text">
                      {dropUploadProgress.percent}% ({formatBytes(dropUploadProgress.loaded)} / {formatBytes(dropUploadProgress.total)})
                    </span>
                  </div>
                  <div className="inline-progress-track drop-live-track">
                    <div
                      className="inline-progress-fill"
                      style={{ width: `${dropUploadProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}
              {dropLoading && filteredDropEntries.length === 0 ? (
                <div className="empty-state">
                  <RefreshCw size={28} className="spin" strokeWidth={1.35} />
                  <p>Loading Shared Drop...</p>
                </div>
              ) : filteredDropEntries.length === 0 ? (
                <div className="empty-state">
                  <HardDrive size={36} strokeWidth={1.25} />
                  <p>Shared Drop is empty</p>
                  <span className="empty-sub">
                    Drag and drop files here or click Upload to share with everyone on Wi-Fi.
                  </span>
                </div>
              ) : viewMode === 'grid' ? (
                <div className="file-grid">
                  {filteredDropEntries.map((entry) => (
                    <div
                      key={entry.path}
                      className={`file-tile ${selectedDropPath === entry.path ? 'selected' : ''}`}
                      onClick={() => setSelectedDropPath(entry.path)}
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          setDropPath(entry.path);
                        } else {
                          const pinParam = authPinRef.current
                            ? `&pin=${encodeURIComponent(authPinRef.current)}`
                            : '';
                          triggerDownload(
                            `/api/drop/download?path=${encodeURIComponent(entry.path)}${pinParam}`,
                            entry.name
                          );
                        }
                      }}
                    >
                      <div className="file-tile-icon">
                        <FileTypeIcon
                          isDirectory={entry.isDirectory}
                          extension={entry.extension}
                          size={38}
                        />
                      </div>
                      <div className="file-tile-name" title={entry.name}>
                        {entry.name}
                      </div>
                      <div className="file-tile-meta">
                        {entry.isDirectory ? 'Folder' : formatBytes(entry.size)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <table className="details-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Date modified</th>
                      <th>Type</th>
                      <th>Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDropEntries.map((entry) => (
                      <tr
                        key={entry.path}
                        className={selectedDropPath === entry.path ? 'selected' : ''}
                        onClick={() => setSelectedDropPath(entry.path)}
                        onDoubleClick={() => {
                          if (entry.isDirectory) {
                            setDropPath(entry.path);
                          } else {
                            const pinParam = authPinRef.current
                              ? `&pin=${encodeURIComponent(authPinRef.current)}`
                              : '';
                            triggerDownload(
                              `/api/drop/download?path=${encodeURIComponent(entry.path)}${pinParam}`,
                              entry.name
                            );
                          }
                        }}
                      >
                        <td className="cell-name">
                          <FileTypeIcon
                            isDirectory={entry.isDirectory}
                            extension={entry.extension}
                            size={16}
                          />
                          <span>{entry.name}</span>
                        </td>
                        <td>{formatDate(entry.modifiedAt)}</td>
                        <td>
                          {entry.isDirectory
                            ? 'File folder'
                            : entry.extension
                              ? `${entry.extension.slice(1).toUpperCase()} File`
                              : 'File'}
                        </td>
                        <td className="mono-text">
                          {entry.isDirectory ? '—' : formatBytes(entry.size)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}

          {/* IPHONE BACKUP VIEW */}
          {section === 'backup' && (
            <div className="backup-layout">
              <div className="backup-card">
                <div className="backup-card-header">
                  <div className="backup-card-title">
                    <FolderOpen size={16} />
                    <span>Host Backup Destination (Non-C Drive)</span>
                  </div>
                  <button className="btn-secondary btn-sm" onClick={() => setShowFolderPicker(true)}>
                    Choose Folder
                  </button>
                </div>
                <div className="backup-path-box mono-text">
                  {backupConfig.backupDir || 'No folder selected yet (C:\\ is blocked)'}
                </div>
                <div className="backup-stats">
                  <span>Files backed up over Wi-Fi: {backupConfig.totalFilesBackedUp}</span>
                  {backupConfig.lastWifiBackupAt && (
                    <span>Last Wi-Fi backup: {formatDate(backupConfig.lastWifiBackupAt)}</span>
                  )}
                  {backupConfig.lastUsbBackupAt && (
                    <span>Last USB backup: {formatDate(backupConfig.lastUsbBackupAt)}</span>
                  )}
                </div>
              </div>

              <div className="backup-grid">
                <div className="backup-card">
                  <div className="backup-card-header">
                    <div className="backup-card-title">
                      <Wifi size={16} />
                      <span>Wi-Fi Backup (Photos, Videos &amp; Files)</span>
                    </div>
                  </div>
                  <p className="backup-desc">
                    Open LAN Explorer on your iPhone in Safari, tap the button below, and select your
                    photos, videos, or files. Already-backed-up items are automatically skipped.
                  </p>
                  {wifiBackupProgress.statusText && (
                    <div className="backup-progress-block">
                      <div className="inline-progress-track">
                        <div
                          className="inline-progress-fill"
                          style={{ width: `${wifiBackupProgress.percent}%` }}
                        />
                      </div>
                      <span className="backup-progress-text">{wifiBackupProgress.statusText}</span>
                    </div>
                  )}
                  <button
                    className="btn-primary"
                    disabled={wifiBackupProgress.active}
                    onClick={() => {
                      if (!backupConfig.backupDir) {
                        setShowFolderPicker(true);
                      } else {
                        backupFileInputRef.current?.click();
                      }
                    }}
                  >
                    <HardDriveDownload size={15} />
                    <span>
                      {backupConfig.backupDir ? 'Back Up iPhone (Wi-Fi)' : 'Choose Folder First'}
                    </span>
                  </button>
                </div>

                <div className="backup-card">
                  <div className="backup-card-header">
                    <div className="backup-card-title">
                      <Usb size={16} />
                      <span>Full USB Backup (Entire iPhone)</span>
                    </div>
                    <button
                      className="icon-btn"
                      onClick={() => void fetchBackupConfig()}
                      title="Refresh USB status"
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>
                  <p className="backup-desc">
                    Plug your iPhone into the host PC via USB cable to run a full device backup into
                    your chosen non-C folder.
                  </p>
                  <div className="backup-usb-meta">
                    <div>
                      Tools:{' '}
                      <strong>
                        {usbStatus.toolsInstalled ? 'libimobiledevice detected' : 'Not installed'}
                      </strong>
                    </div>
                    <div>
                      Connected iPhone:{' '}
                      <strong className="mono-text">
                        {usbStatus.connectedUdids.length > 0
                          ? usbStatus.connectedUdids[0]
                          : 'None detected'}
                      </strong>
                    </div>
                  </div>
                  {!usbStatus.toolsInstalled && (
                    <div className="backup-hint mono-text">
                      Install libimobiledevice on the host PC (e.g. winget install libimobiledevice)
                      and ensure idevicebackup2 is on PATH.
                    </div>
                  )}
                  {usbStatus.lastProgress && (
                    <div className="backup-progress-text mono-text">{usbStatus.lastProgress}</div>
                  )}
                  <button
                    className="btn-secondary"
                    disabled={
                      !usbStatus.toolsInstalled ||
                      usbStatus.connectedUdids.length === 0 ||
                      usbStatus.isRunning
                    }
                    onClick={() => void handleStartUsbBackup()}
                  >
                    <Usb size={15} />
                    <span>{usbStatus.isRunning ? 'USB Backup Running...' : 'Start Full USB Backup'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TRANSFERS VIEW */}
          {section === 'transfers' && (
            <>
              {transfers.length === 0 ? (
                <div className="empty-state">
                  <History size={36} strokeWidth={1.25} />
                  <p>No transfers yet</p>
                  <span className="empty-sub">
                    Direct file transfers between devices will appear here.
                  </span>
                </div>
              ) : (
                <div className="transfer-list">
                  {transfers.map((t) => (
                    <div key={t.id} className="transfer-row">
                      <div className="transfer-row-main">
                        <div className="transfer-row-title">
                          <span className="transfer-dir">
                            {t.direction === 'sent' ? 'Sent to' : 'Received from'}
                          </span>
                          <strong>{t.peerName}</strong>
                        </div>
                        <div className="transfer-row-files">
                          {t.files.map((f) => f.name).join(', ')}
                        </div>
                      </div>
                      <div className="transfer-row-meta">
                        <span className="mono-text">{formatBytes(t.totalSize)}</span>
                        <span className={`status-pill status-${t.status}`}>
                          {t.status === 'uploading' ? `${t.progress}%` : t.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </main>

        {/* Right Details Pane */}
        {showDetailsPane && (
          <aside className="details-pane">
            {section === 'network' && selectedDevice ? (
              <div className="details-content">
                <div className="details-hero">
                  <DeviceIllustration
                    type={selectedDevice.deviceType}
                    size={88}
                    isSelf={selectedDevice.id === deviceId}
                  />
                </div>
                <h3 className="details-title">{selectedDevice.name}</h3>
                <p className="details-subtitle">
                  {selectedDevice.deviceType === 'phone' ? 'Mobile Device' : 'Desktop Computer'}
                </p>
                <div className="details-props">
                  <div className="prop-row">
                    <span>System</span>
                    <span>{selectedDevice.os}</span>
                  </div>
                  <div className="prop-row">
                    <span>IP Address</span>
                    <span className="mono-text">{selectedDevice.ip}</span>
                  </div>
                  <div className="prop-row">
                    <span>Auto-Accept</span>
                    <span>{selectedDevice.autoAccept ? 'Enabled' : 'Prompt'}</span>
                  </div>
                </div>
                {selectedDevice.id !== deviceId && (
                  <button
                    className="btn-primary btn-full"
                    onClick={() => {
                      pendingSendTargetRef.current = selectedDevice;
                      sendFileInputRef.current?.click();
                    }}
                  >
                    <Send size={14} />
                    <span>Send Files</span>
                  </button>
                )}
              </div>
            ) : section === 'drop' && selectedDropEntry ? (
              <div className="details-content">
                <div className="details-hero">
                  <FileTypeIcon
                    isDirectory={selectedDropEntry.isDirectory}
                    extension={selectedDropEntry.extension}
                    size={64}
                  />
                </div>
                <h3 className="details-title">{selectedDropEntry.name}</h3>
                <p className="details-subtitle">
                  {selectedDropEntry.isDirectory ? 'Folder' : 'Shared File'}
                </p>
                <div className="details-props">
                  <div className="prop-row">
                    <span>Size</span>
                    <span className="mono-text">
                      {selectedDropEntry.isDirectory ? '—' : formatBytes(selectedDropEntry.size)}
                    </span>
                  </div>
                  <div className="prop-row">
                    <span>Modified</span>
                    <span>{formatDate(selectedDropEntry.modifiedAt)}</span>
                  </div>
                </div>
                {!selectedDropEntry.isDirectory && (
                  <button
                    className="btn-primary btn-full"
                    onClick={() => {
                      const pinParam = authPinRef.current
                        ? `&pin=${encodeURIComponent(authPinRef.current)}`
                        : '';
                      triggerDownload(
                        `/api/drop/download?path=${encodeURIComponent(selectedDropEntry.path)}${pinParam}`,
                        selectedDropEntry.name
                      );
                    }}
                  >
                    <Download size={14} />
                    <span>Download</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="details-empty">
                <p>Select a device or file to inspect details</p>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Bottom Status Bar */}
      <footer className="statusbar">
        <div className="statusbar-left">
          <span>
            {section === 'network'
              ? `${filteredDevices.length} device${filteredDevices.length === 1 ? '' : 's'} online`
              : section === 'drop'
                ? `${filteredDropEntries.length} item${filteredDropEntries.length === 1 ? '' : 's'}`
                : section === 'backup'
                  ? backupConfig.backupDir
                    ? `Backup target: ${backupConfig.backupDir}`
                    : 'No backup folder selected'
                  : `${transfers.length} transfer${transfers.length === 1 ? '' : 's'}`}
          </span>
          <span className="status-sep">|</span>
          <span>{statusMessage}</span>
        </div>
        <div className="statusbar-right">
          {lanInfo?.addresses[0] && (
            <span className="mono-text">{lanInfo.addresses[0].url}</span>
          )}
        </div>
      </footer>

      {/* Incoming Transfer Offer Toasts */}
      {incomingOffers.length > 0 && (
        <div className="toast-stack">
          {incomingOffers.map((offer) => (
            <IncomingOfferToast
              key={offer.transferId}
              offer={offer}
              onAccept={acceptOffer}
              onDecline={declineOffer}
            />
          ))}
        </div>
      )}

      {/* Modals */}
      {showQrModal && <QrModal info={lanInfo} onClose={() => setShowQrModal(false)} />}
      {showPinModal && (
        <PinSettingsModal
          pinRequired={pinRequired}
          onSave={handleUpdatePin}
          onClose={() => setShowPinModal(false)}
        />
      )}
      {showFolderPicker && (
        <FolderBrowserModal
          initialPath={backupConfig.backupDir}
          pinHeaders={pinHeaders}
          onSelect={handleSelectBackupFolder}
          onClose={() => setShowFolderPicker(false)}
        />
      )}
    </div>
  );
};
