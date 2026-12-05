import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const GAP_FLAG = '--gap';
const DEFAULT_GAP_MINUTES = 20;
const USAGE = `usage: measure.mjs <revision-range> [${GAP_FLAG} <minutes>]`;
const EXIT_OK = 0;
const EXIT_NO_COMMITS = 1;
const EXIT_USAGE = 2;

const POSITIVE_INTEGER = /^[1-9]\d*$/;
const STRICT_ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:Z|([+-])(\d{2}):(\d{2}))$/;
const FIELD_SEPARATOR = '\t';
const LOG_FORMAT = '--format=%H%x09%P%x09%cI';
const SHORT_HASH_LENGTH = 7;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;
const MILLISECONDS_PER_MINUTE = 60000;

function parseArgs(argv) {
  const state = { range: null, gap: DEFAULT_GAP_MINUTES, valid: true };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === GAP_FLAG) {
      index += 1;
      if (argv[index] === undefined || !POSITIVE_INTEGER.test(argv[index])) state.valid = false;
      else state.gap = Number(argv[index]);
    } else if (arg.startsWith('-') || state.range !== null) {
      state.valid = false;
    } else {
      state.range = arg;
    }
  }
  if (state.range === null) state.valid = false;
  return state;
}

function parseCommitDate(iso) {
  const match = STRICT_ISO_DATE.exec(iso);
  if (match === null) throw new Error(`unexpected commit date: ${iso}`);
  const [, year, month, day, hour, minute, second, sign, offsetHours, offsetMinutes] = match;
  const offset = sign === undefined ? 0 : (sign === '-' ? -1 : 1) * (Number(offsetHours) * MINUTES_PER_HOUR + Number(offsetMinutes));
  const localMinute =
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)) / MILLISECONDS_PER_MINUTE;
  return {
    epochMinute: localMinute - offset,
    epochSecond: (localMinute - offset) * SECONDS_PER_MINUTE + Number(second),
    date: `${year}-${month}-${day}`,
    dayMonth: `${day}/${month}`,
    time: `${hour}:${minute}`,
  };
}

function parseCommit(line) {
  const [hash, parents, iso] = line.split(FIELD_SEPARATOR);
  return {
    shortHash: hash.slice(0, SHORT_HASH_LENGTH),
    isMerge: parents.split(' ').filter((parent) => parent !== '').length > 1,
    ...parseCommitDate(iso),
  };
}

function readCommits(cwd, range) {
  const output = execFileSync('git', ['log', LOG_FORMAT, '--end-of-options', range, '--'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const commits = output
    .split(/\r?\n/)
    .filter((line) => line !== '')
    .map(parseCommit);
  return commits.sort((left, right) => left.epochSecond - right.epochSecond);
}

function formatDuration(minutes) {
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const rest = String(minutes % MINUTES_PER_HOUR).padStart(2, '0');
  return `${hours} h ${rest}`;
}

function timeFormatter(first, last) {
  if (first.date === last.date) return (commit) => commit.time;
  return (commit) => `${commit.dayMonth} ${commit.time}`;
}

function pausesOf(commits, gap) {
  const pauses = [];
  for (let index = 1; index < commits.length; index += 1) {
    const from = commits[index - 1];
    const to = commits[index];
    const minutes = to.epochMinute - from.epochMinute;
    if (minutes > gap) pauses.push({ from, to, minutes });
  }
  return pauses;
}

function commitsCell(commits) {
  const merges = commits.filter((commit) => commit.isMerge).length;
  if (merges === 0) return `${commits.length}`;
  return `${commits.length} (${merges} ${merges === 1 ? 'merge' : 'merges'})`;
}

function pausesCell(pauses, pausedMinutes) {
  if (pauses.length === 0) return '0';
  return `${pauses.length} · ${formatDuration(pausedMinutes)}`;
}

function reportOf(commits, gap) {
  const first = commits[0];
  const last = commits[commits.length - 1];
  const timeOf = timeFormatter(first, last);
  const duration = last.epochMinute - first.epochMinute;
  const pauses = pausesOf(commits, gap);
  const pausedMinutes = pauses.reduce((sum, pause) => sum + pause.minutes, 0);
  const lines = [
    `| Início → fim | Duração | Commits | Pausas acima de ${gap} min | Sem pausas |`,
    '|---|---|---|---|---|',
    `| ${timeOf(first)} → ${timeOf(last)} | ${formatDuration(duration)} | ${commitsCell(commits)} | ${pausesCell(pauses, pausedMinutes)} | ${formatDuration(duration - pausedMinutes)} |`,
  ];
  if (pauses.length > 0) {
    lines.push('');
    for (const pause of pauses) {
      lines.push(
        `- ${timeOf(pause.from)} → ${timeOf(pause.to)} (${formatDuration(pause.minutes)}), depois de \`${pause.from.shortHash}\``,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

export function runCli(argv, cwd) {
  const args = parseArgs(argv);
  if (!args.valid) {
    process.stderr.write(`${USAGE}\n`);
    return EXIT_USAGE;
  }
  let commits;
  try {
    commits = readCommits(cwd, args.range);
  } catch (error) {
    const stderr = error.stderr === undefined ? '' : String(error.stderr);
    process.stderr.write(stderr !== '' ? stderr : `measure: ${error.message}\n`);
    return EXIT_USAGE;
  }
  if (commits.length === 0) {
    process.stderr.write(`no commits in ${args.range}\n`);
    return EXIT_NO_COMMITS;
  }
  process.stdout.write(reportOf(commits, args.gap));
  return EXIT_OK;
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] !== undefined && resolve(process.argv[1]) === scriptPath) {
  process.exitCode = runCli(process.argv.slice(2), process.cwd());
}
