import React, { useState } from 'react';
import type { TraceStep, ValueRef } from '../../shared/traceSchema';
import { formatValueShort } from '../../engine/diffEngine';

interface Props {
  step: TraceStep | undefined;
}

export const VariablesPanel: React.FC<Props> = ({ step }) => {
  const [bitInspectedVar, setBitInspectedVar] = useState<string | null>(null);

  if (!step) {
    return (
      <div style={{ padding: 14, color: 'var(--text-muted)' }}>
        Run trace to inspect call stack frames and variables.
      </div>
    );
  }

  const renderValue = (key: string, val: ValueRef) => {
    if (val.kind === 'ref' && step.heap[val.id]) {
      const obj = step.heap[val.id];
      return (
        <span className="mono" style={{ color: '#93C5FD' }}>
          {obj.typeName} <span style={{ color: 'var(--text-muted)' }}>({obj.id})</span>
        </span>
      );
    }

    const isInt = val.kind === 'primitive' && val.type === 'int' && typeof val.value === 'number';
    const isBitOpen = isInt && bitInspectedVar === key;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            className="mono"
            style={{
              color:
                val.kind === 'null'
                  ? 'var(--text-muted)'
                  : val.kind === 'primitive' && val.type === 'string'
                  ? '#A7F3D0'
                  : '#E6EDF3'
            }}
          >
            {formatValueShort(val)}
          </span>
          {isInt && (
            <button
              className="cs-btn"
              style={{ height: 18, padding: '0 4px', fontSize: 9.5 }}
              onClick={() => setBitInspectedVar(isBitOpen ? null : key)}
              title="Toggle Hex / 16-bit Binary"
            >
              0b
            </button>
          )}
        </div>
        {isBitOpen && isInt && (
          <div
            className="mono"
            style={{
              fontSize: 10,
              color: '#22D3EE',
              background: '#0D0F12',
              border: '1px solid var(--border-hairline)',
              borderRadius: 3,
              padding: '2px 5px'
            }}
          >
            0x{((val.value as number) >>> 0).toString(16).toUpperCase()} ·{' '}
            {((val.value as number) >>> 0).toString(2).padStart(16, '0').replace(/(.{4})/g, '$1 ').trim()}
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {[...step.stack].reverse().map((frame, revIdx) => {
        const isActive = revIdx === 0;
        const locals = Object.entries(frame.locals);
        return (
          <div
            key={frame.frameId}
            style={{
              border: `1px solid ${isActive ? 'rgba(59,130,246,0.45)' : 'var(--border-hairline)'}`,
              borderRadius: 5,
              background: '#13161B',
              overflow: 'hidden'
            }}
          >
            <div
              style={{
                padding: '6px 9px',
                background: isActive ? 'rgba(59,130,246,0.1)' : '#191D24',
                borderBottom: '1px solid var(--border-hairline)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <span className="mono" style={{ fontWeight: 600, fontSize: 11.5 }}>
                {frame.fnName}()
              </span>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                line {frame.line}
              </span>
            </div>

            {locals.length === 0 ? (
              <div className="mono" style={{ padding: '8px 9px', fontSize: 11, color: 'var(--text-muted)' }}>
                (no locals)
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {locals.map(([k, v]) => (
                  <div
                    key={k}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      padding: '5px 9px',
                      borderBottom: '1px solid #1B1F27',
                      gap: 10
                    }}
                  >
                    <span className="mono" style={{ color: '#8B949E', fontSize: 11.5 }}>
                      {k}
                    </span>
                    {renderValue(`${frame.frameId}:${k}`, v)}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
