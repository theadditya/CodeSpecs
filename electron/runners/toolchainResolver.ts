import { execFile } from 'child_process';
import { delimiter } from 'path';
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
}

/**
 * Augments PATH for GUI-launched Electron apps on macOS/Linux where shell profile paths may be omitted.
 */
export function buildAugmentedEnv(): NodeJS.ProcessEnv {
  if (process.platform === 'win32') {
    return { ...process.env };
  }

  const extraDirs =
    process.platform === 'darwin'
      ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
      : ['/usr/local/bin', '/usr/bin', '/bin'];

  const currentPath = process.env.PATH ?? '';
  const parts = currentPath.split(delimiter).filter(Boolean);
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
  const candidates: Array<{ bin: string; prefixArgs: string[] }> = [
    { bin: 'python3', prefixArgs: [] },
    { bin: 'python', prefixArgs: [] }
  ];
  if (process.platform === 'win32') {
    candidates.push({ bin: 'py', prefixArgs: ['-3'] });
  }

  for (const candidate of candidates) {
    const ver = await probeBinaryVersion(candidate.bin, [...candidate.prefixArgs, '--version']);
    if (ver && /Python\s+3\./i.test(ver)) {
      return { ...candidate, version: ver };
    }
  }
  return null;
}

export async function resolveCppToolchain(language: 'c' | 'cpp'): Promise<CppToolchain> {
  const gnuCompiler = language === 'c' ? 'gcc' : 'g++';
  const clangCompiler = language === 'c' ? 'clang' : 'clang++';

  const [gnuVer, gdbVer, clangVer, lldbVer] = await Promise.all([
    probeBinaryVersion(gnuCompiler, ['--version']),
    probeBinaryVersion('gdb', ['--version']),
    probeBinaryVersion(clangCompiler, ['--version']),
    probeBinaryVersion('lldb', ['--version'])
  ]);

  if (gnuVer && gdbVer) {
    return { compiler: gnuCompiler, debugger: 'gdb' };
  }
  if (clangVer && lldbVer) {
    return { compiler: clangCompiler, debugger: 'lldb' };
  }
  if (gnuVer && lldbVer && process.platform === 'darwin') {
    return { compiler: gnuCompiler, debugger: 'lldb' };
  }
  if (clangVer && gdbVer) {
    return { compiler: clangCompiler, debugger: 'gdb' };
  }

  return {
    compiler: gnuVer ? gnuCompiler : clangVer ? clangCompiler : gnuCompiler,
    debugger: gdbVer ? 'gdb' : lldbVer ? 'lldb' : process.platform === 'darwin' ? 'lldb' : 'gdb'
  };
}
