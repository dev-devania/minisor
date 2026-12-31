import type { CompressionJob, CompressionPreset, SupportedFormat } from '../types/compression';

export type CompressionPresetId = 'balanced' | 'high_quality' | 'max_compact';
export type RustPresetKey = 'quality' | 'balanced' | 'max';

export interface CompressRequest {
  file?: File;
  job?: CompressionJob;
  preset: CompressionPreset | CompressionPresetId;
  imageDpi: number;
  outputPath?: string;
}

export interface CompressResult {
  mode: 'browser-preview' | 'tauri-native';
  originalBytes: number;
  compressedBytes: number;
  compressedSize: number;
  savedRatio: number;
  ratioPercent: number;
  outputName: string;
  outputPath?: string;
  blob?: Blob;
  appliedPreset?: string;
  fallbackUsed?: boolean;
  note: string;
}

export interface CompressorBackend {
  readonly mode: 'browser-preview' | 'tauri-native';
  compress(
    request: CompressRequest,
    onProgress?: (percent: number, stage: string) => void
  ): Promise<CompressResult>;
}

interface TauriInternals {
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternals['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
    .__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

export function isTauriRuntime(): boolean {
  return getTauriInvoke() !== null;
}

export function toRustPreset(preset: CompressionPreset | CompressionPresetId): RustPresetKey {
  const normalized = String(preset).trim().toLowerCase();
  if (
    normalized === 'high_quality' ||
    normalized === 'sharp' ||
    normalized === 'quality' ||
    normalized === 'high' ||
    normalized === 'tajam'
  ) {
    return 'quality';
  }
  if (
    normalized === 'max_compact' ||
    normalized === 'max' ||
    normalized === 'maximum' ||
    normalized === 'extreme' ||
    normalized === 'paling kecil'
  ) {
    return 'max';
  }
  return 'balanced';
}

function presetFactor(preset: CompressionPreset | CompressionPresetId, dpi = 150): number {
  const rustPreset = toRustPreset(preset);
  const base = rustPreset === 'quality' ? 0.82 : rustPreset === 'max' ? 0.48 : 0.65;
  const dpiScale = Math.min(1.12, Math.max(0.75, dpi / 150));
  return Math.min(0.95, Math.max(0.25, base * dpiScale));
}

function buildOutputName(originalName: string, isPreview: boolean): string {
  const dotIdx = originalName.lastIndexOf('.');
  const stem = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  const ext = dotIdx > 0 ? originalName.slice(dotIdx) : '';
  return isPreview ? `${stem}.compressed-preview${ext}` : `${stem}.compressed${ext}`;
}

export class BrowserPreviewBackend implements CompressorBackend {
  readonly mode = 'browser-preview' as const;

  async compress(
    request: CompressRequest,
    onProgress?: (percent: number, stage: string) => void
  ): Promise<CompressResult> {
    const steps: Array<[number, string, number]> = [
      [18, 'Membaca struktur file di browser...', 140],
      [52, 'Menghitung estimasi kompresi media...', 200],
      [86, 'Menyiapkan paket preview lokal...', 160],
      [100, 'Selesai (mode preview)', 80],
    ];

    for (const [pct, stage, delay] of steps) {
      onProgress?.(pct, stage);
      await new Promise((r) => setTimeout(r, delay));
    }

    const originalBytes = request.file?.size ?? request.job?.originalSize ?? 0;
    const compressedBytes = estimateOutputSize(
      originalBytes,
      request.job?.format ?? 'PDF',
      request.preset,
      request.imageDpi
    );
    const savedRatio =
      originalBytes > 0
        ? Math.max(0, (originalBytes - compressedBytes) / originalBytes)
        : 0;
    const ratioPercent = Math.round(savedRatio * 100);

    let blob: Blob | undefined;
    if (request.file) {
      const buffer = await request.file.arrayBuffer();
      blob = new Blob([buffer], {
        type: request.file.type || 'application/octet-stream',
      });
    }

    const sourceName = request.file?.name ?? request.job?.name ?? 'document';

    return {
      mode: this.mode,
      originalBytes,
      compressedBytes,
      compressedSize: compressedBytes,
      savedRatio,
      ratioPercent,
      outputName: buildOutputName(sourceName, true),
      blob,
      appliedPreset: toRustPreset(request.preset),
      fallbackUsed: true,
      note: 'Simulasi UI di browser: ukuran hasil adalah estimasi, bukan kompresi byte nyata.',
    };
  }
}

interface TauriCompressResponse {
  output_path: string;
  original_bytes: number;
  compressed_bytes: number;
  applied_preset?: string;
  fallback_used?: boolean;
  note?: string;
}

export class TauriInvokeBackend implements CompressorBackend {
  readonly mode = 'tauri-native' as const;

  async compress(
    request: CompressRequest,
    onProgress?: (percent: number, stage: string) => void
  ): Promise<CompressResult> {
    const invoke = getTauriInvoke();
    if (!invoke) {
      throw new Error('Tauri runtime tidak tersedia.');
    }

    const fileWithPath = request.file as (File & { path?: string }) | undefined;
    const inputPath = request.job?.sourcePath ?? fileWithPath?.path;
    if (!inputPath) {
      throw new Error('Path file lokal tidak ditemukan. Gunakan drag & drop native atau dialog Tauri.');
    }

    const rustPreset = toRustPreset(request.preset);
    onProgress?.(25, `Mengirim job ke engine Rust (${rustPreset})...`);

    const res = await invoke<TauriCompressResponse>('compress_document', {
      inputPath,
      outputPath: request.outputPath ?? null,
      preset: rustPreset,
      imageDpi: request.imageDpi,
    });

    onProgress?.(100, 'Kompresi native selesai');

    const savedRatio =
      res.original_bytes > 0
        ? Math.max(0, (res.original_bytes - res.compressed_bytes) / res.original_bytes)
        : 0;
    const ratioPercent = Math.round(savedRatio * 100);
    const sourceName = request.file?.name ?? request.job?.name ?? 'document';

    return {
      mode: this.mode,
      originalBytes: res.original_bytes,
      compressedBytes: res.compressed_bytes,
      compressedSize: res.compressed_bytes,
      savedRatio,
      ratioPercent,
      outputName: buildOutputName(sourceName, false),
      outputPath: res.output_path,
      appliedPreset: res.applied_preset ?? rustPreset,
      fallbackUsed: Boolean(res.fallback_used),
      note: res.note ?? 'Diproses secara lokal oleh Rust backend.',
    };
  }
}

export function createCompressorBackend(): CompressorBackend {
  return isTauriRuntime()
    ? new TauriInvokeBackend()
    : new BrowserPreviewBackend();
}

export function detectFormat(fileName: string): SupportedFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.docx')) return 'DOCX';
  if (lower.endsWith('.xlsx')) return 'XLSX';
  if (lower.endsWith('.pptx')) return 'PPTX';
  return 'PDF';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function getPresetLabel(preset: CompressionPreset | CompressionPresetId): string {
  const rustPreset = toRustPreset(preset);
  if (rustPreset === 'quality') return 'Tajam';
  if (rustPreset === 'max') return 'Paling Kecil';
  return 'Seimbang';
}

export function estimateOutputSize(
  originalBytes: number,
  format: SupportedFormat,
  preset: CompressionPreset | CompressionPresetId,
  imageDpi = 150
): number {
  const formatBonus = format === 'XLSX' ? 0.92 : format === 'PPTX' ? 0.95 : 1;
  const factor = presetFactor(preset, imageDpi) * formatBonus;
  return Math.max(1, Math.round(originalBytes * factor));
}

const previewBlobCache = new Map<string, { blob: Blob; fileName: string }>();

export function cachePreviewBlob(jobId: string, blob: Blob, fileName: string): void {
  previewBlobCache.set(jobId, { blob, fileName });
}

export function downloadSimulatedFile(job: CompressionJob): string {
  const cached = previewBlobCache.get(job.id);
  const fileName = cached?.fileName ?? buildOutputName(job.name, true);

  if (cached && typeof document !== 'undefined') {
    const url = URL.createObjectURL(cached.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return fileName;
}

export async function runLocalCompressionSimulation(
  job: CompressionJob,
  onProgress?: (progress: number, stage?: string) => void,
  file?: File
): Promise<CompressResult> {
  const backend = createCompressorBackend();
  const result = await backend.compress(
    {
      file,
      job,
      preset: job.preset,
      imageDpi: job.imageDpi ?? 150,
    },
    (percent, stage) => onProgress?.(percent, stage)
  );

  if (result.blob) {
    cachePreviewBlob(job.id, result.blob, result.outputName);
  }

  return result;
}
