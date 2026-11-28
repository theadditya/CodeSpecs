import React, { useRef } from 'react';
import { useWorkbenchStore } from '../../store/workbenchStore';

export const TimelineBar: React.FC = () => {
  const { trace, currentStepIdx, breakpoints, setStepIdx } = useWorkbenchStore();
  const trackRef = useRef<HTMLDivElement>(null);

  const steps = trace?.steps ?? [];
  const total = steps.length;
  const pct = total > 1 ? (currentStepIdx / (total - 1)) * 100 : 0;

  const scrubFromPointer = (clientX: number) => {
    if (!trackRef.current || total <= 1) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setStepIdx(Math.round(ratio * (total - 1)));
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    scrubFromPointer(e.clientX);
    const onMove = (ev: MouseEvent) => scrubFromPointer(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const activeStep = steps[currentStepIdx];

  return (
    <div className="cs-timeline">
      <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 96 }}>
        {activeStep ? `Line ${activeStep.line} · ${activeStep.event}` : 'No trace loaded'}
      </div>

      <div
        ref={trackRef}
        className="cs-timeline-track"
        onMouseDown={handleMouseDown}
        title="Scrub execution timeline"
      >
        <div className="cs-timeline-rail">
          <div className="cs-timeline-fill" style={{ width: `${pct}%` }} />
        </div>

        {/* Event & Breakpoint Markers (sampled if dense) */}
        {total > 1 &&
          steps.map((s, idx) => {
            const isBp = breakpoints.has(s.line);
            const isErr = s.event === 'error';
            const isCall = s.event === 'call';
            if (!isBp && !isErr && !(isCall && total < 250)) return null;
            const left = `${(idx / (total - 1)) * 100}%`;
            const color = isErr ? '#EF4444' : isBp ? '#F59E0B' : '#3B82F6';
            return (
              <div
                key={idx}
                style={{
                  position: 'absolute',
                  left,
                  top: 2,
                  width: 3,
                  height: isErr || isBp ? 16 : 6,
                  background: color,
                  borderRadius: 1,
                  transform: 'translateX(-50%)',
                  pointerEvents: 'none',
                  opacity: 0.85
                }}
              />
            );
          })}

        {total > 0 && <div className="cs-timeline-thumb" style={{ left: `${pct}%` }} />}
      </div>

      <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', gap: 10 }}>
        {trace?.truncatedReason === 'step_limit' && (
          <span style={{ color: 'var(--accent-amber)' }}>Truncated at step cap</span>
        )}
        {trace?.durationMs !== undefined && <span>{trace.durationMs}ms</span>}
        <span>←/→ Step · Space Play · F5 Trace</span>
      </div>
    </div>
  );
};
