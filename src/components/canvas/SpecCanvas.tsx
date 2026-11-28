import React, { useRef, useState } from 'react';
import { Columns2, Download, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { getActiveStepAndDiff, useWorkbenchStore } from '../../store/workbenchStore';
import type { GraphSubMode, LensId } from '../../engine/lensRegistry';
import { PointerGraphLens } from './lenses/PointerGraphLens';
import { SequenceLens } from './lenses/SequenceLens';
import { ContainerLens } from './lenses/ContainerLens';
import { MatrixLens } from './lenses/MatrixLens';
import { KeyValueLens } from './lenses/KeyValueLens';
import { RecursionTreeLens } from './lenses/RecursionTreeLens';

const ALL_LENSES: Array<{ id: LensId; label: string }> = [
  { id: 'pointer-graph', label: 'Pointer Graph' },
  { id: 'sequence', label: 'Sequence' },
  { id: 'matrix', label: 'Matrix' },
  { id: 'container', label: 'Container' },
  { id: 'key-value', label: 'Key-Value' },
  { id: 'recursion-tree', label: 'Call Tree' }
];

export const SpecCanvas: React.FC = () => {
  const state = useWorkbenchStore();
  const {
    trace,
    currentStepIdx,
    activeLens,
    splitLens,
    graphModeOverride,
    sequenceStyle,
    setActiveLens,
    setSplitLens,
    setGraphModeOverride,
    setSequenceStyle
  } = state;

  const { step, diff, detectedLenses, resolvedLens } = getActiveStepAndDiff(state);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const svgRef = useRef<SVGSVGElement>(null);

  const handlePanStart = (e: React.MouseEvent<HTMLDivElement>) => {
    // Use the middle mouse button so ordinary clicks and text selection remain natural.
    if (e.button !== 1) return;
    const startX = e.clientX - pan.x;
    const startY = e.clientY - pan.y;
    const onMove = (ev: MouseEvent) => setPan({ x: ev.clientX - startX, y: ev.clientY - startY });
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleExportSvg = async () => {
    if (!svgRef.current || !window.codespecs) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgRef.current);
    await window.codespecs.exportSvg({ svg: raw, defaultName: 'codespecs-diagram.svg' });
  };

  const renderLens = (lensId: LensId) => {
    if (!step) {
      return (
        <div
          style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            color: 'var(--text-secondary)'
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
            CodeSpecs Canvas Ready
          </div>
          <div style={{ fontSize: 12 }}>
            Click <strong style={{ color: '#93C5FD' }}>Trace Code</strong> (F5) to execute and inspect memory structures step by step.
          </div>
          {trace?.compileError && (
            <pre
              className="mono"
              style={{
                marginTop: 10,
                padding: 12,
                maxWidth: 560,
                whiteSpace: 'pre-wrap',
                background: 'rgba(239,68,68,0.1)',
                border: '1px solid rgba(239,68,68,0.35)',
                borderRadius: 5,
                color: '#FCA5A5',
                fontSize: 11.5
              }}
            >
              {trace.compileError}
            </pre>
          )}
        </div>
      );
    }

    switch (lensId) {
      case 'pointer-graph':
        return <PointerGraphLens step={step} diff={diff} modeOverride={graphModeOverride} svgRef={svgRef} />;
      case 'sequence':
        return <SequenceLens step={step} diff={diff} styleMode={sequenceStyle} />;
      case 'container':
        return <ContainerLens step={step} diff={diff} />;
      case 'matrix':
        return <MatrixLens step={step} diff={diff} />;
      case 'key-value':
        return <KeyValueLens step={step} />;
      case 'recursion-tree':
        return <RecursionTreeLens steps={trace?.steps ?? []} currentStepIdx={currentStepIdx} />;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Lens Header Toolbar */}
      <div className="cs-pane-header" style={{ gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, overflowX: 'auto' }}>
          <button
            className={`cs-tab ${activeLens === 'auto' ? 'active' : ''}`}
            onClick={() => setActiveLens('auto')}
            title="Auto-select best lens for current memory state"
          >
            Auto ({detectedLenses[0]?.label ?? 'Graph'})
          </button>
          {ALL_LENSES.map((l) => {
            const detected = detectedLenses.some((d) => d.id === l.id);
            return (
              <button
                key={l.id}
                className={`cs-tab ${activeLens === l.id ? 'active' : ''}`}
                onClick={() => setActiveLens(l.id)}
                style={{ opacity: detected || activeLens === l.id ? 1 : 0.55 }}
              >
                {l.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {resolvedLens === 'pointer-graph' && (
            <select
              className="cs-select"
              value={graphModeOverride}
              onChange={(e) => setGraphModeOverride(e.target.value as GraphSubMode | 'auto')}
              title="Layout Topology"
            >
              <option value="auto">Layout: Auto</option>
              <option value="chain">Layout: Linked Chain</option>
              <option value="tree">Layout: Tree</option>
              <option value="graph">Layout: Graph</option>
            </select>
          )}

          {resolvedLens === 'sequence' && (
            <select
              className="cs-select"
              value={sequenceStyle}
              onChange={(e) => setSequenceStyle(e.target.value as 'cells' | 'bars')}
            >
              <option value="cells">Cells</option>
              <option value="bars">Bars</option>
            </select>
          )}

          <button
            className={`cs-btn cs-btn-icon ${splitLens ? 'cs-btn-active' : ''}`}
            onClick={() => setSplitLens(splitLens ? null : 'recursion-tree')}
            title="Toggle Split Dual Lens"
          >
            <Columns2 size={13} />
          </button>

          <button className="cs-btn cs-btn-icon" onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))} title="Zoom Out">
            <ZoomOut size={13} />
          </button>
          <span className="mono" style={{ fontSize: 10.5, minWidth: 34, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button className="cs-btn cs-btn-icon" onClick={() => setZoom((z) => Math.min(2.2, z + 0.15))} title="Zoom In">
            <ZoomIn size={13} />
          </button>
          <button
            className="cs-btn cs-btn-icon"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="Reset View"
          >
            <Maximize2 size={13} />
          </button>
          <button
            className="cs-btn cs-btn-icon"
            onClick={() => void handleExportSvg()}
            disabled={!step || resolvedLens !== 'pointer-graph'}
            title={resolvedLens === 'pointer-graph' && step ? 'Export Diagram SVG' : 'SVG export is available for a traced pointer graph'}
          >
            <Download size={13} />
          </button>
        </div>
      </div>

      {/* Main + Optional Split Lens Body */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div
          className="cs-canvas-wrap"
          onMouseDown={handlePanStart}
          style={{ cursor: 'default' }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              overflow: 'auto',
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0'
            }}
          >
            {renderLens(resolvedLens)}
          </div>

          {step?.error && (
            <div
              className="mono"
              style={{
                position: 'absolute',
                bottom: 12,
                left: 12,
                right: 12,
                padding: '8px 12px',
                borderRadius: 5,
                background: 'rgba(127, 29, 29, 0.92)',
                border: '1px solid #EF4444',
                color: '#FEE2E2',
                fontSize: 11.5
              }}
            >
              Fault at line {step.error.line}: {step.error.message}
            </div>
          )}
        </div>

        {splitLens && (
          <div
            style={{
              height: '38%',
              borderTop: '1px solid var(--border-hairline)',
              display: 'flex',
              flexDirection: 'column',
              background: '#0C0E12'
            }}
          >
            <div className="cs-pane-header">
              <span>Secondary Lens</span>
              <select
                className="cs-select"
                value={splitLens}
                onChange={(e) => setSplitLens(e.target.value as LensId)}
              >
                {ALL_LENSES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ flex: 1, overflow: 'auto' }}>{renderLens(splitLens)}</div>
          </div>
        )}
      </div>
    </div>
  );
};
