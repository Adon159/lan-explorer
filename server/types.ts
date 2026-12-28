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

export interface DropEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
  extension: string;
}
