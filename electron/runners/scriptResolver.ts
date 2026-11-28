import { access } from 'fs/promises';
import { resolve } from 'path';

/**
 * Resolves an external runner helper script across dev, compiled out/, and packaged extraResources.
 */
export async function resolveRunnerScript(scriptName: string): Promise<string> {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates: string[] = [];

  if (resourcesPath) {
    candidates.push(resolve(resourcesPath, 'scripts', scriptName));
  }

  candidates.push(
    resolve(__dirname, 'scripts', scriptName),
    resolve(__dirname, '../../electron/runners/scripts', scriptName),
    resolve(process.cwd(), 'electron/runners/scripts', scriptName)
  );

  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try next candidate path
    }
  }

  return candidates[0];
}
