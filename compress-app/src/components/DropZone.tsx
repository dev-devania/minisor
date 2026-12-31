import React, { useEffect, useRef, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';

const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.pptx'];

interface DropZoneProps {
  onFilesAdded: (files: File[]) => void;
  onPathsAdded?: (paths: string[]) => void;
}

function isSupportedPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export const DropZone: React.FC<DropZoneProps> = ({
  onFilesAdded,
  onPathsAdded,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    (async () => {
      try {
        const stop = await getCurrentWebview().onDragDropEvent((event) => {
          if (disposed) return;

          if (event.payload.type === 'enter' || event.payload.type === 'over') {
            setDragging(true);
          } else if (event.payload.type === 'leave') {
            setDragging(false);
          } else if (event.payload.type === 'drop') {
            setDragging(false);
            const validPaths = event.payload.paths.filter(isSupportedPath);
            if (validPaths.length && onPathsAdded) {
              onPathsAdded(validPaths);
            }
          }
        });

        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch {
        // Fallback aman saat dibuka di luar konteks Tauri (mis. preview browser)
      }
    })();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [onPathsAdded]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    // Di Tauri v2, path native ditangani onDragDropEvent; ini tetap jalan untuk browser/preview
    const files = Array.from(e.dataTransfer.files);
    if (files.length) onFilesAdded(files);
  };

  return (
    <section
      className={`dropzone ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      onClick={() => inputRef.current?.click()}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.xlsx,.pptx"
        hidden
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length) onFilesAdded(files);
          e.target.value = '';
        }}
      />
      <strong>Drop files here or click to browse</strong>
      <span>Supports PDF, DOCX, XLSX, PPTX · Zero cloud upload</span>
    </section>
  );
};
