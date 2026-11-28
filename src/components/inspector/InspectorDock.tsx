import React from 'react';
import { getActiveStepAndDiff, useWorkbenchStore } from '../../store/workbenchStore';
import { VariablesPanel } from './VariablesPanel';
import { DiffLogPanel } from './DiffLogPanel';
import { ConsolePanel } from './ConsolePanel';

export const InspectorDock: React.FC = () => {
  const state = useWorkbenchStore();
  const { inspectorTab, setInspectorTab, currentStepIdx } = state;
  const { step, diff } = getActiveStepAndDiff(state);

  const mutationCount =
    diff.createdObjectIds.size +
    diff.mutatedFields.length +
    diff.mutatedArrayIndices.length +
    diff.movedPointers.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="cs-pane-header">
        <div className="cs-tabs">
          <button
            className={`cs-tab ${inspectorTab === 'variables' ? 'active' : ''}`}
            onClick={() => setInspectorTab('variables')}
            title="Stack and local variables"
          >
            Locals
          </button>
          <button
            className={`cs-tab ${inspectorTab === 'diffs' ? 'active' : ''}`}
            onClick={() => setInspectorTab('diffs')}
            title="Changes between execution steps"
          >
            Changes {mutationCount > 0 ? `(${mutationCount})` : ''}
          </button>
          <button
            className={`cs-tab ${inspectorTab === 'console' ? 'active' : ''}`}
            onClick={() => setInspectorTab('console')}
            title="Program input and output"
          >
            I/O
          </button>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {inspectorTab === 'variables' && <VariablesPanel step={step} />}
        {inspectorTab === 'diffs' && <DiffLogPanel diff={diff} stepIdx={currentStepIdx} />}
        {inspectorTab === 'console' && <ConsolePanel />}
      </div>
    </div>
  );
};
