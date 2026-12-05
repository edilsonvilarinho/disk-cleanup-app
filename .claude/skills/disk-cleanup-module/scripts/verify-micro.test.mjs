import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./verify-micro.mjs', import.meta.url));
const RED_CHECK_ENV = 'VERIFY_MICRO_RED_CHECK';
const SUBJECT = 'feat(plano): resumo do plano por tier';
const PASSING_OUTPUT = 'new tests: 1, failed: 0, passed: 1';
const FAILING_OUTPUT = 'new tests: 1, failed: 1, passed: 0';
const VIEW = 'apps/desktop/src/presentation/views/PlanView.vue';

function git(cwd, args) {
  return execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function writeInto(base, path, content) {
  const target = join(base, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function createFixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'verify-micro-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  git(repo, ['init', '-q']);
  writeInto(repo, 'README.md', 'base\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'chore: base']);
  return { root, repo };
}

function deliver(repo, subject, files) {
  for (const [path, content] of Object.entries(files)) writeInto(repo, path, content);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', subject]);
}

function writeTasks(root, subjects) {
  const path = join(root, 'tasks.md');
  const items = subjects.map((subject) => `- \`${subject}\` — PLN-CA01`);
  writeFileSync(path, ['# Tarefas', '', ...items, ''].join('\n'));
  return path;
}

function writeRedLog(root) {
  const path = join(root, 'red.json');
  writeFileSync(path, '');
  return path;
}

function writeDevolucoesLog(root) {
  const path = join(root, 'devolucoes.md');
  writeFileSync(path, '# Devoluções\n');
  return path;
}

function fakeRedCheck(root, exitCode, output) {
  const recordPath = join(root, 'red-args.json');
  const scriptPath = join(root, 'fake-red-check.mjs');
  writeFileSync(
    scriptPath,
    [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(recordPath)}, JSON.stringify(process.argv.slice(2)));`,
      `process.stdout.write(${JSON.stringify(`${output}\n`)});`,
      `process.exitCode = ${exitCode};`,
      '',
    ].join('\n'),
  );
  return { scriptPath, recordPath };
}

function runVerify(cwd, args, redCheckScript) {
  const env = { ...process.env };
  if (redCheckScript === undefined) delete env[RED_CHECK_ENV];
  else env[RED_CHECK_ENV] = redCheckScript;
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8', env });
  return {
    status: result.status,
    stderr: result.stderr,
    lines: result.stdout.split('\n').filter((line) => line !== ''),
  };
}

function shortSha(repo) {
  return git(repo, ['rev-parse', '--short', 'HEAD']).trim();
}

function assertLine(result, expected) {
  assert.ok(result.lines.includes(expected), `expected line "${expected}" in: ${result.lines.join(' | ')}`);
}

function defectsNamed(result, name) {
  return result.lines.filter((line) => line.startsWith(`defect ${name}:`));
}

function verifyNoRed(t, files, allow = '') {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, files);
  return runVerify(repo, ['--tasks', writeTasks(root, [SUBJECT]), '--allow', allow, '--no-red']);
}

test('aprova commit com assunto do tasks, caminhos permitidos, árvore limpa e red-check ok', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'crates/domain/src/plan.rs': 'pub fn tiers() {}\n' });
  const tasks = writeTasks(root, [SUBJECT]);
  const redCheck = fakeRedCheck(root, 0, PASSING_OUTPUT);
  const result = runVerify(repo, ['--tasks', tasks, '--allow', 'crates/domain/', '--red', writeRedLog(root)], redCheck.scriptPath);
  assert.equal(result.status, 0, result.stderr);
  for (const check of ['subject', 'paths', 'clean', 'red', 'v-html', 'hardcode', 'layers']) assertLine(result, `ok ${check}`);
  assert.equal(result.lines.at(-1), `APROVADA ${shortSha(repo)} ${SUBJECT}`);
});

test('recusa assunto que não está no tasks', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  const tasks = writeTasks(root, ['feat(plano): outro assunto']);
  const result = runVerify(repo, ['--tasks', tasks, '--allow', 'lib/', '--no-red']);
  assert.equal(result.status, 1);
  assertLine(result, `defect subject: subject not in tasks: ${SUBJECT}`);
  assert.equal(result.lines.at(-1), 'DEVOLVER 1 defect(s)');
});

test('recusa caminho fora dos prefixos permitidos', (t) => {
  const result = verifyNoRed(t, { 'lib/a.rs': 'fn a() {}\n', 'docs/b.md': '# doc\n' }, 'lib/');
  assert.equal(result.status, 1);
  assert.deepEqual(defectsNamed(result, 'paths'), ['defect paths: docs/b.md']);
});

test('recusa árvore suja', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  writeInto(repo, 'README.md', 'changed\n');
  const result = runVerify(repo, ['--tasks', writeTasks(root, [SUBJECT]), '--allow', 'lib/', '--no-red']);
  assert.equal(result.status, 1);
  const dirty = defectsNamed(result, 'clean');
  assert.equal(dirty.length, 1);
  assert.ok(dirty[0].includes('README.md'), dirty[0]);
});

test('recusa quando o red-check sai 1, com o resumo dele', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  const redCheck = fakeRedCheck(root, 1, PASSING_OUTPUT);
  const result = runVerify(repo, ['--tasks', writeTasks(root, [SUBJECT]), '--allow', 'lib/', '--red', writeRedLog(root)], redCheck.scriptPath);
  assert.equal(result.status, 1);
  assert.deepEqual(defectsNamed(result, 'red'), [`defect red: ${PASSING_OUTPUT}`]);
});

test('repassa base e filtros de nome ao red-check', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  const redLog = writeRedLog(root);
  const redCheck = fakeRedCheck(root, 0, FAILING_OUTPUT);
  const result = runVerify(
    repo,
    ['--tasks', writeTasks(root, [SUBJECT]), '--allow', 'lib/', '--red', redLog, '--base', 'origin/main', '--name', '^plan', '--name', 'tier'],
    redCheck.scriptPath,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(redCheck.recordPath, 'utf8')), [
    redLog, '--base', 'origin/main', '--name', '^plan', '--name', 'tier',
  ]);
});

test('--no-red não chama o red-check', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  const redCheck = fakeRedCheck(root, 1, FAILING_OUTPUT);
  const result = runVerify(repo, ['--tasks', writeTasks(root, [SUBJECT]), '--allow', 'lib/', '--no-red'], redCheck.scriptPath);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(redCheck.recordPath), false);
  assertLine(result, 'ok red (skipped)');
});

test('recusa v-html em componente Vue', (t) => {
  const result = verifyNoRed(t, { [VIEW]: '<template>\n  <p v-html="nota" />\n</template>\n' });
  assert.equal(result.status, 1);
  assert.deepEqual(defectsNamed(result, 'v-html'), [`defect v-html: ${VIEW}:2`]);
});

test('recusa cor literal no <style> e em style inline, e aceita var(--token) e slot #add', (t) => {
  const result = verifyNoRed(t, {
    [VIEW]: [
      '<template>',
      '  <slot-host><template #add>x</template></slot-host>',
      '  <a href="#fff">link</a>',
      '  <p style="color: #fff">a</p>',
      '</template>',
      '<style scoped>',
      '.a { color: var(--fg); }',
      '.b { background: rgba(0, 0, 0, 0.1); }',
      '.c { border-color: #E5E5E5; }',
      '</style>',
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 1);
  assert.deepEqual(defectsNamed(result, 'hardcode'), [
    `defect hardcode: ${VIEW}:4`,
    `defect hardcode: ${VIEW}:8`,
    `defect hardcode: ${VIEW}:9`,
  ]);
});

test('recusa domínio do front importando vue, Tauri ou camada externa', (t) => {
  const result = verifyNoRed(t, {
    'apps/desktop/src/domain/plan.ts': [
      "import { ref } from 'vue'",
      "import { invoke } from '@tauri-apps/api/core'",
      "import type { Gateway } from '../application/ports'",
      "import { format } from './format'",
      "import { t } from '../i18n/i18n'",
      "const lazy = () => import('../presentation/labels')",
      '',
    ].join('\n'),
  });
  assert.equal(result.status, 1);
  const path = 'apps/desktop/src/domain/plan.ts';
  assert.deepEqual(defectsNamed(result, 'layers'), [1, 2, 3, 6].map((line) => `defect layers: ${path}:${line}`));
});

test('recusa I/O no domínio Rust e infraestrutura na aplicação', (t) => {
  const result = verifyNoRed(t, {
    'crates/domain/src/plan.rs': 'use std::fs;\nuse std::collections::BTreeMap;\nfn a() { std::env::var("X"); }\n',
    'crates/application/src/execute.rs': 'use crate::ports::Fs;\nuse disk_cleanup_infrastructure::FsActionRunner;\n',
  });
  assert.equal(result.status, 1);
  assert.deepEqual(defectsNamed(result, 'layers'), [
    'defect layers: crates/domain/src/plan.rs:1',
    'defect layers: crates/domain/src/plan.rs:3',
    'defect layers: crates/application/src/execute.rs:2',
  ]);
});

test('anota revisão de dependências do domínio e de tela sem recusar', (t) => {
  const result = verifyNoRed(t, {
    'crates/domain/Cargo.toml': '[dependencies]\nthiserror.workspace = true\n',
    [VIEW]: '<template><p>{{ total }}</p></template>\n',
  });
  assert.equal(result.status, 0, result.stderr);
  assertLine(result, 'review deps crates/domain/Cargo.toml');
  assertLine(result, `review screen ${VIEW}`);
});

test('grava linha aprovada no log de devoluções', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  const log = writeDevolucoesLog(root);
  const result = runVerify(repo, [
    '--tasks', writeTasks(root, [SUBJECT]), '--allow', 'lib/', '--no-red', '--log', log, '--micro', 'M1', '--model', 'haiku',
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(log, 'utf8').split('\n').at(-2), `M1 · dev · haiku · aprovada · ${shortSha(repo)}`);
});

test('grava linha devolvida com os defeitos no log de devoluções', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  const log = writeDevolucoesLog(root);
  const result = runVerify(repo, [
    '--tasks', writeTasks(root, ['feat(plano): outro']), '--allow', 'lib/', '--no-red', '--log', log, '--micro', 'M1', '--model', 'haiku',
  ]);
  assert.equal(result.status, 1);
  assert.equal(readFileSync(log, 'utf8').split('\n').at(-2), `M1 · dev · haiku · devolvida · subject not in tasks: ${SUBJECT}`);
});

test('uso inválido sai com 2', (t) => {
  const { root, repo } = createFixture(t);
  deliver(repo, SUBJECT, { 'lib/a.rs': 'fn a() {}\n' });
  const tasks = writeTasks(root, [SUBJECT]);
  const log = writeDevolucoesLog(root);
  const invocations = [
    [],
    ['--tasks', tasks, '--no-red'],
    ['--allow', 'lib/', '--no-red'],
    ['--tasks', tasks, '--allow', 'lib/'],
    ['--tasks', tasks, '--allow', 'lib/', '--no-red', '--log', log],
    ['--tasks', tasks, '--allow', 'lib/', '--no-red', '--bogus'],
  ];
  for (const args of invocations) {
    const result = runVerify(repo, args);
    assert.equal(result.status, 2, `args ${JSON.stringify(args)} exited ${result.status}`);
    assert.ok(result.stderr.includes('usage:'), `stderr was: ${result.stderr}`);
  }
});

test('integração: usa o red-check real da skill com log do Vitest', (t) => {
  const { root, repo } = createFixture(t);
  const testPath = 'apps/desktop/src/domain/plan.test.ts';
  deliver(repo, SUBJECT, { [testPath]: "it('novo', () => {})\n" });
  const realRedCheck = fileURLToPath(new URL('./red-check.mjs', import.meta.url));
  const redLog = join(root, 'red.json');
  writeFileSync(
    redLog,
    JSON.stringify({
      testResults: [{ name: join(repo, testPath), assertionResults: [{ fullName: 'novo', status: 'failed', location: { line: 1 } }] }],
    }),
  );
  const result = runVerify(repo, ['--tasks', writeTasks(root, [SUBJECT]), '--allow', 'apps/', '--red', redLog], realRedCheck);
  assert.equal(result.status, 0, result.lines.join('\n') + result.stderr);
  assertLine(result, 'ok red');
});
