export type LanguageId = 'c' | 'cpp' | 'python';

export type PrimitiveType = 'int' | 'float' | 'bool' | 'string' | 'char';

export type ValueRef =
  | { kind: 'primitive'; type: PrimitiveType; value: string | number | boolean }
  | { kind: 'null' }
  | { kind: 'uninitialized' }
  | { kind: 'ref'; id: string };

export type HeapShape = 'struct' | 'array' | 'map' | 'set' | 'string';

export interface HeapEntry {
  key: ValueRef;
  value: ValueRef;
}

export interface HeapObject {
  id: string;
  typeName: string;
  shape: HeapShape;
  address?: string;
  fields?: Record<string, ValueRef>;
  elements?: ValueRef[];
  entries?: HeapEntry[];
}

export interface StackFrame {
  frameId: string;
  fnName: string;
  line: number;
  locals: Record<string, ValueRef>;
}

export type TraceEventKind =
  | 'step'
  | 'call'
  | 'return'
  | 'alloc'
  | 'mutate'
  | 'output'
  | 'error';

export interface TraceErrorInfo {
  message: string;
  signal?: string;
  line: number;
}

export interface TraceStep {
  index: number;
  line: number;
  event: TraceEventKind;
  stack: StackFrame[];
  heap: Record<string, HeapObject>;
  stdout: string;
  error?: TraceErrorInfo;
}

export interface ExecutionTrace {
  schemaVersion: 1;
  language: LanguageId;
  steps: TraceStep[];
  truncatedReason?: 'step_limit' | 'timeout' | null;
  compileError?: string;
  durationMs?: number;
}

export interface TraceRequest {
  language: LanguageId;
  code: string;
  fileName?: string;
  stdin?: string;
  maxSteps?: number;
  timeoutMs?: number;
}

export interface ToolchainStatus {
  gcc: boolean;
  gpp: boolean;
  gdb: boolean;
  gdbPython: boolean;
  clang?: boolean;
  clangpp?: boolean;
  lldb?: boolean;
  lldbPython?: boolean;
  python3: boolean;
  versions: Partial<Record<'gcc' | 'gpp' | 'gdb' | 'clang' | 'clangpp' | 'lldb' | 'python3', string>>;
}

export interface FileDialogResult {
  canceled: boolean;
  filePath?: string;
  content?: string;
}

export interface CodeSpecsAPI {
  runTrace: (req: TraceRequest) => Promise<ExecutionTrace>;
  checkToolchains: () => Promise<ToolchainStatus>;
  openFile: () => Promise<FileDialogResult>;
  saveFile: (opts: { content: string; defaultName?: string }) => Promise<{ canceled: boolean; filePath?: string }>;
  exportSvg: (opts: { svg: string; defaultName?: string }) => Promise<{ canceled: boolean; filePath?: string }>;
}
