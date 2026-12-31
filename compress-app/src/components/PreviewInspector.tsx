import React from 'react';
import { CompressionJob } from '../types/compression';
import { formatBytes, getPresetLabel } from '../services/compressorAdapter';

interface PreviewInspectorProps {
  job: CompressionJob | null;
  onDownload: (job: CompressionJob) => void;
}

export const PreviewInspector: React.FC<PreviewInspectorProps> = ({ job, onDownload }) => {
  if (!job) {
    return (
      <section className="panel preview-panel">
        <div className="panel-header">
          <h2>Ringkasan File</h2>
        </div>
        <div className="empty-state">
          Klik salah satu file di daftar untuk lihat estimasi hematnya.
        </div>
      </section>
    );
  }

  const finalSize = job.compressedSize ?? job.estimatedSize;
  const saved = Math.max(0, job.originalSize - finalSize);

  return (
    <section className="panel preview-panel">
      <div className="panel-header">
        <h2>Ringkasan File</h2>
        <span className="mono">{job.format}</span>
      </div>

      <p className="selected-filename" title={job.name}>
        {job.name}
      </p>

      <div className="comparison-grid">
        <div className="preview-card">
          <div className="card-title">Sebelum</div>
          <div className="metric">{formatBytes(job.originalSize)}</div>
        </div>

        <div className="preview-card">
          <div className="card-title">Sesudah {job.compressedSize ? '' : '(estimasi)'}</div>
          <div className="metric accent">{formatBytes(finalSize)}</div>
        </div>
      </div>

      <dl className="spec-list">
        <div>
          <dt>Perkiraan hemat</dt>
          <dd>{formatBytes(saved)}</dd>
        </div>
        <div>
          <dt>Level</dt>
          <dd>{getPresetLabel(job.preset)}</dd>
        </div>
        <div>
          <dt>Target gambar</dt>
          <dd>{job.imageDpi} DPI</dd>
        </div>
      </dl>

      <button
        type="button"
        className="btn primary full-width"
        disabled={job.status !== 'done'}
        onClick={() => onDownload(job)}
      >
        {job.status === 'done'
          ? 'Download File Preview (.compressed-preview)'
          : 'Jalankan "Kompres Semua" dulu'}
      </button>

      <p className="helper-note">
        Catatan: di mode browser ini, file yang terunduh masih berupa catatan simulasi.
        Kompresi file asli baru aktif setelah build Tauri (Rust) jalan di CI/CD.
      </p>
    </section>
  );
};
