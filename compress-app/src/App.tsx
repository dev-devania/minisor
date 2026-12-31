import { useCallback, useEffect, useMemo, useState } from 'react';
import { TopBar } from './components/TopBar';
import { DropZone } from './components/DropZone';
import { PresetBar } from './components/PresetBar';
import { QueuePanel } from './components/QueuePanel';
import { PreviewInspector } from './components/PreviewInspector';
import { ActivityLog } from './components/ActivityLog';
import { CompressionJob, CompressionPreset, LogEntry } from './types/compression';
import {
  detectFormat,
  downloadSimulatedFile,
  estimateOutputSize,
  formatBytes,
  getPresetLabel,
  isTauriRuntime,
  runLocalCompressionSimulation,
} from './services/compressorAdapter';

const sourceFilesMap = new Map<string, File>();

function nowTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function fileNameFromPath(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

export default function App() {
  const tauriActive = isTauriRuntime();
  const [preset, setPreset] = useState<CompressionPreset>('balanced');
  const [imageDpi, setImageDpi] = useState<number>(150);
  const [jobs, setJobs] = useState<CompressionJob[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 'init-1',
      timestamp: nowTime(),
      level: 'info',
      message: tauriActive
        ? 'Runtime Tauri aktif: kompresi diproses lokal oleh Rust backend.'
        : 'Mode preview web aktif: ukuran hasil berupa estimasi sampai dijalankan di Tauri.',
    },
  ]);

  const appendLog = useCallback((level: LogEntry['level'], message: string) => {
    setLogs((prev) => [
      { id: `${Date.now()}-${Math.random()}`, timestamp: nowTime(), level, message },
      ...prev.slice(0, 120),
    ]);
  }, []);

  // Sinkronkan preset & DPI ke job yang masih antre agar estimasi tidak basi
  useEffect(() => {
    setJobs((prev) =>
      prev.map((job) => {
        if (job.status !== 'queued') return job;
        return {
          ...job,
          preset,
          imageDpi,
          estimatedSize: estimateOutputSize(job.originalSize, job.format, preset, imageDpi),
        };
      })
    );
  }, [preset, imageDpi]);

  const handleFilesAdded = useCallback(
    (files: File[]) => {
      const accepted: CompressionJob[] = [];

      for (const file of files) {
        const format = detectFormat(file.name);
        if (!format) {
          appendLog('warn', `File dilewati (tidak didukung): ${file.name}`);
          continue;
        }

        const id = `${file.name}-${Date.now()}-${Math.random()}`;
        sourceFilesMap.set(id, file);

        const fileWithPath = file as File & { path?: string };
        const estimatedSize = estimateOutputSize(file.size, format, preset, imageDpi);

        accepted.push({
          id,
          name: file.name,
          sourcePath: fileWithPath.path,
          format,
          originalSize: file.size,
          estimatedSize,
          status: 'queued',
          progress: 0,
          preset,
          imageDpi,
          preserveVectors: format === 'PDF',
          notes:
            format === 'PDF'
              ? 'Fallback copy (kompresi PDF native belum aktif)'
              : 'Optimasi media di dalam arsip dokumen',
        });
      }

      if (accepted.length > 0) {
        setJobs((prev) => [...prev, ...accepted]);
        setSelectedId((prev) => prev ?? accepted[0].id);
        appendLog('info', `${accepted.length} file ditambahkan ke antrean.`);
      }
    },
    [appendLog, imageDpi, preset]
  );

  // Opsional: sambungkan ke DropZone jika prop onPathsAdded tersedia di komponenmu
  const handlePathsAdded = useCallback(
    (paths: string[]) => {
      const accepted: CompressionJob[] = [];

      for (const fullPath of paths) {
        const name = fileNameFromPath(fullPath);
        const format = detectFormat(name);
        if (!format) {
          appendLog('warn', `File dilewati (tidak didukung): ${name}`);
          continue;
        }

        const id = `${name}-${Date.now()}-${Math.random()}`;
        const estimatedSize = estimateOutputSize(0, format, preset, imageDpi);

        accepted.push({
          id,
          name,
          sourcePath: fullPath,
          format,
          originalSize: 0,
          estimatedSize,
          status: 'queued',
          progress: 0,
          preset,
          imageDpi,
          preserveVectors: format === 'PDF',
          notes:
            format === 'PDF'
              ? 'Fallback copy (kompresi PDF native belum aktif)'
              : 'Siap dikompresi via Rust backend',
        });
      }

      if (accepted.length > 0) {
        setJobs((prev) => [...prev, ...accepted]);
        setSelectedId((prev) => prev ?? accepted[0].id);
        appendLog('info', `${accepted.length} path file native ditambahkan ke antrean.`);
      }
    },
    [appendLog, imageDpi, preset]
  );

  const handleRunQueue = async () => {
    setIsRunning(true);
    appendLog('info', `Mulai kompresi (${getPresetLabel(preset)}, ${imageDpi} DPI)...`);

    const snapshot = [...jobs];
    for (const job of snapshot) {
      if (job.status !== 'queued') continue;

      const sourceFile: File | undefined = sourceFilesMap.get(job.id);
      const effectiveJob: CompressionJob = {
        ...job,
        preset,
        imageDpi,
      };

      setJobs((prev) =>
        prev.map((j) => (j.id === job.id ? { ...j, status: 'processing', progress: 5 } : j))
      );

      try {
        const result = await runLocalCompressionSimulation(
          effectiveJob,
          (progress) => {
            setJobs((prev) =>
              prev.map((j) => (j.id === job.id ? { ...j, progress } : j))
            );
          },
          sourceFile
        );

        setJobs((prev) =>
          prev.map((j) =>
            j.id === job.id
              ? {
                  ...j,
                  preset,
                  imageDpi,
                  status: 'done',
                  progress: 100,
                  originalSize: result.originalBytes || j.originalSize,
                  compressedSize: result.compressedSize,
                  ratioPercent: result.ratioPercent,
                  outputPath: result.outputPath,
                  notes: result.note,
                }
              : j
          )
        );

        const level: LogEntry['level'] = result.fallbackUsed ? 'warn' : 'success';
        appendLog(
          level,
          `${job.name}: ${formatBytes(result.originalBytes)} → ${formatBytes(result.compressedSize)} (-${result.ratioPercent}%) — ${result.note}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memproses file';
        setJobs((prev) =>
          prev.map((j) => (j.id === job.id ? { ...j, status: 'error', notes: msg } : j))
        );
        appendLog('error', `Gagal memproses ${job.name}: ${msg}`);
      }
    }

    setIsRunning(false);
    appendLog('info', 'Semua antrean selesai.');
  };

  const handleClearDone = () => {
    setJobs((prev) => {
      for (const j of prev) {
        if (j.status === 'done') sourceFilesMap.delete(j.id);
      }
      return prev.filter((j) => j.status !== 'done');
    });
    appendLog('info', 'Item yang sudah selesai dibersihkan.');
  };

  const handleRemove = (id: string) => {
    sourceFilesMap.delete(id);
    setJobs((prev) => prev.filter((j) => j.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const handleDownload = (job: CompressionJob) => {
    const nativeOutputPath = (job as CompressionJob & { outputPath?: string }).outputPath;
    if (tauriActive && nativeOutputPath) {
      appendLog('info', `File native tersimpan di: ${nativeOutputPath}`);
      return;
    }

    const fileName = downloadSimulatedFile(job);
    appendLog('info', `Mengunduh preview simulasi: ${fileName}`);
  };

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedId) ?? null,
    [jobs, selectedId]
  );

  const queuedCount = useMemo(
    () => jobs.filter((j) => j.status === 'queued').length,
    [jobs]
  );

  const doneJobs = useMemo(
    () => jobs.filter((j) => j.status === 'done').length,
    [jobs]
  );

  return (
    <div className="app-shell">
      <TopBar
        totalJobs={jobs.length}
        doneJobs={doneJobs}
        queuedCount={queuedCount}
        isRunning={isRunning}
        showLogs={showLogs}
        onToggleLogs={() => setShowLogs((v) => !v)}
        onRunQueue={handleRunQueue}
        onClearDone={handleClearDone}
      />

      <main className="workspace">
        <div className="left-col">
          <div className="step-block">
            <span className="step-label">1. Masukkan file</span>
            <DropZone
              onFilesAdded={handleFilesAdded}
              {...({ onPathsAdded: handlePathsAdded } as Record<string, unknown>)}
            />
          </div>

          <PresetBar
            preset={preset}
            onPresetChange={setPreset}
            imageDpi={imageDpi}
            onDpiChange={setImageDpi}
            disabled={isRunning}
          />

          <QueuePanel
            jobs={jobs}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onRemove={handleRemove}
            onDownload={handleDownload}
          />
        </div>

        <div className="right-col">
          <PreviewInspector job={selectedJob} onDownload={handleDownload} />
          {showLogs && <ActivityLog logs={logs} />}
        </div>
      </main>
    </div>
  );
}
