import { execFile } from 'child_process';
import { existsSync } from 'fs';
import { delimiter, join } from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface PythonCommand {
  bin: string;
  prefixArgs: string[];
  version: string;
}

export interface CppToolchain {
  compiler: string;
  debugger: 'gdb' | 'lldb';
  debuggerReady: boolean;
}

function resourcesRoot(): string {
  const electronResources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const packagedRuntimes = electronResources ? join(electronResources, 'runtimes') : '';
  return packagedRuntimes && existsSync(packagedRuntimes)
    ? packagedRuntimes
    : join(process.cwd(), 'packaging', 'runtimes');
}

export function bundledPythonPath(): string | null {
  const runtimePlatform = process.platform === 'darwin' ? 'mac' : process.platform;
  const architecture = process.arch === 'arm64' ? 'arm64' : 'x64';
  const standaloneRoot = join(resourcesRoot(), 'python', `${runtimePlatform}-${architecture}`);
  const candidates = process.platform === 'win32'
    ? [join(bundledMingwBin(), 'python.exe')]
    : [
        join(standaloneRoot, 'python', 'install', 'bin', 'python3'),
        join(standaloneRoot, 'python', 'install', 'bin', 'python'),
        join(standaloneRoot, 'python', 'install', 'python.exe'),
        join(standaloneRoot, 'bin', 'python3'),
        join(standaloneRoot, 'bin', 'python')
      ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function bundledMingwBin(): string {
  return join(resourcesRoot(), 'mingw', 'ucrt64', 'bin');
}

function bundledMingwRoot(): string {
  return join(resourcesRoot(), 'mingw', 'ucrt64');
}

/**
 * Augments PATH for GUI-launched Electron apps on macOS/Linux where shell profile paths may be omitted.
 */
export function buildAugmentedEnv(): NodeJS.ProcessEnv {
  if (process.platform === 'win32') {
    const currentPath = process.env.PATH ?? '';
    const runtimePath = bundledMingwBin();
    return {
      ...process.env,
      PATH: existsSync(runtimePath) && !currentPath.split(delimiter).includes(runtimePath)
        ? `${runtimePath}${delimiter}${currentPath}`
        : currentPath,
      ...(existsSync(join(runtimePath, 'python.exe')) ? { PYTHONHOME: bundledMingwRoot() } : {})
    };
  }

  const extraDirs =
    process.platform === 'darwin'
      ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
      : ['/usr/local/bin', '/usr/bin', '/bin'];

  const currentPath = process.env.PATH ?? '';
  const parts = currentPath.split(delimiter).filter(Boolean);
  const pythonPath = bundledPythonPath();
  const bundledPythonBin = pythonPath ? join(pythonPath, '..') : '';
  if (bundledPythonBin && existsSync(bundledPythonBin) && !parts.includes(bundledPythonBin)) {
    parts.unshift(bundledPythonBin);
  }
  for (const dir of extraDirs) {
    if (!parts.includes(dir)) {
      parts.push(dir);
    }
  }

  return {
    ...process.env,
    PATH: parts.join(delimiter)
  };
}

export async function probeBinaryVersion(bin: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      timeout: 2500,
      env: buildAugmentedEnv()
    });
    const combined = `${stdout}\n${stderr}`.trim();
    return combined.split('\n')[0]?.trim() || 'available';
  } catch {
    return null;
  }
}

export async function resolvePythonCommand(): Promise<PythonCommand | null> {
  const bundledPython = bundledPythonPath();
  if (bundledPython) {
    const version = await probeBinaryVersion(bundledPython, ['--version']);
    if (version && /Python\s+3\./i.test(version)) {
      return { bin: bundledPython, prefixArgs: [], version: `${version} (bundled)` };
    }
  }

  const candidates: Array<{ bin: string; prefixArgs: string[] }> = [
    { bin: 'python3', prefixArgs: [] },
    { bin: 'python', prefixArgs: [] }
  ];
  if (process.platform === 'win32') {
    candidates.unshift({ bin: 'py', prefixArgs: ['-3'] });
  }

  for (const candidate of candidates) {
    const ver = await probeBinaryVersion(candidate.bin, [...candidate.prefixArgs, '--version']);
    if (ver && /Python\s+3\./i.test(ver)) {
      return { ...candidate, version: ver };
    }
  }
  return null;
}

export async function probeGdbPython(): Promise<boolean> {
  try {
    const { stdout, stderr } = await execFileAsync('gdb', [
      '--batch',
      '-ex',
      "python print('CODESPECS_GDB_PYTHON_OK')"
    ], { timeout: 2500, env: buildAugmentedEnv() });
    return `${stdout}\n${stderr}`.includes('CODESPECS_GDB_PYTHON_OK');
  } catch {
    return false;
  }
}

export async function probeLldbPython(): Promise<boolean> {
  try {
    const { stdout, stderr } = await execFileAsync('lldb', [
      '--batch',
      '-o',
      "script print('CODESPECS_LLDB_PYTHON_OK')"
    ], { timeout: 2500, env: buildAugmentedEnv() });
    return `${stdout}\n${stderr}`.includes('CODESPECS_LLDB_PYTHON_OK');
  } catch {
    return false;
  }
}

export async function resolveCppToolchain(language: 'c' | 'cpp'): Promise<CppToolchain> {
  const gnuCompiler = language === 'c' ? 'gcc' : 'g++';
  const clangCompiler = language === 'c' ? 'clang' : 'clang++';

  const [gnuVer, gdbVer, gdbPython, clangVer, lldbVer, lldbPython] = await Promise.all([
    probeBinaryVersion(gnuCompiler, ['--version']),
    probeBinaryVersion('gdb', ['--version']),
    probeGdbPython(),
    probeBinaryVersion(clangCompiler, ['--version']),
    probeBinaryVersion('lldb', ['--version']),
    probeLldbPython()
  ]);

  if (gnuVer && gdbPython) {
    return { compiler: gnuCompiler, debugger: 'gdb', debuggerReady: true };
  }
  if (clangVer && lldbPython) {
    return { compiler: clangCompiler, debugger: 'lldb', debuggerReady: true };
  }
  if (gnuVer && lldbPython && process.platform === 'darwin') {
    return { compiler: gnuCompiler, debugger: 'lldb', debuggerReady: true };
  }
  if (clangVer && gdbPython) {
    return { compiler: clangCompiler, debugger: 'gdb', debuggerReady: true };
  }

  return {
    compiler: gnuVer ? gnuCompiler : clangVer ? clangCompiler : gnuCompiler,
    debugger: gdbVer ? 'gdb' : lldbVer ? 'lldb' : process.platform === 'darwin' ? 'lldb' : 'gdb',
    debuggerReady: Boolean(lldbPython || (gdbVer && gdbPython))
  };
}
