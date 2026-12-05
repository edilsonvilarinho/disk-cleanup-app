import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), 'measure.mjs');
const USAGE = 'usage: measure.mjs <revision-range> [--gap <minutes>]';
const BASE_DATE = '2026-11-01T08:00:00-03:00';
const MAIN_BRANCH = 'main';
const DEFAULT_HEADER = '| Início → fim | Duração | Commits | Pausas acima de 20 min | Sem pausas |';
const SEPARATOR = '|---|---|---|---|---|';
const RANGE = 'base..HEAD';

function createRepo(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'measure-')));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const git = (args, date) =>
    execFileSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: date === undefined ? process.env : { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    }).trim();
  const head = () => git(['rev-parse', 'HEAD']);
  const commitAt = (date) => {
    git(['commit', '-q', '--allow-empty', '-m', `commit at ${date}`], date);
    return head();
  };

  git(['init', '-q', '-b', MAIN_BRANCH]);
  git(['config', 'user.name', 'Measure']);
  git(['config', 'user.email', 'measure@example.invalid']);
  git(['config', 'commit.gpgsign', 'false']);
  commitAt(BASE_DATE);
  git(['tag', 'base']);

  return {
    repo,
    commitAt,
    commitsAt: (dates) => dates.map(commitAt),
    branch: (name) => git(['switch', '-q', '-c', name]),
    switchTo: (name) => git(['switch', '-q', name]),
    mergeAt: (name, date) => {
      git(['merge', '-q', '--no-ff', '--no-edit', '-m', `merge ${name}`, name], date);
      return head();
    },
  };
}

function runMeasure(cwd, args) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, TZ: 'UTC' },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, lines: result.stdout.split(/\r?\n/) };
}

function cellsOf(result) {
  const row = result.lines[2] ?? '';
  const [span, duration, commits, pauses, net] = row.split('|').slice(1, -1).map((cell) => cell.trim());
  return { span, duration, commits, pauses, net };
}

function at(day, time) {
  return `2026-${day}T${time}:00-03:00`;
}

describe('measure · times in the offset of each commit', () => {
  test('prints the table in the commit offset when the process runs in UTC', (t) => {
    const fx = createRepo(t);
    fx.commitsAt([
      '2026-11-30T14:04:54-03:00',
      at('11-30', '14:20'),
      at('11-30', '14:40'),
      at('11-30', '15:00'),
      at('11-30', '15:20'),
      at('11-30', '15:40'),
      '2026-11-30T15:56:20-03:00',
    ]);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(result.stdout, [DEFAULT_HEADER, SEPARATOR, '| 14:04 → 15:56 | 1 h 52 | 7 | 0 | 1 h 52 |', ''].join('\n'));
    assert.equal(result.status, 0);
  });

  test('orders commits by instant across different offsets', (t) => {
    const fx = createRepo(t);
    fx.commitsAt(['2026-12-01T10:00:00-03:00', '2026-12-01T12:45:00+00:00']);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(result.lines[2], '| 12:45 → 10:00 | 15 min | 2 | 0 | 15 min |');
  });

  test('prints both dates when the first and last commits fall on different days', (t) => {
    const fx = createRepo(t);
    fx.commitsAt([at('11-30', '23:50'), at('12-01', '00:10')]);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(cellsOf(result).span, '30/11 23:50 → 01/12 00:10');
    assert.equal(cellsOf(result).duration, '20 min');
  });
});

describe('measure · duration format', () => {
  test('prints minutes below one hour', (t) => {
    const fx = createRepo(t);
    fx.commitsAt([at('11-30', '10:00'), at('11-30', '10:27')]);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(cellsOf(result).duration, '27 min');
  });

  test('prints two-digit minutes on a full hour', (t) => {
    const fx = createRepo(t);
    fx.commitsAt([at('11-30', '10:00'), at('11-30', '12:00')]);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(cellsOf(result).duration, '2 h 00');
  });
});

describe('measure · commit count', () => {
  test('marks a single merge', (t) => {
    const fx = createRepo(t);
    fx.branch('side');
    fx.commitAt(at('11-30', '10:00'));
    fx.switchTo(MAIN_BRANCH);
    fx.commitAt(at('11-30', '10:05'));
    fx.mergeAt('side', at('11-30', '10:10'));

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(cellsOf(result).commits, '3 (1 merge)');
  });

  test('pluralizes two merges', (t) => {
    const fx = createRepo(t);
    fx.branch('first');
    fx.commitAt(at('11-30', '10:00'));
    fx.switchTo(MAIN_BRANCH);
    fx.mergeAt('first', at('11-30', '10:05'));
    fx.branch('second');
    fx.commitAt(at('11-30', '10:10'));
    fx.switchTo(MAIN_BRANCH);
    fx.mergeAt('second', at('11-30', '10:15'));

    const result = runMeasure(fx.repo, [RANGE]);

    assert.match(cellsOf(result).commits, / \(2 merges\)$/);
  });
});

describe('measure · pauses', () => {
  test('counts only a gap strictly above the default limit', (t) => {
    const fx = createRepo(t);
    fx.commitsAt([at('11-30', '10:00'), at('11-30', '10:20'), at('11-30', '10:41')]);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(cellsOf(result).pauses, '1 · 21 min');
  });

  test('uses the gap flag in the limit and in the header', (t) => {
    const fx = createRepo(t);
    fx.commitsAt([at('11-30', '10:00'), at('11-30', '10:25')]);

    const result = runMeasure(fx.repo, [RANGE, '--gap', '30']);

    assert.equal(result.lines[0], '| Início → fim | Duração | Commits | Pausas acima de 30 min | Sem pausas |');
    assert.equal(cellsOf(result).pauses, '0');
  });

  test('lists each pause with the short hash of the commit that opens it', (t) => {
    const fx = createRepo(t);
    const [, opening] = fx.commitsAt([at('11-30', '18:27'), at('11-30', '19:10'), at('11-30', '19:43')]);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.ok(
      result.lines.includes(`- 19:10 → 19:43 (33 min), depois de \`${opening.slice(0, 7)}\``),
      `stdout was: ${result.stdout}`,
    );
  });

  test('opens the pause at the latest commit of a shared minute', (t) => {
    const fx = createRepo(t);
    const [, , latest] = fx.commitsAt([
      '2026-11-30T18:00:00-03:00',
      '2026-11-30T19:10:05-03:00',
      '2026-11-30T19:10:40-03:00',
      '2026-11-30T19:43:00-03:00',
    ]);

    const result = runMeasure(fx.repo, [RANGE]);

    assert.ok(
      result.lines.includes(`- 19:10 → 19:43 (33 min), depois de \`${latest.slice(0, 7)}\``),
      `stdout was: ${result.stdout}`,
    );
  });

  test('prints the table, a blank line and one line per pause', (t) => {
    const fx = createRepo(t);
    const [, first, , second] = fx.commitsAt(
      ['18:27', '18:40', '19:13', '19:30', '20:02'].map((time) => at('11-30', time)),
    );

    const result = runMeasure(fx.repo, [RANGE]);

    assert.equal(
      result.stdout,
      [
        DEFAULT_HEADER,
        SEPARATOR,
        '| 18:27 → 20:02 | 1 h 35 | 5 | 2 · 1 h 05 | 30 min |',
        '',
        `- 18:40 → 19:13 (33 min), depois de \`${first.slice(0, 7)}\``,
        `- 19:30 → 20:02 (32 min), depois de \`${second.slice(0, 7)}\``,
        '',
      ].join('\n'),
    );
  });

  test('subtracts the pauses from the duration', (t) => {
    const fx = createRepo(t);
    fx.commitsAt(
      [
        '18:27', '19:00', '19:20', '19:40', '20:00', '20:20', '20:40', '21:00', '21:20',
        '21:40', '22:00', '22:20', '22:40', '23:00', '23:20', '23:22', '23:54',
      ].map((time) => at('11-30', time)),
    );

    const result = runMeasure(fx.repo, [RANGE]);

    assert.deepEqual(
      [cellsOf(result).duration, cellsOf(result).pauses, cellsOf(result).net],
      ['5 h 27', '2 · 1 h 05', '4 h 22'],
    );
  });
});

describe('measure · errors', () => {
  test('reports an empty range and exits 1', (t) => {
    const fx = createRepo(t);

    const result = runMeasure(fx.repo, ['HEAD..HEAD']);

    assert.equal(result.stderr, 'no commits in HEAD..HEAD\n');
    assert.equal(result.status, 1);
  });

  for (const args of [[], ['a..b', 'c..d'], [RANGE, '--x'], [RANGE, '--gap'], [RANGE, '--gap', '0'],
    [RANGE, '--gap', '-5'], [RANGE, '--gap', '1.5']]) {
    test(`prints the usage line and exits 2 for [${args.join(' ')}]`, (t) => {
      const fx = createRepo(t);

      const result = runMeasure(fx.repo, args);

      assert.equal(result.stderr, `${USAGE}\n`);
      assert.equal(result.status, 2);
    });
  }

  test('passes the git error through and exits 2 on an invalid revision', (t) => {
    const fx = createRepo(t);

    const result = runMeasure(fx.repo, ['nope..HEAD']);

    assert.notEqual(result.stderr.trim(), '');
    assert.equal(result.status, 2);
  });
});
