import os from 'os';
import QRCode from 'qrcode';

export interface LanAddress {
  name: string;
  address: string;
}

export function getLanAddresses(): LanAddress[] {
  const interfaces = os.networkInterfaces();
  const candidates: LanAddress[] = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        candidates.push({ name, address: addr.address });
      }
    }
  }

  // Prioritize Wi-Fi / Ethernet over virtual adapters (vEthernet, WSL, VirtualBox, Docker)
  const score = (n: string) => {
    const lower = n.toLowerCase();
    if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan')) return 0;
    if (lower.includes('ethernet') || lower.includes('en0') || lower.includes('eth')) return 1;
    if (lower.includes('vethernet') || lower.includes('wsl') || lower.includes('docker') || lower.includes('virtual')) return 3;
    return 2;
  };

  return candidates.sort((a, b) => score(a.name) - score(b.name));
}

export async function generateQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    margin: 2,
    width: 280,
    color: {
      dark: '#111113',
      light: '#FFFFFF'
    }
  });
}
