import type { ExecutionTrace, ToolchainStatus, TraceRequest } from '../../src/shared/traceSchema';
import { runCppTrace } from './cppRunner';
import { runPythonTrace } from './pyRunner';
import { runJsTrace } from './jsRunner';
import { probeBinaryVersion, resolvePythonCommand } from './toolchainResolver';

const DEFAULT_MAX_STEPS = 1200;
const DEFAULT_TIMEOUT_MS = 6000;

export async function checkToolchains(): Promise<ToolchainStatus> {
  const [gcc, gpp, gdb, clang, clangpp, lldb, pyCmd, extNode] = await Promise.all([
    probeBinaryVersion('gcc', ['--version']),
    probeBinaryVersion('g++', ['--version']),
    probeBinaryVersion('gdb', ['--version']),
    probeBinaryVersion('clang', ['--version']),
    probeBinaryVersion('clang++', ['--version']),
    probeBinaryVersion('lldb', ['--version']),
    resolvePythonCommand(),
    probeBinaryVersion('node', ['--version'])
  ]);

  // JS runner executes inside Electron/Node worker_threads, so Node runtime is always available.
  const nodeVersion = extNode ?? (process.versions?.node ? `v${process.versions.node} (bundled)` : null);

  const versions: ToolchainStatus['versions'] = {};
  if (gcc) versions.gcc = gcc;
  if (gpp) versions.gpp = gpp;
  if (gdb) versions.gdb = gdb;
  if (clang) versions.clang = clang;
  if (clangpp) versions.clangpp = clangpp;
  if (lldb) versions.lldb = lldb;
  if (pyCmd) versions.python3 = pyCmd.version;
  if (nodeVersion) versions.node = nodeVersion;

  return {
    gcc: Boolean(gcc),
    gpp: Boolean(gpp),
    gdb: Boolean(gdb),
    clang: Boolean(clang),
    clangpp: Boolean(clangpp),
    lldb: Boolean(lldb),
    python3: Boolean(pyCmd),
    node: Boolean(nodeVersion),
    versions
  };
}

export async function runTrace(request: TraceRequest): Promise<ExecutionTrace> {
  const maxSteps = Math.min(Math.max(request.maxSteps ?? DEFAULT_MAX_STEPS, 10), 10000);
  const timeoutMs = Math.min(Math.max(request.timeoutMs ?? DEFAULT_TIMEOUT_MS, 500), 20000);
  const startedAt = Date.now();

  const normalized: TraceRequest = {
    ...request,
    stdin: request.stdin ?? '',
    maxSteps,
    timeoutMs
  };

  let trace: ExecutionTrace;
  switch (normalized.language) {
    case 'c':
    case 'cpp':
      trace = await runCppTrace(normalized);
      break;
    case 'python':
      trace = await runPythonTrace(normalized);
      break;
    case 'javascript':
      trace = await runJsTrace(normalized);
      break;
    default:
      trace = {
        schemaVersion: 1,
        language: normalized.language,
        steps: [],
        compileError: `Unsupported language: ${String(normalized.language)}`
      };
  }

  return {
    ...trace,
    durationMs: Date.now() - startedAt
  };
}
