import React, { useState } from 'react';
import { Check, Copy, Lock, QrCode, ShieldCheck, X } from 'lucide-react';
import { LanInfo, TransferOffer } from '../types';
import { formatBytes } from '../utils/device';

interface QrModalProps {
  info: LanInfo | null;
  onClose: () => void;
}

export const QrModal: React.FC<QrModalProps> = ({ info, onClose }) => {
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  if (!info) return null;

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(null), 1800);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <QrCode size={16} strokeWidth={1.75} />
            <span>Connect Device on Wi-Fi</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body qr-modal-body">
          <p className="modal-subtitle">
            Scan with your phone camera or open one of the local addresses below on another computer.
          </p>
          <div className="qr-frame">
            <img src={info.qrDataUrl} alt="Wi-Fi Join QR Code" />
          </div>
          <div className="address-list">
            {info.addresses.map((addr) => (
              <div key={addr.url} className="address-row">
                <div className="address-meta">
                  <span className="address-iface">{addr.name}</span>
                  <code className="address-url">{addr.url}</code>
                </div>
                <button className="btn-secondary btn-sm" onClick={() => copy(addr.url)}>
                  {copiedUrl === addr.url ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedUrl === addr.url ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

interface PinSettingsModalProps {
  pinRequired: boolean;
  onSave: (pin: string | null) => Promise<void>;
  onClose: () => void;
}

export const PinSettingsModal: React.FC<PinSettingsModalProps> = ({
  pinRequired,
  onSave,
  onClose
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(pin)) {
      setError('Enter a 4-digit numeric PIN');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(pin);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update PIN');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await onSave(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-window modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <Lock size={16} strokeWidth={1.75} />
            <span>Network Access PIN</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <p className="modal-subtitle">
            {pinRequired
              ? 'A 4-digit PIN is currently required for new devices joining this Wi-Fi session.'
              : 'Optionally require a 4-digit PIN before other devices on your Wi-Fi can connect.'}
          </p>
          <form onSubmit={handleSet} className="pin-form">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="4-digit PIN (e.g. 2468)"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="input-field pin-input"
              autoFocus
            />
            {error && <div className="form-error">{error}</div>}
            <div className="modal-actions">
              {pinRequired && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleClear}
                  disabled={saving}
                >
                  Disable PIN
                </button>
              )}
              <button type="submit" className="btn-primary" disabled={saving || pin.length !== 4}>
                {pinRequired ? 'Update PIN' : 'Enable PIN'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

interface PinPromptGateProps {
  error?: string;
  onSubmit: (pin: string) => void;
}

export const PinPromptGate: React.FC<PinPromptGateProps> = ({ error, onSubmit }) => {
  const [pin, setPin] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.length === 4) {
      onSubmit(pin);
    }
  };

  return (
    <div className="pin-gate">
      <div className="modal-window modal-sm">
        <div className="modal-header">
          <div className="modal-title-group">
            <ShieldCheck size={16} strokeWidth={1.75} />
            <span>LAN Explorer · Protected</span>
          </div>
        </div>
        <div className="modal-body">
          <p className="modal-subtitle">
            Enter the 4-digit Wi-Fi access PIN shown on the host computer to view devices and shared files.
          </p>
          <form onSubmit={handleSubmit} className="pin-form">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="input-field pin-input"
              autoFocus
            />
            {error && <div className="form-error">{error}</div>}
            <div className="modal-actions">
              <button type="submit" className="btn-primary" disabled={pin.length !== 4}>
                Connect
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

interface IncomingOfferToastProps {
  offer: TransferOffer;
  onAccept: (offer: TransferOffer) => void;
  onDecline: (offer: TransferOffer) => void;
}

export const IncomingOfferToast: React.FC<IncomingOfferToastProps> = ({
  offer,
  onAccept,
  onDecline
}) => {
  return (
    <div className="transfer-toast">
      <div className="transfer-toast-header">
        <span className="transfer-toast-title">Incoming File Transfer</span>
        <span className="transfer-toast-size">{formatBytes(offer.totalSize)}</span>
      </div>
      <div className="transfer-toast-body">
        <strong>{offer.fromName}</strong> wants to send{' '}
        {offer.files.length === 1 ? (
          <span className="mono-filename">{offer.files[0].name}</span>
        ) : (
          <span>{offer.files.length} files</span>
        )}
      </div>
      {offer.files.length > 1 && (
        <div className="transfer-toast-list">
          {offer.files.slice(0, 3).map((f) => (
            <div key={f.index} className="transfer-toast-file">
              <span>{f.name}</span>
              <span>{formatBytes(f.size)}</span>
            </div>
          ))}
          {offer.files.length > 3 && (
            <div className="transfer-toast-more">+{offer.files.length - 3} more</div>
          )}
        </div>
      )}
      <div className="transfer-toast-actions">
        <button className="btn-secondary btn-sm" onClick={() => onDecline(offer)}>
          Decline
        </button>
        <button className="btn-primary btn-sm" onClick={() => onAccept(offer)}>
          Accept & Save
        </button>
      </div>
    </div>
  );
};
