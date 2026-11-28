import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readlinkSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

const platform = process.argv[2];
if (platform !== 'linux' && platform !== 'mac') {
  throw new Error('Bundled standalone Python is currently fetched for Linux and macOS; Windows uses the bundled MSYS2 Python.');
}

const runtimeVersion = '3.12.16';
const targets = platform === 'linux'
  ? [{ folder: 'linux-x64', triple: 'x86_64-unknown-linux-gnu' }]
  : [
      { folder: 'mac-x64', triple: 'x86_64-apple-darwin' },
      { folder: 'mac-arm64', triple: 'aarch64-apple-darwin' }
    ];

function makeRuntimeLinksRelative(directory, extractedRoot, destinationRoot) {
  let repaired = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      repaired += makeRuntimeLinksRelative(entryPath, extractedRoot, destinationRoot);
    } else if (entry.isSymbolicLink()) {
      const target = readlinkSync(entryPath);
      const resolvedTarget = resolve(target);
      if (isAbsolute(target) && resolvedTarget.startsWith(`${resolve(extractedRoot)}/`)) {
        const pathInsideRuntime = relative(resolve(extractedRoot), resolvedTarget);
        const packagedTarget = join(destinationRoot, pathInsideRuntime);
        const relativeTarget = relative(dirname(entryPath), packagedTarget);
        unlinkSync(entryPath);
        symlinkSync(relativeTarget, entryPath);
        repaired += 1;
      }
    }
  }
  return repaired;
}

const response = await fetch('https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest', {
  headers: {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CodeSpecs-runtime-packager',
    ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {})
  }
});
if (!response.ok) {
  const details = (await response.text()).slice(0, 500);
  throw new Error(`Could not read the Python runtime release list (${response.status}): ${details}`);
}
const release = await response.json();
const scratch = mkdtempSync(join(tmpdir(), 'codespecs-python-'));

try {
  for (const target of targets) {
    const fileName = `cpython-${runtimeVersion}+${release.tag_name}-${target.triple}-install_only_stripped.tar.gz`;
    const asset = release.assets.find((candidate) => candidate.name === fileName);
    if (!asset) throw new Error(`Python runtime asset was not found: ${fileName}`);

    const archivePath = join(scratch, fileName);
    const download = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'CodeSpecs-runtime-packager' } });
    if (!download.ok) throw new Error(`Could not download ${fileName} (${download.status}).`);
    const archive = Buffer.from(await download.arrayBuffer());
    if (asset.digest?.startsWith('sha256:')) {
      const digest = createHash('sha256').update(archive).digest('hex');
      if (digest !== asset.digest.slice('sha256:'.length)) throw new Error(`Checksum mismatch for ${fileName}.`);
    }
    writeFileSync(archivePath, archive);

    const extracted = join(scratch, target.folder);
    mkdirSync(extracted, { recursive: true });
    execFileSync('tar', ['-xzf', archivePath, '-C', extracted], { stdio: 'inherit' });
    const destination = join('packaging', 'runtimes', 'python', target.folder);
    rmSync(destination, { recursive: true, force: true });
    mkdirSync(join(destination, '..'), { recursive: true });
    cpSync(extracted, destination, { recursive: true });
    const repairedLinks = makeRuntimeLinksRelative(destination, extracted, destination);
    console.log(`Added Python ${runtimeVersion} for ${target.triple}; repaired ${repairedLinks} runtime links`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
