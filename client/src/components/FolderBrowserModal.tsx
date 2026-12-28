import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUp, Folder, FolderPlus, HardDrive, X } from 'lucide-react';
import { HostFolderEntry } from '../types';

interface FolderBrowserModalProps {
  initialPath: string | null;
  pinHeaders: () => Record<string, string>;
  onSelect: (selectedPath: string) => Promise<void>;
  onClose: () => void;
}

export const FolderBrowserModal: React.FC<FolderBrowserModalProps> = ({
  initialPath,
  pinHeaders,
  onSelect,
  onClose
}) => {
  const [currentPath, setCurrentPath] = useState<string>(initialPath || '');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [folders, setFolders] = useState<HostFolderEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadPath = useCallback(
    async (targetPath: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(
          `/api/host-fs/list?path=${encodeURIComponent(targetPath)}`,
          { headers: pinHeaders() }
        );
        const data = (await res.json()) as {
          currentPath?: string;
          parentPath?: string | null;
          folders?: HostFolderEntry[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to browse folder');
        }
        setCurrentPath(data.currentPath || '');
        setParentPath(data.parentPath ?? null);
        setFolders(data.folders || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load folders');
        if (targetPath) {
          // Fall back to drive list if saved path is inaccessible
          void loadPath('');
        }
      } finally {
        setLoading(false);
      }
    },
    [pinHeaders]
  );

  useEffect(() => {
    void loadPath(initialPath || '');
  }, [initialPath, loadPath]);

  const handleNewFolder = async () => {
    if (!currentPath) return;
    const name = window.prompt('New backup folder name:');
    if (!name || !name.trim()) return;
    setError('');
    try {
      const res = await fetch('/api/host-fs/folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...pinHeaders() },
        body: JSON.stringify({ path: currentPath, name: name.trim() })
      });
      const data = (await res.json()) as { folder?: HostFolderEntry; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not create folder');
      await loadPath(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create folder');
    }
  };

  const handleConfirm = async () => {
    if (!currentPath) return;
    try {
      await onSelect(currentPath);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save folder');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <HardDrive size={16} strokeWidth={1.75} />
            <span>Choose Backup Folder (Non-C Drive)</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="folder-picker-toolbar">
            <button
              className="icon-btn"
              onClick={() => void loadPath(parentPath ?? '')}
              disabled={!currentPath}
              title="Up"
            >
              <ArrowUp size={15} />
            </button>
            <div className="folder-picker-path mono-text">
              {currentPath || 'Host Drives (C:\\ excluded)'}
            </div>
            <button
              className="btn-secondary btn-sm"
              onClick={handleNewFolder}
              disabled={!currentPath}
              title="Create new folder here"
            >
              <FolderPlus size={14} />
              <span>New</span>
            </button>
          </div>

          <div className="folder-picker-list">
            {loading ? (
              <div className="folder-picker-empty">Loading...</div>
            ) : folders.length === 0 ? (
              <div className="folder-picker-empty">No subfolders here</div>
            ) : (
              folders.map((f) => (
                <button
                  key={f.path}
                  className="folder-picker-item"
                  onClick={() => void loadPath(f.path)}
                >
                  {currentPath === '' ? <HardDrive size={16} /> : <Folder size={16} />}
                  <span className="truncate">{f.name}</span>
                </button>
              ))
            )}
          </div>

          {error && <div className="form-error" style={{ marginTop: 10 }}>{error}</div>}

          <div className="modal-actions" style={{ marginTop: 14 }}>
            <button className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn-primary"
              disabled={!currentPath}
              onClick={handleConfirm}
            >
              Select This Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
