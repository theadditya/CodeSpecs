import React from 'react';
import type { TraceStep } from '../../../shared/traceSchema';
import { formatValueShort } from '../../../engine/diffEngine';

interface Props {
  step: TraceStep;
}

export const KeyValueLens: React.FC<Props> = ({ step }) => {
  const kvs = Object.values(step.heap).filter((o) => o.shape === 'map' || o.shape === 'set');

  if (kvs.length === 0) {
    return (
      <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
        No Maps, Dictionaries, or Sets active at this step.
      </div>
    );
  }

  const findName = (id: string) => {
    for (const f of step.stack) {
      for (const [k, v] of Object.entries(f.locals)) {
        if (v.kind === 'ref' && v.id === id) return k;
      }
    }
    return id;
  };

  return (
    <div style={{ padding: 24, display: 'flex', flexWrap: 'wrap', gap: 18 }}>
      {kvs.map((obj) => (
        <div
          key={obj.id}
          style={{
            background: '#13161B',
            border: '1px solid var(--border-hairline)',
            borderRadius: 6,
            padding: 14,
            minWidth: 260
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="mono" style={{ fontWeight: 600 }}>{findName(obj.id)}</span>
            <span className="cs-badge">{obj.typeName}</span>
          </div>

          {obj.shape === 'map' ? (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <th align="left" style={{ padding: '4px 6px', fontSize: 10.5 }}>KEY</th>
                  <th align="left" style={{ padding: '4px 6px', fontSize: 10.5 }}>VALUE</th>
                </tr>
              </thead>
              <tbody>
                {(obj.entries ?? []).map((ent, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid #1C2028' }}>
                    <td className="mono" style={{ padding: '5px 6px', color: '#93C5FD' }}>
                      {formatValueShort(ent.key)}
                    </td>
                    <td className="mono" style={{ padding: '5px 6px' }}>
                      {formatValueShort(ent.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {(obj.elements ?? []).map((el, idx) => (
                <span key={idx} className="cs-badge" style={{ color: '#E6EDF3', padding: '4px 8px' }}>
                  {formatValueShort(el)}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
