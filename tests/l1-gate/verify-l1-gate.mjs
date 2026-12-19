#!/usr/bin/env node
/**
 * Isolated negative/positive probes for `.githooks/pre-commit` (index-snapshot L1).
 * Uses temporary git repos under TMPDIR; does not mutate the real index.
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const defaultRepo = join(import.meta.dirname, '../..');

export const fixtureSource = `export function gateReady(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}
`;

export const passingTest = `import { expect, it } from 'bun:test';

import { gateReady } from '../src/gate-fixture';

it('accepts trimmed text', () => {
  expect(gateReady('a')).toBe(true);
  expect(gateReady('  ')).toBe(false);
});
`;

export const failingTest = passingTest.replace('toBe(true)', 'toBe(false)');

export const gateTsconfigText = `{
  "compilerOptions": {
    "strict": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "target": "ES2022",
    "types": ["bun"],
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["src/**/*.ts", "tests/**/*.ts", "tests/**/*.mjs"]
}
`;

export const gateTsconfig = JSON.parse(gateTsconfigText);

export const gateBunfig = `[fmt]
useTabs = false
printWidth = 100
singleQuote = true
semi = true
sortImports = true
ignorePatterns = ["**/*.md", "**/*.toml", "**/*.yml", "**/*.yaml", "bun.lock"]

[lint]
maxWarnings = 0

[lint.rules]
"bun:test/no-focused-tests" = "error"
"bun:test/no-disabled-tests" = "error"

[test]
coverageSkipTestFiles = true
coverageReporter = ["text", "lcov"]
coverageDir = "./coverage"
coveragePathIgnorePatterns = ["**/node_modules/**", "**/*.d.ts", "**/*.test.ts", "tests/**"]
`;

export function recordProbeCheck(state, name, ok, detail = '') {
  const text = ok
    ? detail.replace(/\s+/g, ' ').slice(0, 320)
    : detail.trim().replace(/\s+/g, ' ').slice(0, 480);
  if (!state.silent) {
    console.log(`${ok ? 'ok' : 'FAIL'} ${name}${text ? `: ${text}` : ''}`);
  }
  if (!ok) state.failed = 1;
}

export function snapshotGone(leftovers) {
  return leftovers.every((name) => !name.startsWith('pokepocket-index-'));
}

export function buildFixturePackageJson(repoRoot) {
  const base = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  return {
    ...base,
    scripts: {
      ...base.scripts,
      typecheck: 'bun check --no-script -p tsconfig.gate.json',
      lint: 'bun lint --no-script --max-warnings=0 src tests',
      'format:check': 'bun fmt --check --no-script src tests',
      'quality:g1':
        'bun fmt --check --no-script src tests && bun lint --no-script --max-warnings=0 src tests && bun check --no-script -p tsconfig.gate.json',
      'quality:l1':
        'bun test tests/gate-fixture.test.ts --coverage --coverage-reporter=text --coverage-reporter=lcov --coverage-dir=coverage',
      'quality:commit': 'node scripts/run-parallel.mjs',
    },
  };
}

function scratchOf(dir) {
  const scratch = join(dir, '.tmp');
  mkdirSync(scratch, { recursive: true });
  return scratch;
}

function resultOf(scratch, result) {
  return {
    status: result.status,
    signal: result.signal,
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
    leftovers: existsSync(scratch) ? readdirSync(scratch) : ['missing'],
  };
}

function createFixture(repoRoot, owned, name, extra = {}) {
  const dir = join(owned, name);
  for (const part of ['src', 'tests', '.githooks', 'scripts']) {
    mkdirSync(join(dir, part), { recursive: true });
  }

  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'l1-gate@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'l1-gate'], { cwd: dir });

  writeFileSync(join(dir, '.gitignore'), 'node_modules\ncoverage\n.tmp\n.cache\n');
  writeFileSync(
    join(dir, 'package.json'),
    `${JSON.stringify(buildFixturePackageJson(repoRoot), null, 2)}\n`,
  );
  writeFileSync(join(dir, 'bun.lock'), readFileSync(join(repoRoot, 'bun.lock'), 'utf8'));
  writeFileSync(join(dir, 'bunfig.toml'), extra.bunfig ?? gateBunfig);
  writeFileSync(
    join(dir, 'tsconfig.gate.json'),
    extra.tsconfig ? `${JSON.stringify(extra.tsconfig, null, 2)}\n` : gateTsconfigText,
  );
  writeFileSync(
    join(dir, '.githooks/pre-commit'),
    readFileSync(join(repoRoot, '.githooks/pre-commit'), 'utf8'),
  );
  chmodSync(join(dir, '.githooks/pre-commit'), 0o755);
  writeFileSync(
    join(dir, 'scripts/run-parallel.mjs'),
    readFileSync(join(repoRoot, 'scripts/run-parallel.mjs'), 'utf8'),
  );

  writeFileSync(join(dir, 'src/gate-fixture.ts'), fixtureSource);
  writeFileSync(join(dir, 'tests/gate-fixture.test.ts'), extra.test ?? passingTest);
  if (extra.badLint) {
    writeFileSync(join(dir, 'src/gate-lint.ts'), extra.badLint);
  }
  if (extra.badTypes) {
    writeFileSync(join(dir, 'src/gate-types.ts'), extra.badTypes);
  }
  if (extra.badFmt) {
    writeFileSync(join(dir, 'src/gate-fmt.ts'), extra.badFmt);
  }

  symlinkSync(join(repoRoot, 'node_modules'), join(dir, 'node_modules'));

  const paths = [
    '.gitignore',
    'package.json',
    'bun.lock',
    'bunfig.toml',
    'tsconfig.gate.json',
    'tests/gate-fixture.test.ts',
    'src/gate-fixture.ts',
    '.githooks/pre-commit',
    'scripts/run-parallel.mjs',
  ].filter((p) => existsSync(join(dir, p)));

  if (extra.badLint) paths.push('src/gate-lint.ts');
  if (extra.badTypes) paths.push('src/gate-types.ts');
  if (extra.badFmt) paths.push('src/gate-fmt.ts');

  execFileSync('git', ['add', '--', ...paths], { cwd: dir });

  if (extra.worktreeTest) {
    writeFileSync(join(dir, 'tests/gate-fixture.test.ts'), extra.worktreeTest);
  }

  return dir;
}

function runHook(dir, { env = {}, timeout } = {}) {
  const scratch = scratchOf(dir);
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn('sh', ['.githooks/pre-commit'], {
      cwd: dir,
      env: { ...process.env, TMPDIR: scratch, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    const timer =
      timeout !== undefined
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
          }, timeout)
        : undefined;
    child.once('error', (err) => {
      if (timer) clearTimeout(timer);
      rejectPromise(err);
    });
    child.once('close', (status, signal) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        rejectPromise(new Error(`pre-commit timed out after ${timeout}ms`));
        return;
      }
      resolvePromise(resultOf(scratch, { status, signal, stdout, stderr }));
    });
  });
}

export async function runL1GateProbes(options = {}) {
  const repoRoot = options.repoRoot ?? defaultRepo;
  const state = { failed: 0, silent: options.silent ?? false };
  const owned = mkdtempSync(join(tmpdir(), 'pokepocket-l1-gate-'));
  const indexBefore = execFileSync('git', ['diff', '--cached', '--name-only'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });

  try {
    const healthyDir = createFixture(repoRoot, owned, 'healthy');
    const utDir = createFixture(repoRoot, owned, 'ut-fail', {
      test: failingTest,
      worktreeTest: passingTest,
    });
    const lintDir = createFixture(repoRoot, owned, 'lint-error', {
      badLint: `export function gateLint() {
  debugger;
}
`,
    });
    const typesDir = createFixture(repoRoot, owned, 'type-error', {
      badTypes: `export const gateTypes: number = 'not-a-number';
`,
    });
    const fmtDir = createFixture(repoRoot, owned, 'fmt-error', {
      badFmt: `export const gateFmt =   "double";\n`,
    });

    const [healthy, ut, lint, types, fmt] = await Promise.all([
      runHook(healthyDir),
      runHook(utDir),
      runHook(lintDir),
      runHook(typesDir),
      runHook(fmtDir),
    ]);

    recordProbeCheck(state, 'healthy index snapshot exits 0', healthy.status === 0, healthy.output);
    recordProbeCheck(
      state,
      'healthy removes snapshot temp dir',
      snapshotGone(healthy.leftovers),
      healthy.leftovers.join(','),
    );

    recordProbeCheck(
      state,
      'staged unit test failure rejects',
      ut.status !== 0 && /Received:|Expected:|fail/i.test(ut.output),
      ut.output,
    );
    recordProbeCheck(
      state,
      'UT probe leaves unstaged worktree fix',
      readFileSync(join(utDir, 'tests/gate-fixture.test.ts'), 'utf8') === passingTest,
    );
    recordProbeCheck(
      state,
      'UT probe keeps failing staged index',
      execFileSync('git', ['show', ':tests/gate-fixture.test.ts'], {
        cwd: utDir,
        encoding: 'utf8',
      }).includes('toBe(false)'),
    );

    recordProbeCheck(
      state,
      'bun lint error rejects',
      lint.status !== 0 && /debugger|no-debugger|lint/i.test(lint.output),
      lint.output,
    );

    recordProbeCheck(
      state,
      'staged type error rejects',
      types.status !== 0 && /error:?\s+TS/i.test(types.output),
      types.output,
    );

    recordProbeCheck(
      state,
      'staged format error rejects',
      fmt.status !== 0 && /format|gate-fmt/i.test(fmt.output),
      fmt.output,
    );

    const rootIndex = execFileSync('git', ['diff', '--cached', '--name-only'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    recordProbeCheck(state, 'repository index untouched', rootIndex === indexBefore);
  } finally {
    rmSync(owned, { recursive: true, force: true });
  }

  return state.failed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failed = await runL1GateProbes();
  if (failed) process.exit(failed);
  console.log('L1 gate probes passed');
}
