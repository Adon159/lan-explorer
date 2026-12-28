import React from 'react';
import {
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  Folder,
  Music
} from 'lucide-react';

interface FileTypeIconProps {
  isDirectory: boolean;
  extension: string;
  size?: number;
}

export const FileTypeIcon: React.FC<FileTypeIconProps> = ({
  isDirectory,
  extension,
  size = 20
}) => {
  if (isDirectory) {
    return <Folder size={size} strokeWidth={1.6} className="icon-folder" />;
  }

  const ext = extension.toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.heic'].includes(ext)) {
    return <FileImage size={size} strokeWidth={1.5} className="icon-file" />;
  }
  if (['.mp4', '.mov', '.mkv', '.avi', '.webm'].includes(ext)) {
    return <Film size={size} strokeWidth={1.5} className="icon-file" />;
  }
  if (['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a'].includes(ext)) {
    return <Music size={size} strokeWidth={1.5} className="icon-file" />;
  }
  if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext)) {
    return <FileArchive size={size} strokeWidth={1.5} className="icon-file" />;
  }
  if (['.csv', '.xlsx', '.xls', '.tsv'].includes(ext)) {
    return <FileSpreadsheet size={size} strokeWidth={1.5} className="icon-file" />;
  }
  if (['.js', '.ts', '.tsx', '.jsx', '.py', '.json', '.html', '.css', '.md', '.sh'].includes(ext)) {
    return <FileCode2 size={size} strokeWidth={1.5} className="icon-file" />;
  }
  if (['.pdf', '.txt', '.doc', '.docx', '.rtf'].includes(ext)) {
    return <FileText size={size} strokeWidth={1.5} className="icon-file" />;
  }

  return <File size={size} strokeWidth={1.5} className="icon-file" />;
};
