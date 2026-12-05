import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./red-check.mjs', import.meta.url));
const VUE_TEST = 'apps/desktop/src/domain/plan.test.ts';
const RUST_TEST = 'crates/domain/tests/plan_rules.rs';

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

function createFixture(t, committed) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'red-check-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  git(repo, ['init', '-q']);
  writeInto(repo, 'README.md', 'base\n');
  for (const [path, content] of Object.entries(committed)) writeInto(repo, path, content);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'chore: base']);
  return { root, repo };
}

function vitestLog(root, repo, path, assertions) {
  const report = {
    testResults: [
      {
        name: join(repo, path).split('\\').join('/'),
        assertionResults: assertions.map(([fullName, status, line, failure]) => ({
          fullName,
          status,
          location: line === undefined ? undefined : { line, column: 3 },
          failureMessages: failure === undefined ? [] : [failure],
        })),
      },
    ],
  };
  const logPath = join(root, 'red.json');
  writeFileSync(logPath, JSON.stringify(report));
  return logPath;
}

function textLog(root, content) {
  const logPath = join(root, 'red.log');
  writeFileSync(logPath, content);
  return logPath;
}

function run(cwd, args) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr, lines: result.stdout.split('\n').filter((line) => line !== '') };
}

const VUE_BASE = "import { it } from 'vitest'\nit('antigo', () => {})\n";
const VUE_WITH_NEW = `${VUE_BASE}it('novo A', () => {})\nit('novo B', () => {})\n`;

test('vitest: aceita quando todo teste novo falha e ignora o antigo que passa', (t) => {
  const { root, repo } = createFixture(t, { [VUE_TEST]: VUE_BASE });
  writeInto(repo, VUE_TEST, VUE_WITH_NEW);
  const log = vitestLog(root, repo, VUE_TEST, [
    ['antigo', 'passed', 2],
    ['novo A', 'failed', 3, 'AssertionError: expected 0 to be 3\n    at plan.test.ts:3'],
    ['novo B', 'failed', 4],
  ]);
  const result = run(repo, [log]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.lines.includes(`failed in red: ${VUE_TEST}:3 novo A · AssertionError: expected 0 to be 3`));
  assert.equal(result.lines.at(-1), 'new tests: 2, failed: 2, passed: 0');
});

test('vitest: recusa quando um teste novo passa no vermelho', (t) => {
  const { root, repo } = createFixture(t, { [VUE_TEST]: VUE_BASE });
  writeInto(repo, VUE_TEST, VUE_WITH_NEW);
  const log = vitestLog(root, repo, VUE_TEST, [
    ['novo A', 'failed', 3],
    ['novo B', 'passed', 4],
  ]);
  const result = run(repo, [log]);
  assert.equal(result.status, 1);
  assert.ok(result.lines.includes(`passed in red: ${VUE_TEST}:4 novo B`));
});

test('vitest: arquivo de teste não rastreado conta inteiro como novo e skipped é ignorado', (t) => {
  const { root, repo } = createFixture(t, {});
  writeInto(repo, VUE_TEST, VUE_WITH_NEW);
  const log = vitestLog(root, repo, VUE_TEST, [
    ['antigo', 'failed', 2],
    ['novo A', 'skipped', 3],
  ]);
  const result = run(repo, [log]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.lines.at(-1), 'new tests: 1, failed: 1, passed: 0');
});

test('vitest: relatório sem location é erro de uso com a instrução', (t) => {
  const { root, repo } = createFixture(t, { [VUE_TEST]: VUE_BASE });
  const log = vitestLog(root, repo, VUE_TEST, [['antigo', 'passed']]);
  const result = run(repo, [log]);
  assert.equal(result.status, 2);
  assert.ok(result.stderr.includes('--includeTaskLocation'), result.stderr);
});

test('vitest: --name filtra os testes novos e conta os ignorados', (t) => {
  const { root, repo } = createFixture(t, { [VUE_TEST]: VUE_BASE });
  writeInto(repo, VUE_TEST, VUE_WITH_NEW);
  const log = vitestLog(root, repo, VUE_TEST, [
    ['novo A', 'failed', 3],
    ['novo B', 'passed', 4],
  ]);
  const result = run(repo, [log, '--name', 'A$']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.lines.at(-1), 'new tests: 1, failed: 1, passed: 0, ignored by filter: 1');
});

test('vitest: aceita caminho em file URL', (t) => {
  const { root, repo } = createFixture(t, { [VUE_TEST]: VUE_BASE });
  writeInto(repo, VUE_TEST, VUE_WITH_NEW);
  const logPath = join(root, 'red.json');
  writeFileSync(
    logPath,
    JSON.stringify({
      testResults: [
        { name: pathToFileURL(join(repo, VUE_TEST)).href, assertionResults: [{ fullName: 'novo A', status: 'failed', location: { line: 3 } }] },
      ],
    }),
  );
  const result = run(repo, [logPath]);
  assert.equal(result.status, 0, result.stderr);
});

const RUST_BASE = '#[test]\nfn old_rule() {}\n';
const RUST_WITH_NEW = `${RUST_BASE}\n#[test]\nfn rejects_empty_plan() {}\n\n#[test]\nfn accepts_single_tier() {}\n`;

test('cargo: casa o teste novo pelo nome da fn adicionada e mostra o motivo da falha', (t) => {
  const { root, repo } = createFixture(t, { [RUST_TEST]: RUST_BASE });
  writeInto(repo, RUST_TEST, RUST_WITH_NEW);
  const log = textLog(
    root,
    [
      'running 3 tests',
      'test old_rule ... ok',
      'test rejects_empty_plan ... FAILED',
      'test tests::accepts_single_tier ... FAILED',
      '',
      'failures:',
      '',
      '---- rejects_empty_plan stdout ----',
      '',
      "thread 'rejects_empty_plan' panicked at crates/domain/tests/plan_rules.rs:5:5:",
      'assertion `left == right` failed',
      '  left: 0',
      ' right: 1',
      '',
      'test result: FAILED. 1 passed; 2 failed; 0 ignored',
      '',
    ].join('\r\n'),
  );
  const result = run(repo, [log]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.lines.includes(`failed in red: ${RUST_TEST}:5 rejects_empty_plan · assertion \`left == right\` failed`));
  assert.ok(result.lines.includes(`failed in red: ${RUST_TEST}:8 tests::accepts_single_tier`));
  assert.equal(result.lines.at(-1), 'new tests: 2, failed: 2, passed: 0');
});

test('cargo: pula a linha do panic com id de thread e mostra a asserção', (t) => {
  const { root, repo } = createFixture(t, { [RUST_TEST]: RUST_BASE });
  writeInto(repo, RUST_TEST, RUST_WITH_NEW);
  const log = textLog(
    root,
    [
      'test rejects_empty_plan ... FAILED',
      '',
      '---- rejects_empty_plan stdout ----',
      '',
      "thread 'rejects_empty_plan' (9072) panicked at crates\\domain\\tests\\plan_rules.rs:5:18:",
      'assertion `left == right` failed',
      '',
    ].join('\n'),
  );
  const result = run(repo, [log]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.lines.includes(`failed in red: ${RUST_TEST}:5 rejects_empty_plan · assertion \`left == right\` failed`));
});

test('cargo: recusa quando o teste novo passa e ignora testes ignored', (t) => {
  const { root, repo } = createFixture(t, { [RUST_TEST]: RUST_BASE });
  writeInto(repo, RUST_TEST, RUST_WITH_NEW);
  const log = textLog(root, 'test rejects_empty_plan ... ok\ntest accepts_single_tier ... ignored\n');
  const result = run(repo, [log]);
  assert.equal(result.status, 1);
  assert.deepEqual(result.lines, [`passed in red: ${RUST_TEST}:5 rejects_empty_plan`, 'new tests: 1, failed: 0, passed: 1']);
});

test('cargo: erro de compilação não é vermelho', (t) => {
  const { root, repo } = createFixture(t, { [RUST_TEST]: RUST_BASE });
  writeInto(repo, RUST_TEST, RUST_WITH_NEW);
  const log = textLog(root, 'error[E0425]: cannot find function `plan` in this scope\nerror: could not compile\n');
  const result = run(repo, [log]);
  assert.equal(result.status, 1);
  assert.equal(result.lines.at(-1), 'new tests: 0, failed: 0, passed: 0');
});

test('cargo: --base compara com o commit anterior depois do commit da micro', (t) => {
  const { root, repo } = createFixture(t, { [RUST_TEST]: RUST_BASE });
  writeInto(repo, RUST_TEST, RUST_WITH_NEW);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'feat: regra']);
  const log = textLog(root, 'test old_rule ... ok\ntest rejects_empty_plan ... FAILED\n');
  assert.equal(run(repo, [log]).status, 1);
  const result = run(repo, [log, '--base', 'HEAD~1']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.lines.at(-1), 'new tests: 1, failed: 1, passed: 0');
});

test('uso inválido sai com 2', (t) => {
  const { root, repo } = createFixture(t, {});
  const log = textLog(root, '');
  for (const args of [[], ['--bogus'], [log, log], [log, '--base'], [log, '--name'], [log, '--name', '(']]) {
    const result = run(repo, args);
    assert.equal(result.status, 2, `args ${JSON.stringify(args)}`);
    assert.ok(result.stderr.includes('usage:'), result.stderr);
  }
});
