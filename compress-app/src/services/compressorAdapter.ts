import { CompressionJob, CompressionPreset, SupportedFormat } from '../types/compression';

export function detectFormat(fileName: string): SupportedFormat | null {
  const ext = fileName.split('.').pop()?.toUpperCase();
  if (ext === 'PDF' || ext === 'DOCX' || ext === 'XLSX' || ext === 'PPTX') {
    return ext;
  }
  return null;
}

export function estimateOutputSize(
  originalSize: number,
  format: SupportedFormat,
  preset: CompressionPreset
): number {
  const presetFactor: Record<CompressionPreset, number> = {
    sharp: 0.78,
    balanced: 0.56,
    max: 0.36,
  };

  const formatBias: Record<SupportedFormat, number> = {
    PDF: 0.92,
    PPTX: 0.88,
    DOCX: 0.96,
    XLSX: 1.02,
  };

  return Math.max(1024, Math.round(originalSize * presetFactor[preset] * formatBias[format]));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function getPresetLabel(preset: CompressionPreset): string {
  switch (preset) {
    case 'sharp':
      return 'Tajam (Prioritas Kualitas)';
    case 'balanced':
      return 'Seimbang (Rekomendasi)';
    case 'max':
      return 'Ukuran Terkecil';
  }
}

export async function runLocalCompressionSimulation(
  job: CompressionJob,
  onProgress: (progress: number) => void
): Promise<{ compressedSize: number; ratioPercent: number }> {
  const steps = [18, 42, 70, 91, 100];
  for (const p of steps) {
    await new Promise((r) => setTimeout(r, 170));
    onProgress(p);
  }

  const variance = 0.94 + Math.random() * 0.12;
  const compressedSize = Math.max(1024, Math.round(job.estimatedSize * variance));
  const ratioPercent = Math.max(
    1,
    Math.round(((job.originalSize - compressedSize) / job.originalSize) * 100)
  );

  return { compressedSize, ratioPercent };
}

/**
 * Mode browser (`npm run dev`): mengunduh file placeholder berlabel simulasi
 * agar alur save/export bisa dites sebelum engine Rust Tauri aktif di CI/CD.
 */
export function downloadSimulatedFile(job: CompressionJob): string {
  const dotIdx = job.name.lastIndexOf('.');
  const base = dotIdx > 0 ? job.name.slice(0, dotIdx) : job.name;
  const ext = dotIdx > 0 ? job.name.slice(dotIdx) : '';
  const outputName = `${base}.compressed-preview${ext || '.txt'}`;

  const content = [
    'DOCSHRINK STUDIO - BROWSER PREVIEW EXPORT',
    '----------------------------------------',
    'Catatan: Engine kompresi Rust asli belum aktif di mode browser ini.',
    `Nama file asal : ${job.name}`,
    `Format         : ${job.format}`,
    `Preset         : ${getPresetLabel(job.preset)}`,
    `Ukuran asal    : ${formatBytes(job.originalSize)}`,
    `Estimasi hasil : ${formatBytes(job.compressedSize ?? job.estimatedSize)}`,
  ].join('\n');

  const blob = new Blob([content], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = outputName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return outputName;
}
