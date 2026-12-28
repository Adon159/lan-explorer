export type DeviceType = 'desktop' | 'phone';

export interface DeviceInfo {
  id: string;
  name: string;
  deviceType: DeviceType;
  os: string;
  ip: string;
  autoAccept: boolean;
  connectedAt: number;
}

export interface TransferFileMeta {
  index: number;
  name: string;
  size: number;
  mime: string;
}

export interface TransferOffer {
  transferId: string;
  fromId: string;
  fromName: string;
  toId: string;
  files: TransferFileMeta[];
  totalSize: number;
  createdAt: number;
}

export interface TransferHistoryItem {
  id: string;
  direction: 'sent' | 'received';
  peerName: string;
  files: TransferFileMeta[];
  totalSize: number;
  status: 'pending' | 'accepted' | 'declined' | 'completed' | 'uploading';
  progress: number;
  timestamp: number;
}

export interface DropEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  extension: string;
}

export interface LanInfo {
  joinUrl: string;
  addresses: { name: string; address: string; url: string }[];
  qrDataUrl: string;
  pinRequired: boolean;
}

export interface BackupConfig {
  backupDir: string | null;
  lastWifiBackupAt: number | null;
  lastUsbBackupAt: number | null;
  totalFilesBackedUp: number;
}

export interface UsbBackupStatus {
  toolsInstalled: boolean;
  connectedUdids: string[];
  isRunning: boolean;
  lastProgress: string;
}

export interface HostFolderEntry {
  name: string;
  path: string;
}
