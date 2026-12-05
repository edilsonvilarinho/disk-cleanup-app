import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE =
  'usage: verify-micro.mjs --tasks <tasks.md> --allow <prefix>... (--red <log> [--name <regex>]... | --no-red) [--base <ref>] [--log <devolucoes.md> --micro <id> --model <modelo>]';
const DEFAULT_BASE = 'HEAD~1';
const DEFAULT_RED_CHECK = '.claude/skills/disk-cleanup-module/scripts/red-check.mjs';
const RED_CHECK_ENV = 'VERIFY_MICRO_RED_CHECK';
const NO_RED_FLAG = '--no-red';
const EXIT_OK = 0;
const EXIT_DEFECTS = 1;
const EXIT_ERROR = 2;
const MAX_BUFFER = 256 * 1024 * 1024;

const VUE_SOURCE = /\.vue$/;
const V_HTML = /\bv-html\b/;
const STYLE_OPEN = /<style\b/;
const STYLE_CLOSE = /<\/style>/;
const INLINE_STYLE = /\bstyle\s*=/;
const COLOR_LITERAL = /(?:^|[\s:;,(])#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/;
const UI_DOMAIN = /^apps\/desktop\/src\/domain\/.+\.ts$/;
const IMPORT_SPECIFIER = /(?:\bfrom\s+|^\s*import\s+|\bimport\s*\()['"]([^'"]+)['"]/;
const UI_DOMAIN_FORBIDDEN = /^(vue|pinia|vue-router)$|^@tauri-apps\/|(^|\/)(application|infrastructure|presentation)\//;
const RUST_DOMAIN = /^crates\/domain\/src\/.+\.rs$/;
const RUST_DOMAIN_FORBIDDEN = /\bstd::(fs|process|net|env)\b/;
const RUST_APPLICATION = /^crates\/application\/src\/.+\.rs$/;
const RUST_APPLICATION_FORBIDDEN = /\b(disk_cleanup_infrastructure|tauri)::/;
const DOMAIN_MANIFEST = 'crates/domain/Cargo.toml';
const SCREEN = /^apps\/desktop\/src\/presentation\/.+\.vue$/;

const VALUE_SETTERS = {
  '--tasks': (options, value) => {
    options.tasks = value;
  },
  '--allow': (options, value) => {
    options.allow.push(value);
  },
  '--red': (options, value) => {
    options.red = value;
  },
  '--name': (options, value) => {
    options.names.push(value);
  },
  '--base': (options, value) => {
    options.base = value;
  },
  '--log': (options, value) => {
    options.log = value;
  },
  '--micro': (options, value) => {
    options.micro = value;
  },
  '--model': (options, value) => {
    options.model = value;
  },
};

function parseArgs(argv) {
  const options = {
    tasks: null,
    allow: [],
    red: null,
    noRed: false,
    names: [],
    base: DEFAULT_BASE,
    log: null,
    micro: null,
    model: null,
    valid: true,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === NO_RED_FLAG) {
      options.noRed = true;
    } else if (Object.hasOwn(VALUE_SETTERS, flag) && value !== undefined && !value.startsWith('--')) {
      index += 1;
      VALUE_SETTERS[flag](options, value);
    } else {
      options.valid = false;
    }
  }
  return options.valid && isComplete(options) ? options : { valid: false };
}

function isComplete(options) {
  const exactlyOneRedMode = (options.red !== null) !== options.noRed;
  const logComplete =
    options.log === null
      ? options.micro === null && options.model === null
      : options.micro !== null && options.model !== null;
  return options.tasks !== null && options.allow.length > 0 && exactlyOneRedMode && logComplete;
}

function git(cwd, args) {
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function repoRootOf(cwd) {
  return resolve(git(cwd, ['rev-parse', '--show-toplevel']).trim());
}

function shortShaOf(repo) {
  return git(repo, ['rev-parse', '--short', 'HEAD']).trim();
}

function changedFiles(repo) {
  return git(repo, ['show', '--name-status', '--format=', 'HEAD'])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const fields = line.split('\t');
      return { status: fields[0].charAt(0), path: fields.at(-1) };
    });
}

function committedContent(repo, path) {
  return git(repo, ['show', `HEAD:${path}`]);
}

function splitLines(content) {
  const lines = content.split(/\r?\n/);
  return content.endsWith('\n') ? lines.slice(0, -1) : lines;
}

function lineNumbersWhere(content, predicate) {
  return splitLines(content).flatMap((line, index) => (predicate(line) ? [index + 1] : []));
}

function isPresent(file) {
  return file.status !== 'D';
}

function report(name, details, okLabel = name) {
  return { name, details, okLabel };
}

function scanFiles({ repo, files }, pathPattern, predicate) {
  return files
    .filter((file) => isPresent(file) && pathPattern.test(file.path))
    .flatMap(({ path }) => lineNumbersWhere(committedContent(repo, path), predicate).map((line) => `${path}:${line}`));
}

function subjectReport({ subject, tasksText }) {
  const details = tasksText.includes(`\`${subject}\``) ? [] : [`subject not in tasks: ${subject}`];
  return report('subject', details);
}

function pathsReport({ files, options }) {
  const outside = files
    .filter(({ path }) => !options.allow.some((prefix) => path.startsWith(prefix)))
    .map(({ path }) => path);
  return report('paths', outside);
}

function cleanReport({ repo }) {
  const dirty = git(repo, ['status', '--porcelain']).split('\n').filter((line) => line !== '');
  return report('clean', dirty);
}

function redReport({ repo, cwd, options }) {
  if (options.noRed) return report('red', [], 'red (skipped)');
  const script = process.env[RED_CHECK_ENV] ?? join(repo, DEFAULT_RED_CHECK);
  const args = [resolve(cwd, options.red), '--base', options.base, ...options.names.flatMap((name) => ['--name', name])];
  try {
    execFileSync(process.execPath, [script, ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return report('red', []);
  } catch (error) {
    const output = [error.stdout, error.stderr].join('').trim() || error.message;
    return report('red', [output.replace(/\r?\n/g, ' | ')]);
  }
}

function vHtmlReport(context) {
  return report('v-html', scanFiles(context, VUE_SOURCE, (line) => V_HTML.test(line)));
}

function colorLinesOf(content) {
  let inStyle = false;
  return splitLines(content).flatMap((line, index) => {
    if (STYLE_OPEN.test(line)) inStyle = true;
    const styled = inStyle || INLINE_STYLE.test(line);
    if (STYLE_CLOSE.test(line)) inStyle = false;
    return styled && COLOR_LITERAL.test(line) ? [index + 1] : [];
  });
}

function hardcodeReport({ repo, files }) {
  const details = files
    .filter((file) => isPresent(file) && VUE_SOURCE.test(file.path))
    .flatMap(({ path }) => colorLinesOf(committedContent(repo, path)).map((line) => `${path}:${line}`));
  return report('hardcode', details);
}

function importsForbidden(line) {
  const match = IMPORT_SPECIFIER.exec(line);
  return match !== null && UI_DOMAIN_FORBIDDEN.test(match[1]);
}

function layersReport(context) {
  return report('layers', [
    ...scanFiles(context, UI_DOMAIN, importsForbidden),
    ...scanFiles(context, RUST_DOMAIN, (line) => RUST_DOMAIN_FORBIDDEN.test(line)),
    ...scanFiles(context, RUST_APPLICATION, (line) => RUST_APPLICATION_FORBIDDEN.test(line)),
  ]);
}

function reviewNotes({ files }) {
  const present = files.filter(isPresent);
  return [
    ...present.filter(({ path }) => path === DOMAIN_MANIFEST).map(({ path }) => `review deps ${path}`),
    ...present.filter(({ path }) => SCREEN.test(path)).map(({ path }) => `review screen ${path}`),
  ];
}

function printCheck({ name, details, okLabel }) {
  if (details.length === 0) process.stdout.write(`ok ${okLabel}\n`);
  for (const detail of details) process.stdout.write(`defect ${name}: ${detail}\n`);
}

function logLine(options, sha, defects) {
  if (defects.length === 0) return `${options.micro} · dev · ${options.model} · aprovada · ${sha}`;
  return `${options.micro} · dev · ${options.model} · devolvida · ${defects.map((defect) => defect.detail).join('; ')}`;
}

function inspect(cwd, options) {
  const repo = repoRootOf(cwd);
  const context = {
    repo,
    cwd,
    options,
    subject: git(repo, ['log', '-1', '--format=%s', 'HEAD']).trimEnd(),
    tasksText: readFileSync(resolve(cwd, options.tasks), 'utf8'),
    files: changedFiles(repo),
  };
  const checks = [
    subjectReport(context),
    pathsReport(context),
    cleanReport(context),
    redReport(context),
    vHtmlReport(context),
    hardcodeReport(context),
    layersReport(context),
  ];
  return { context, checks, notes: reviewNotes(context) };
}

export function runCli(argv, cwd) {
  const options = parseArgs(argv);
  if (options.valid === false) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT_ERROR;
  }
  let inspection;
  try {
    inspection = inspect(cwd, options);
  } catch (error) {
    process.stderr.write(`verify-micro: ${error.message}\n`);
    return EXIT_ERROR;
  }
  const { context, checks, notes } = inspection;
  const defects = checks.flatMap(({ name, details }) => details.map((detail) => ({ name, detail })));
  for (const check of checks) printCheck(check);
  for (const note of notes) process.stdout.write(`${note}\n`);
  const sha = shortShaOf(context.repo);
  if (options.log !== null) {
    appendFileSync(resolve(cwd, options.log), `${logLine(options, sha, defects)}\n`);
  }
  if (defects.length === 0) {
    process.stdout.write(`APROVADA ${sha} ${context.subject}\n`);
    return EXIT_OK;
  }
  process.stdout.write(`DEVOLVER ${defects.length} defect(s)\n`);
  return EXIT_DEFECTS;
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] !== undefined && resolve(process.argv[1]) === scriptPath) {
  process.exitCode = runCli(process.argv.slice(2), process.cwd());
}
