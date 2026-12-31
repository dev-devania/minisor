export type SupportedFormat = 'PDF' | 'DOCX' | 'XLSX' | 'PPTX';

export type CompressionPreset = 'balanced' | 'sharp' | 'max';

export type JobStatus = 'queued' | 'processing' | 'done' | 'error';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

export interface CompressionJob {
  id: string;
  name: string;
  format: SupportedFormat;
  originalSize: number; // bytes
  estimatedSize: number; // bytes
  compressedSize?: number; // bytes
  ratioPercent?: number;
  status: JobStatus;
  progress: number; // 0 - 100
  preset: CompressionPreset;
  sourcePath?: string;
  imageDpi?: number;
  preserveVectors: boolean;
  notes: string;
}
