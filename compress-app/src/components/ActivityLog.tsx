import React from 'react';
import { LogEntry } from '../types/compression';

interface ActivityLogProps {
  logs: LogEntry[];
}

export const ActivityLog: React.FC<ActivityLogProps> = ({ logs }) => {
  return (
    <section className="panel log-panel">
      <div className="panel-header">
        <h2>Execution Logs</h2>
        <span>{logs.length} entries</span>
      </div>
      <div className="log-stream">
        {logs.map((entry) => (
          <div key={entry.id} className={`log-row log-${entry.level}`}>
            <span className="mono">{entry.timestamp}</span>
            <span>{entry.message}</span>
          </div>
        ))}
      </div>
    </section>
  );
};
