import React, { useState } from 'react';
import { CompressionPreset } from '../types/compression';

interface PresetBarProps {
  preset: CompressionPreset;
  onPresetChange: (preset: CompressionPreset) => void;
  imageDpi: number;
  onDpiChange: (dpi: number) => void;
  disabled: boolean;
}

const PRESETS: Array<{
  id: CompressionPreset;
  title: string;
  desc: string;
  badge: string;
}> = [
  {
    id: 'sharp',
    title: 'Tajam',
    desc: 'Aman buat presentasi & cetak (~22% hemat)',
    badge: 'Kualitas tinggi',
  },
  {
    id: 'balanced',
    title: 'Seimbang',
    desc: 'Paling pas buat kirim email/WA (~44% hemat)',
    badge: 'Disarankan',
  },
  {
    id: 'max',
    title: 'Paling Kecil',
    desc: 'Agresif, cek dulu di preview (~64% hemat)',
    badge: 'Hemat maks',
  },
];

export const PresetBar: React.FC<PresetBarProps> = ({
  preset,
  onPresetChange,
  imageDpi,
  onDpiChange,
  disabled,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <section className="preset-section">
      <div className="section-row">
        <span className="step-label">2. Pilih level kompresi</span>
        <button
          type="button"
          className="link-btn"
          onClick={() => setShowAdvanced((v) => !v)}
        >
          {showAdvanced ? 'Tutup lanjutan' : 'Pengaturan lanjutan'}
        </button>
      </div>

      <div className="preset-grid">
        {PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            className={`preset-card ${preset === item.id ? 'active' : ''}`}
            onClick={() => onPresetChange(item.id)}
          >
            <div className="preset-top">
              <strong>{item.title}</strong>
              <span className="mini-badge">{item.badge}</span>
            </div>
            <p>{item.desc}</p>
          </button>
        ))}
      </div>

      {showAdvanced && (
        <div className="advanced-box">
          <label className="control-group">
            <span>Resolusi gambar (DPI)</span>
            <select
              value={imageDpi}
              disabled={disabled}
              onChange={(e) => onDpiChange(Number(e.target.value))}
            >
              <option value={300}>300 DPI (Cetak)</option>
              <option value={150}>150 DPI (Layar / Dokumen)</option>
              <option value={96}>96 DPI (Ukuran sangat kecil)</option>
            </select>
          </label>
        </div>
      )}
    </section>
  );
};
