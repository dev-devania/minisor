import { useMemo, useState } from 'react';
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
  runLocalCompressionSimulation,
} from './services/compressorAdapter';

const sourceFilesMap = new Map<string, File>();

function nowTime(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

export default function App() {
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
      message: 'Mode preview web aktif. Download berupa simulasi sampai build Tauri siap.',
    },
  ]);

  const appendLog = (level: LogEntry['level'], message: string) => {
    setLogs((prev) => [
      { id: `${Date.now()}-${Math.random()}`, timestamp: nowTime(), level, message },
      ...prev.slice(0, 120),
    ]);
  };

  const handleFilesAdded = (files: File[]) => {
    const accepted: CompressionJob[] = [];

    for (const file of files) {
      const format = detectFormat(file.name);
      if (!format) {
        appendLog('warn', `File dilewati (tidak didukung): ${file.name}`);
        continue;
      }

      const id = `${file.name}-${Date.now()}-${Math.random()}`;
      sourceFilesMap.set(id, file);

      const estimatedSize = estimateOutputSize(file.size, format, preset, imageDpi);
      accepted.push({
        id,
        name: file.name,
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
            ? 'Optimasi stream & gambar'
            : 'Optimasi media di dalam arsip dokumen',
      });
    }

    if (accepted.length > 0) {
      setJobs((prev) => [...prev, ...accepted]);
      setSelectedId((prev) => prev ?? accepted[0].id);
      appendLog('info', `${accepted.length} file ditambahkan ke antrean.`);
    }
  };

  const handleRunQueue = async () => {
    setIsRunning(true);
    appendLog('info', `Mulai kompresi (${preset}, ${imageDpi} DPI)...`);

    const snapshot = [...jobs];
    for (const job of snapshot) {
      if (job.status !== 'queued') continue;

      const sourceFile: File | undefined = sourceFilesMap.get(job.id);

      setJobs((prev) =>
        prev.map((j) => (j.id === job.id ? { ...j, status: 'processing', progress: 5 } : j))
      );

      try {
        const result = await runLocalCompressionSimulation(
          job,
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
                  status: 'done',
                  progress: 100,
                  compressedSize: result.compressedSize,
                  ratioPercent: result.ratioPercent,
                }
              : j
          )
        );
        appendLog(
          'success',
          `${job.name}: ${formatBytes(job.originalSize)} → ${formatBytes(result.compressedSize)} (-${result.ratioPercent}%)`
        );
      } catch {
        setJobs((prev) =>
          prev.map((j) => (j.id === job.id ? { ...j, status: 'error' } : j))
        );
        appendLog('error', `Gagal memproses ${job.name}`);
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
            <DropZone onFilesAdded={handleFilesAdded} />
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
