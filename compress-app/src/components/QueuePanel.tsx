import React from 'react';
import { CompressionJob } from '../types/compression';
import { formatBytes } from '../services/compressorAdapter';

interface QueuePanelProps {
  jobs: CompressionJob[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onDownload: (job: CompressionJob) => void;
}

const STATUS_TEXT: Record<CompressionJob['status'], string> = {
  queued: 'Menunggu',
  processing: 'Memproses',
  done: 'Selesai',
  error: 'Gagal',
};

export const QueuePanel: React.FC<QueuePanelProps> = ({
  jobs,
  selectedId,
  onSelect,
  onRemove,
  onDownload,
}) => {
  return (
    <section className="panel queue-panel">
      <div className="panel-header">
        <h2>3. Daftar File</h2>
        <span>{jobs.length} file</span>
      </div>

      {jobs.length === 0 ? (
        <div className="empty-state">
          Belum ada file. Tarik file ke kotak di atas untuk mulai.
        </div>
      ) : (
        <ul className="job-list">
          {jobs.map((job) => {
            const outputSize = job.compressedSize ?? job.estimatedSize;
            return (
              <li
                key={job.id}
                className={`job-item ${job.id === selectedId ? 'selected' : ''}`}
                onClick={() => onSelect(job.id)}
              >
                <div className="job-top">
                  <span className="fmt-tag">{job.format}</span>
                  <span className="job-name" title={job.name}>
                    {job.name}
                  </span>
                  <span className={`status-pill status-${job.status}`}>
                    {STATUS_TEXT[job.status]}
                  </span>
                </div>

                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${job.progress}%` }} />
                </div>

                <div className="job-meta">
                  <span>
                    {formatBytes(job.originalSize)} → {formatBytes(outputSize)}
                    {job.ratioPercent ? ` (hemat ${job.ratioPercent}%)` : ' (perkiraan)'}
                  </span>

                  <div className="job-actions" onClick={(e) => e.stopPropagation()}>
                    {job.status === 'done' && (
                      <button
                        type="button"
                        className="btn small primary"
                        onClick={() => onDownload(job)}
                      >
                        Download Preview
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => onRemove(job.id)}
                      aria-label={`Hapus ${job.name}`}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
