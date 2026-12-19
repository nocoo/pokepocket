import { afterEach, describe, expect, it, vi } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { REQUIRED_DEPENDENCIES, setupEmulator } from '../../scripts/setup-emulator.mjs';

const roots = [];
const sdkRuntime = await readFile(
  new URL('../../node_modules/@thenick775/mgba-wasm/dist/mgba.js', import.meta.url),
  'utf8',
);
afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});

async function createTempRoot() {
  const dir = await mkdtemp(path.join(tmpdir(), 'pocket-setup-emulator-'));
  roots.push(dir);
  return dir;
}

describe('setup-emulator policy and asset preparation', () => {
  it('copies wasm runtime, records version.json, and copies licenses into public', async () => {
    const root = await createTempRoot();
    const source = path.join(root, 'node_modules/@thenick775/mgba-wasm');
    await mkdir(path.join(source, 'dist'), { recursive: true });
    await writeFile(path.join(source, 'package.json'), JSON.stringify({ version: '2.7.1' }));
    await writeFile(path.join(source, 'dist/mgba.js'), sdkRuntime);
    await writeFile(path.join(source, 'dist/mgba.wasm'), '/* fake mgba.wasm */');

    // Create mock node_modules dependencies with licenses
    for (const dep of REQUIRED_DEPENDENCIES) {
      const depDir = path.join(root, 'node_modules', dep);
      await mkdir(depDir, { recursive: true });
      const licFile = dep === 'jose' ? 'LICENSE.md' : 'LICENSE';
      await writeFile(path.join(depDir, licFile), `License for ${dep}`);
    }

    const result = await setupEmulator({ root, source, silent: true });
    expect(result.version).toBe('2.7.1');
    expect(result.message).toContain('2.7.1');

    // Check version.json
    const versionContent = JSON.parse(
      await readFile(path.join(root, 'public/emulator/version.json'), 'utf8'),
    );
    expect(versionContent.version).toBe('2.7.1');

    // Check emulator assets
    const jsContent = await readFile(path.join(root, 'public/emulator/2.7.1/mgba.js'), 'utf8');
    expect(jsContent).toContain('proxyToMainThread(79,0,1,fd)');
    expect(jsContent).not.toContain('proxyToMainThread(79,0,2,fd)');
    expect(jsContent).toContain('initializeMemoryFilesystem');
    const wasmContent = await readFile(path.join(root, 'public/emulator/2.7.1/mgba.wasm'), 'utf8');
    expect(wasmContent).toBe('/* fake mgba.wasm */');

    // Check licenses
    for (const dep of REQUIRED_DEPENDENCIES) {
      const targetName = `${dep.replaceAll('/', '-').replace('@', '')}.txt`;
      const licText = await readFile(path.join(root, 'public/licenses', targetName), 'utf8');
      expect(licText).toBe(`License for ${dep}`);
    }
  });

  it('logs readiness when silent is not set', async () => {
    const root = await createTempRoot();
    const source = path.join(root, 'node_modules/@thenick775/mgba-wasm');
    await mkdir(path.join(source, 'dist'), { recursive: true });
    await writeFile(path.join(source, 'package.json'), JSON.stringify({ version: '2.7.1' }));
    await writeFile(path.join(source, 'dist/mgba.js'), sdkRuntime);
    await writeFile(path.join(source, 'dist/mgba.wasm'), '/* fake mgba.wasm */');
    for (const dep of REQUIRED_DEPENDENCIES) {
      const depDir = path.join(root, 'node_modules', dep);
      await mkdir(depDir, { recursive: true });
      await writeFile(path.join(depDir, dep === 'jose' ? 'LICENSE.md' : 'LICENSE'), 'License');
    }
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await setupEmulator({ root, source });
      expect(spy).toHaveBeenCalledWith(expect.stringContaining('mGBA 2.7.1'));
    } finally {
      spy.mockRestore();
    }
  });

  it('runs as a CLI entrypoint against this repository', async () => {
    const { spawnSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const res = spawnSync(process.execPath, ['scripts/setup-emulator.mjs'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('same-origin JS and WebAssembly assets ready');
  });
});
