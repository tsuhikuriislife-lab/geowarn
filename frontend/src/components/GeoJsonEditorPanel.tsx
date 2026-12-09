import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  Upload,
  Wand2,
} from 'lucide-react';
import type { GeoMetrics, ValidationIssue } from '../types/geowarn';

interface GeoJsonEditorPanelProps {
  text: string;
  onChangeText: (value: string) => void;
  valid: boolean;
  issues: ValidationIssue[];
  metrics: GeoMetrics;
  onFormat: () => void;
  onExport: () => void;
  onImportFile: (content: string, fileName: string) => void;
}

export function GeoJsonEditorPanel({
  text,
  onChangeText,
  valid,
  issues,
  metrics,
  onFormat,
  onExport,
  onImportFile,
}: GeoJsonEditorPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportFile(reader.result, file.name);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      className={`editor-pane ${isDragging ? 'drag-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFile(e.dataTransfer.files[0]);
      }}
    >
      {/* Turf.js Geospatial Metrics Bar */}
      <div className="metrics-strip">
        <div className="metric-chip">
          <span className="metric-label">Features</span>
          <span className="metric-value">{metrics.featureCount}</span>
        </div>
        <div className="metric-chip">
          <span className="metric-label">Hazard Area</span>
          <span className="metric-value">{metrics.totalAreaKm2} km²</span>
        </div>
        <div className="metric-chip">
          <span className="metric-label">Waterways</span>
          <span className="metric-value">{metrics.totalWaterwayKm} km</span>
        </div>
        <div className="metric-chip">
          <span className="metric-label">Geom</span>
          <span className="metric-value">
            {metrics.polygons}P / {metrics.lines}L / {metrics.points}Pt
          </span>
        </div>
      </div>

      {metrics.bbox && (
        <div className="bbox-bar">
          <span>BBox (WGS84):</span>
          <code>
            [{metrics.bbox.map((v) => v.toFixed(4)).join(', ')}]
          </code>
        </div>
      )}

      {/* Editor Actions */}
      <div className="editor-toolbar">
        <div className={`validation-pill ${valid ? 'pill-ok' : 'pill-err'}`}>
          {valid ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
          <span>
            {valid
              ? issues.length > 0
                ? `Valid GeoJSON (${issues.length} hints)`
                : 'Valid GeoJSON'
              : `${issues.length} validation error(s)`}
          </span>
        </div>

        <div className="editor-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn-sm"
            onClick={() => fileInputRef.current?.click()}
            title="Import .geojson or .json file"
          >
            <Upload size={13} />
            <span>Import</span>
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={onFormat}
            disabled={!valid}
            title="Format / Prettify GeoJSON"
          >
            <Wand2 size={13} />
            <span>Format</span>
          </button>
          <button
            type="button"
            className="btn-sm btn-primary"
            onClick={onExport}
            title="Export .geojson file"
          >
            <Download size={13} />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Live GeoJSON Code Editor */}
      <div className="code-editor-wrapper">
        <textarea
          aria-label="Live GeoJSON code editor"
          className="code-editor"
          spellCheck={false}
          value={text}
          onChange={(e) => onChangeText(e.target.value)}
          placeholder="Paste or drop a .geojson FeatureCollection here..."
        />
        {isDragging && (
          <div className="drop-overlay">
            <FileCode2 size={28} />
            <span>Drop .geojson file to load into map &amp; editor</span>
          </div>
        )}
      </div>

      {/* GeoJSONHint Diagnostics */}
      {issues.length > 0 && (
        <div className="issues-panel">
          {issues.slice(0, 8).map((issue, idx) => (
            <div key={`${issue.line}-${idx}`} className={`issue-row issue-${issue.level}`}>
              <span className="issue-line">L{issue.line}</span>
              <span>{issue.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
