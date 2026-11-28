import { create } from 'zustand';
import type { ExecutionTrace, LanguageId, ToolchainStatus } from '../shared/traceSchema';
import { computeStepDiff, type StepDiff } from '../engine/diffEngine';
import { detectLenses, parseSpecDirectives, type GraphSubMode, type LensDetection, type LensId } from '../engine/lensRegistry';
import { SNIPPET_LIBRARY } from '../templates/snippetLibrary';

export type InspectorTab = 'variables' | 'diffs' | 'console';

interface WorkbenchState {
  language: LanguageId;
  code: string;
  stdin: string;
  fileName: string;
  breakpoints: Set<number>;
  maxSteps: number;

  trace: ExecutionTrace | null;
  currentStepIdx: number;
  isRunning: boolean;
  runVersion: number;
  isPlaying: boolean;
  playbackSpeed: number; // 0.25 .. 4

  activeLens: LensId | 'auto';
  splitLens: LensId | null;
  graphModeOverride: GraphSubMode | 'auto';
  sequenceStyle: 'cells' | 'bars';
  inspectorTab: InspectorTab;

  toolchains: ToolchainStatus | null;

  // Derived helpers
  setLanguage: (lang: LanguageId) => void;
  setCode: (code: string) => void;
  setStdin: (stdin: string) => void;
  setFileName: (name: string) => void;
  toggleBreakpoint: (line: number) => void;
  loadTemplate: (templateId: string) => void;

  setTrace: (trace: ExecutionTrace | null) => void;
  setRunning: (running: boolean) => void;
  setStepIdx: (idx: number) => void;
  stepForward: () => void;
  stepBackward: () => void;
  togglePlay: () => void;
  setPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;

  setActiveLens: (lens: LensId | 'auto') => void;
  setSplitLens: (lens: LensId | null) => void;
  setGraphModeOverride: (mode: GraphSubMode | 'auto') => void;
  setSequenceStyle: (style: 'cells' | 'bars') => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setToolchains: (status: ToolchainStatus) => void;
  setMaxSteps: (maxSteps: number) => void;

  runCurrentCode: () => Promise<void>;
}

const defaultTemplate = SNIPPET_LIBRARY[0];

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  language: defaultTemplate.language,
  code: defaultTemplate.code,
  stdin: defaultTemplate.stdin ?? '',
  fileName: 'linked_list_insert.cpp',
  breakpoints: new Set<number>(),
  maxSteps: 1200,

  trace: null,
  currentStepIdx: 0,
  isRunning: false,
  runVersion: 0,
  isPlaying: false,
  playbackSpeed: 1,

  activeLens: 'auto',
  splitLens: null,
  graphModeOverride: 'auto',
  sequenceStyle: 'cells',
  inspectorTab: 'variables',

  toolchains: null,

  setLanguage: (language) => {
    const extMap: Record<LanguageId, string> = {
      c: 'main.c',
      cpp: 'main.cpp',
      python: 'main.py'
    };
    const match = SNIPPET_LIBRARY.find((t) => t.language === language);
    set({
      language,
      fileName: extMap[language],
      code: match ? match.code : get().code,
      trace: null,
      currentStepIdx: 0,
      isPlaying: false,
      isRunning: false,
      runVersion: get().runVersion + 1,
      breakpoints: new Set()
    });
  },
  setCode: (code) => set({
    code,
    trace: null,
    currentStepIdx: 0,
    isPlaying: false,
    isRunning: false,
    runVersion: get().runVersion + 1
  }),
  setStdin: (stdin) => set({
    stdin,
    trace: null,
    currentStepIdx: 0,
    isPlaying: false,
    isRunning: false,
    runVersion: get().runVersion + 1
  }),
  setFileName: (fileName) => set({ fileName }),
  toggleBreakpoint: (line) => {
    const next = new Set(get().breakpoints);
    if (next.has(line)) next.delete(line);
    else next.add(line);
    set({ breakpoints: next });
  },
  loadTemplate: (templateId) => {
    const tpl = SNIPPET_LIBRARY.find((t) => t.id === templateId);
    if (!tpl) return;
    const directives = parseSpecDirectives(tpl.code);
    set({
      language: tpl.language,
      code: tpl.code,
      stdin: tpl.stdin ?? '',
      fileName: `${tpl.id}.${tpl.language === 'cpp' ? 'cpp' : tpl.language === 'python' ? 'py' : 'c'}`,
      trace: null,
      currentStepIdx: 0,
      isPlaying: false,
      isRunning: false,
      runVersion: get().runVersion + 1,
      breakpoints: new Set(),
      activeLens: 'auto',
      graphModeOverride: 'auto',
      sequenceStyle: directives.sequenceStyle ?? 'cells'
    });
  },

  setTrace: (trace) => set({ trace, currentStepIdx: 0, isPlaying: false }),
  setRunning: (isRunning) => set({ isRunning }),
  setStepIdx: (idx) => {
    const total = get().trace?.steps.length ?? 0;
    if (total === 0) return;
    const clamped = Math.max(0, Math.min(idx, total - 1));
    set({ currentStepIdx: clamped, isPlaying: false });
  },
  stepForward: () => {
    const { trace, currentStepIdx } = get();
    if (!trace || trace.steps.length === 0) return;
    if (currentStepIdx < trace.steps.length - 1) {
      set({ currentStepIdx: currentStepIdx + 1 });
    } else {
      set({ isPlaying: false });
    }
  },
  stepBackward: () => {
    const { currentStepIdx } = get();
    if (currentStepIdx > 0) {
      set({ currentStepIdx: currentStepIdx - 1, isPlaying: false });
    }
  },
  togglePlay: () => {
    const { isPlaying, trace, currentStepIdx } = get();
    if (!trace || trace.steps.length === 0) return;
    if (!isPlaying && currentStepIdx >= trace.steps.length - 1) {
      set({ currentStepIdx: 0, isPlaying: true });
    } else {
      set({ isPlaying: !isPlaying });
    }
  },
  setPlaying: (isPlaying) => set({ isPlaying }),
  setPlaybackSpeed: (playbackSpeed) => set({ playbackSpeed }),

  setActiveLens: (activeLens) => set({ activeLens }),
  setSplitLens: (splitLens) => set({ splitLens }),
  setGraphModeOverride: (graphModeOverride) => set({ graphModeOverride }),
  setSequenceStyle: (sequenceStyle) => set({ sequenceStyle }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setToolchains: (toolchains) => set({ toolchains }),
  setMaxSteps: (maxSteps) => set({ maxSteps }),

  runCurrentCode: async () => {
    const { language, code, stdin, maxSteps, breakpoints, fileName } = get();
    if (!window.codespecs) return;
    const runVersion = get().runVersion + 1;
    set({ isRunning: true, isPlaying: false, runVersion });
    try {
      const directives = parseSpecDirectives(code);
      const trace = await window.codespecs.runTrace({ language, code, fileName, stdin, maxSteps });
      if (get().runVersion !== runVersion) return;

      // Jump to first breakpoint if set, otherwise step 0
      let initialIdx = 0;
      if (breakpoints.size > 0 && trace.steps.length > 0) {
        const bpIdx = trace.steps.findIndex((s) => breakpoints.has(s.line));
        if (bpIdx !== -1) initialIdx = bpIdx;
      }

      set({
        trace,
        currentStepIdx: initialIdx,
        isRunning: false,
        sequenceStyle: directives.sequenceStyle ?? get().sequenceStyle,
        inspectorTab: trace.compileError ? 'console' : get().inspectorTab
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (get().runVersion !== runVersion) return;
      set({
        trace: {
          schemaVersion: 1,
          language,
          steps: [],
          compileError: msg
        },
        currentStepIdx: 0,
        isRunning: false,
        inspectorTab: 'console'
      });
    }
  }
}));

export function getActiveStepAndDiff(state: WorkbenchState): {
  step: NonNullable<ExecutionTrace['steps']>[number] | undefined;
  prevStep: NonNullable<ExecutionTrace['steps']>[number] | undefined;
  diff: StepDiff;
  detectedLenses: LensDetection[];
  resolvedLens: LensId;
} {
  const steps = state.trace?.steps ?? [];
  const step = steps[state.currentStepIdx];
  const prevStep = state.currentStepIdx > 0 ? steps[state.currentStepIdx - 1] : undefined;
  const diff = computeStepDiff(prevStep, step);
  const directives = parseSpecDirectives(state.code);
  const detectedLenses = detectLenses(step, steps, directives);
  const resolvedLens: LensId =
    state.activeLens === 'auto' ? (detectedLenses[0]?.id ?? 'pointer-graph') : state.activeLens;
  return { step, prevStep, diff, detectedLenses, resolvedLens };
}
