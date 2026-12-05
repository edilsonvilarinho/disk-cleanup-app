import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_FLAG = '--base';
const NAME_FLAG = '--name';
const DEFAULT_BASE = 'HEAD';
const USAGE = `usage: red-check.mjs <red-log> [${BASE_FLAG} <ref>] [${NAME_FLAG} <regex>]...`;
const EXIT_OK = 0;
const EXIT_RED_NOT_PROVEN = 1;
const EXIT_USAGE = 2;

const DIFF_FILE_LINE = /^\+\+\+ b\/(.+?)\t?$/;
const DIFF_HUNK_LINE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const DELETED_TARGET = '+++ /dev/null';
const CARGO_TEST_LINE = /^test (\S+)(?: - should panic)? \.\.\. (ok|FAILED|ignored)\b/;
const CARGO_FAILURE_HEADER = /^---- (\S+) stdout ----$/;
const CARGO_PANIC_LINE = /^thread '.*'(?: \(\d+\))? panicked at /;
const RUST_FN = /\bfn\s+([A-Za-z_][A-Za-z0-9_]*)/;
const RUST_SOURCE = /\.rs$/;
const VITEST_PASSED = 'passed';
const VITEST_FAILED = 'failed';
const CARGO_OK = 'ok';
const CARGO_FAILED = 'FAILED';

function parseArgs(argv) {
  const state = { logPath: null, base: DEFAULT_BASE, names: [], valid: true };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === BASE_FLAG) {
      index += 1;
      if (argv[index] === undefined || argv[index].startsWith('-')) state.valid = false;
      else state.base = argv[index];
    } else if (arg === NAME_FLAG) {
      index += 1;
      if (argv[index] === undefined) state.valid = false;
      else state.names.push(argv[index]);
    } else if (arg.startsWith('-') || state.logPath !== null) {
      state.valid = false;
    } else {
      state.logPath = arg;
    }
  }
  if (state.logPath === null) state.valid = false;
  return state;
}

function git(repoRoot, args) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function repoRootOf(cwd) {
  return resolve(git(cwd, ['rev-parse', '--show-toplevel']).trim());
}

function addedLinesOf(diff) {
  const added = new Map();
  let current = null;
  let next = 0;
  for (const line of diff.split(/\r?\n/)) {
    if (line === DELETED_TARGET) {
      current = null;
      continue;
    }
    const file = DIFF_FILE_LINE.exec(line);
    if (file !== null) {
      current = file[1];
      if (!added.has(current)) added.set(current, new Map());
      continue;
    }
    const hunk = DIFF_HUNK_LINE.exec(line);
    if (hunk !== null) {
      next = Number(hunk[1]);
      continue;
    }
    if (current !== null && line.startsWith('+')) {
      added.get(current).set(next, line.slice(1));
      next += 1;
    }
  }
  return added;
}

function untrackedFilesOf(repoRoot) {
  return git(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter((path) => path !== '');
}

function allLinesOf(repoRoot, path) {
  const lines = readFileSync(join(repoRoot, path), 'utf8').split(/\r?\n/);
  return new Map(lines.map((text, index) => [index + 1, text]));
}

function changedLinesOf(repoRoot, base) {
  const diff = git(repoRoot, [
    'diff',
    '-U0',
    '--no-color',
    '--no-ext-diff',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '--end-of-options',
    base,
    '--',
  ]);
  const changed = addedLinesOf(diff);
  for (const path of untrackedFilesOf(repoRoot)) changed.set(path, allLinesOf(repoRoot, path));
  return changed;
}

function repoRelativePath(repoRoot, location) {
  if (typeof location !== 'string' || location === '') return null;
  let absolute = location;
  if (location.startsWith('file:')) {
    try {
      absolute = fileURLToPath(location);
    } catch {
      return null;
    }
  }
  const path = relative(repoRoot, resolve(absolute));
  if (path === '' || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) return null;
  return path.split(sep).join('/');
}

function parseVitestReport(text) {
  try {
    const report = JSON.parse(text);
    return report !== null && typeof report === 'object' && Array.isArray(report.testResults) ? report : null;
  } catch {
    return null;
  }
}

function vitestNewTests(report, changed, repoRoot) {
  const tests = [];
  for (const file of report.testResults) {
    const path = repoRelativePath(repoRoot, file.name);
    for (const assertion of file.assertionResults ?? []) {
      if (assertion.status !== VITEST_PASSED && assertion.status !== VITEST_FAILED) continue;
      const line = assertion.location?.line;
      if (!Number.isInteger(line)) {
        throw new Error('vitest report without test locations: run vitest with --includeTaskLocation');
      }
      if (path === null || changed.get(path)?.has(line) !== true) continue;
      const reason = firstLine(assertion.failureMessages?.[0] ?? '');
      tests.push({ path, line, name: assertion.fullName, passed: assertion.status === VITEST_PASSED, reason });
    }
  }
  return tests;
}

function firstLine(text) {
  return text.split(/\r?\n/).find((line) => line.trim() !== '')?.trim() ?? '';
}

function cargoFailureReasons(lines) {
  const reasons = new Map();
  let current = null;
  for (const line of lines) {
    const header = CARGO_FAILURE_HEADER.exec(line);
    if (header !== null) {
      current = header[1];
    } else if (current !== null && line.trim() !== '' && !CARGO_PANIC_LINE.test(line)) {
      reasons.set(current, line.trim());
      current = null;
    }
  }
  return reasons;
}

function declaredRustFunctions(changed) {
  const declared = new Map();
  for (const [path, lines] of changed) {
    if (!RUST_SOURCE.test(path)) continue;
    for (const [line, text] of lines) {
      const match = RUST_FN.exec(text);
      if (match === null) continue;
      if (!declared.has(match[1])) declared.set(match[1], []);
      declared.get(match[1]).push({ path, line });
    }
  }
  return declared;
}

function cargoNewTests(text, changed) {
  const declared = declaredRustFunctions(changed);
  const lines = text.split(/\r?\n/);
  const reasons = cargoFailureReasons(lines);
  return lines.flatMap((line) => {
    const match = CARGO_TEST_LINE.exec(line);
    if (match === null || (match[2] !== CARGO_OK && match[2] !== CARGO_FAILED)) return [];
    const locations = declared.get(match[1].split('::').at(-1));
    if (locations === undefined) return [];
    const { path, line: declaredAt } = locations[0];
    const reason = reasons.get(match[1]) ?? '';
    return [{ path, line: declaredAt, name: match[1], passed: match[2] === CARGO_OK, reason }];
  });
}

function newTestsOf(logText, changed, repoRoot) {
  const report = parseVitestReport(logText);
  return report === null ? cargoNewTests(logText, changed) : vitestNewTests(report, changed, repoRoot);
}

function compileNames(names) {
  return names.map((pattern) => {
    try {
      return new RegExp(pattern);
    } catch {
      throw new Error(`invalid ${NAME_FLAG} regex: ${pattern}`);
    }
  });
}

function summaryOf(total, passed, ignored, filtered) {
  const base = `new tests: ${total}, failed: ${total - passed}, passed: ${passed}`;
  return filtered ? `${base}, ignored by filter: ${ignored}` : base;
}

export function runCli(argv, cwd) {
  const args = parseArgs(argv);
  if (!args.valid) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT_USAGE;
  }
  let allNewTests;
  let matchers;
  try {
    matchers = compileNames(args.names);
    const repoRoot = repoRootOf(cwd);
    const changed = changedLinesOf(repoRoot, args.base);
    allNewTests = newTestsOf(readFileSync(resolve(cwd, args.logPath), 'utf8'), changed, repoRoot);
  } catch (error) {
    process.stderr.write(`red-check: ${error.message}\n${USAGE}\n`);
    return EXIT_USAGE;
  }
  const filtered = matchers.length > 0;
  const newTests = filtered
    ? allNewTests.filter((entry) => matchers.some((matcher) => matcher.test(entry.name)))
    : allNewTests;
  const passed = newTests.filter((entry) => entry.passed);
  for (const entry of passed) process.stdout.write(`passed in red: ${entry.path}:${entry.line} ${entry.name}\n`);
  for (const entry of newTests.filter((test) => !test.passed)) {
    const reason = entry.reason === '' ? '' : ` · ${entry.reason}`;
    process.stdout.write(`failed in red: ${entry.path}:${entry.line} ${entry.name}${reason}\n`);
  }
  process.stdout.write(`${summaryOf(newTests.length, passed.length, allNewTests.length - newTests.length, filtered)}\n`);
  return passed.length > 0 || newTests.length === 0 ? EXIT_RED_NOT_PROVEN : EXIT_OK;
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] !== undefined && resolve(process.argv[1]) === scriptPath) {
  process.exitCode = runCli(process.argv.slice(2), process.cwd());
}
