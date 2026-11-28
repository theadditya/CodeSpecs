import React from 'react';
import { useWorkbenchStore } from '../../store/workbenchStore';

export const ConsolePanel: React.FC = () => {
  const { stdin, setStdin, trace, currentStepIdx } = useWorkbenchStore();
  const activeStep = trace?.steps[currentStepIdx];

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 12, height: '100%' }}>
      <div>
        <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginBottom: 4 }}>
          Standard Input (stdin)
        </div>
        <textarea
          className="mono"
          value={stdin}
          onChange={(e) => setStdin(e.target.value)}
          placeholder="Optional input lines before tracing..."
          rows={3}
          style={{
            width: '100%',
            resize: 'vertical',
            background: '#0D0F12',
            border: '1px solid var(--border-hairline)',
            borderRadius: 4,
            color: 'var(--text-primary)',
            padding: 8,
            fontSize: 11.5,
            outline: 'none'
          }}
        />
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginBottom: 4 }}>
          Output up to Step {trace?.steps.length ? currentStepIdx + 1 : 0}
        </div>
        <pre
          className="mono"
          style={{
            flex: 1,
            margin: 0,
            padding: 10,
            overflow: 'auto',
            background: '#0D0F12',
            border: '1px solid var(--border-hairline)',
            borderRadius: 4,
            color: trace?.compileError ? '#FCA5A5' : '#A7F3D0',
            fontSize: 11.5,
            whiteSpace: 'pre-wrap'
          }}
        >
          {trace?.compileError
            ? trace.compileError
            : activeStep?.stdout || '(no output yet)'}
        </pre>
      </div>
    </div>
  );
};
