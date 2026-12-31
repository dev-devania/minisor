import React from 'react';

interface TopBarProps {
  totalJobs: number;
  doneJobs: number;
  queuedCount: number;
  isRunning: boolean;
  showLogs: boolean;
  onToggleLogs: () => void;
  onRunQueue: () => void;
  onClearDone: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  totalJobs,
  doneJobs,
  queuedCount,
  isRunning,
  showLogs,
  onToggleLogs,
  onRunQueue,
  onClearDone,
}) => {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-badge">OFFLINE</span>
        <div>
          <h1>DocShrink</h1>
          <p>
            Kompres PDF, DOCX, XLSX, PPTX ·{' '}
            <strong>Mode Preview Web</strong> (download masih simulasi)
          </p>
        </div>
      </div>

      <div className="controls">
        <span className="summary-pill">
          Selesai {doneJobs}/{totalJobs}
        </span>

        <button
          className="btn primary"
          onClick={onRunQueue}
          disabled={isRunning || queuedCount === 0}
        >
          {isRunning ? 'Memproses...' : `Kompres Semua (${queuedCount})`}
        </button>

        <button
          className="btn ghost"
          onClick={onClearDone}
          disabled={isRunning || doneJobs === 0}
        >
          Bersihkan Selesai
        </button>

        <button className="btn ghost" onClick={onToggleLogs}>
          {showLogs ? 'Sembunyikan Log' : 'Lihat Log'}
        </button>
      </div>
    </header>
  );
};
