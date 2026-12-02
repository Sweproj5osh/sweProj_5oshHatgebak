/**
 * The five presentation demos with one command, on any machine with Node.js 24:   npm run demo
 *
 * It finds the database by itself: POSTGRES_URL in the shell, else in the repository's .env, else the development
 * PostgreSQL of db/compose.yaml, which it starts through Docker when it is not answering. Then it runs the demos in
 * order, counts every PASS and FAIL they print, and exits non-zero when any claim failed or a demo could not run.
 * A subset by number also works:   npm run demo -- 1 5
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { POSTGRES_URL_VARIABLE, withoutPassword } from '../src/server/adapters/postgres/postgres-url';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '..');
const DEMOS = [
  '01-driver-journey',
  '02-fees-and-payment',
  '03-integrity-guarantees',
  '04-jobs-and-money-check',
  '05-driver-badge-and-feedback',
] as const;
const MINIMUM_NODE_MAJOR = 24;
const COMPOSE_FILE = path.join('db', 'compose.yaml');
/** The database db/compose.yaml serves (docs/setup/database.md): host port 5433, so a local PostgreSQL on 5432 is never touched. */
const COMPOSE_DATABASE_URL = 'postgres://sayes:sayes@localhost:5433/postgres';
const CONNECT_TIMEOUT_MILLISECONDS = 3_000;
const DATABASE_START_ATTEMPTS = 20;
const ATTEMPT_PAUSE_MILLISECONDS = 1_500;

interface DemoResult {
  readonly demo: string;
  readonly passed: number;
  readonly failed: number;
  readonly exitCode: number;
}

async function main(): Promise<number> {
  requireNodeVersion();
  const chosen = chosenDemos(process.argv.slice(2));
  const databaseUrl = await databaseUrlThatAnswers();
  if (databaseUrl === undefined) {
    return 1;
  }
  console.log(`Database: ${withoutPassword(databaseUrl)}\n`);
  const results = chosen.map((demo) => runDemo(demo, databaseUrl));
  return summarise(results);
}

function requireNodeVersion(): void {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < MINIMUM_NODE_MAJOR) {
    throw new Error(`Node.js ${MINIMUM_NODE_MAJOR} or later is needed (this is ${process.versions.node}); see README.md`);
  }
}

/** Numbers on the command line pick demos (1 to 5); none means all five. */
function chosenDemos(arguments_: readonly string[]): readonly string[] {
  if (arguments_.length === 0) {
    return DEMOS;
  }
  return arguments_.map((argument) => {
    const demo = DEMOS[Number(argument) - 1];
    if (demo === undefined) {
      throw new Error(`no demo ${argument}: choose from 1 to ${DEMOS.length}`);
    }
    return demo;
  });
}

/** The first database that answers: the shell's, the .env file's, or the compose one, started when needed. */
async function databaseUrlThatAnswers(): Promise<string | undefined> {
  const configured = process.env[POSTGRES_URL_VARIABLE]?.trim() || urlFromDotEnv();
  if (configured !== undefined) {
    if (await answers(configured)) {
      return configured;
    }
    console.error(`${POSTGRES_URL_VARIABLE} is set to ${withoutPassword(configured)}, but that database does not answer. Start it, or unset the variable to use the Docker one.`);
    return undefined;
  }
  if (await answers(COMPOSE_DATABASE_URL)) {
    return COMPOSE_DATABASE_URL;
  }
  console.log(`No ${POSTGRES_URL_VARIABLE} set and the development database is not running: starting it with Docker (${COMPOSE_FILE}).`);
  if (!startComposeDatabase()) {
    console.error(`Docker could not start it. Install Docker Desktop and try again, or set ${POSTGRES_URL_VARIABLE} to any PostgreSQL 14+ whose role may create databases (docs/setup/database.md).`);
    return undefined;
  }
  for (let attempt = 1; attempt <= DATABASE_START_ATTEMPTS; attempt += 1) {
    if (await answers(COMPOSE_DATABASE_URL)) {
      return COMPOSE_DATABASE_URL;
    }
    await pause(ATTEMPT_PAUSE_MILLISECONDS);
  }
  console.error('The Docker database started but never answered; see docs/setup/database.md.');
  return undefined;
}

function urlFromDotEnv(): string | undefined {
  const dotEnv = path.join(REPOSITORY_ROOT, '.env');
  if (!existsSync(dotEnv)) {
    return undefined;
  }
  const line = readFileSync(dotEnv, 'utf8').split('\n').map((text) => text.trim()).find((text) => text.startsWith(`${POSTGRES_URL_VARIABLE}=`));
  const value = line?.slice(POSTGRES_URL_VARIABLE.length + 1).trim().replace(/^["']|["']$/g, '');
  return value === undefined || value === '' ? undefined : value;
}

async function answers(url: string): Promise<boolean> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: CONNECT_TIMEOUT_MILLISECONDS });
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

function startComposeDatabase(): boolean {
  const started = spawnSync('docker', ['compose', '-f', COMPOSE_FILE, 'up', '-d'], { cwd: REPOSITORY_ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  return started.status === 0;
}

/** One demo in its own process, its output shown as it comes and counted afterwards. */
function runDemo(demo: string, databaseUrl: string): DemoResult {
  console.log(`\n${'='.repeat(100)}\n${demo}\n${'='.repeat(100)}`);
  const run = spawnSync(process.execPath, ['--import', 'tsx', path.join('demo', `${demo}.ts`)], {
    cwd: REPOSITORY_ROOT,
    env: { ...process.env, [POSTGRES_URL_VARIABLE]: databaseUrl },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(run.stdout ?? '');
  process.stderr.write(run.stderr ?? '');
  const lines = (run.stdout ?? '').split('\n');
  const count = (word: string) => lines.filter((line) => new RegExp(`^\\s*(\\x1b\\[[0-9;]*m)*${word}\\b`).test(line)).length;
  return { demo, passed: count('PASS'), failed: count('FAIL'), exitCode: run.status ?? 1 };
}

function summarise(results: readonly DemoResult[]): number {
  console.log(`\n${'='.repeat(100)}\nSummary\n${'='.repeat(100)}`);
  for (const result of results) {
    const verdict = result.exitCode === 0 && result.failed === 0 ? 'ok' : 'FAILED';
    console.log(`${result.demo.padEnd(32)} PASS ${String(result.passed).padStart(3)}   FAIL ${String(result.failed).padStart(3)}   ${verdict}`);
  }
  const passed = results.reduce((sum, result) => sum + result.passed, 0);
  const failed = results.reduce((sum, result) => sum + result.failed, 0);
  const broken = results.filter((result) => result.exitCode !== 0 || result.failed > 0).length;
  console.log(`\n${results.length} demos, ${passed} PASS, ${failed} FAIL${broken === 0 ? '. All good.' : `, ${broken} demo(s) failed.`}`);
  return broken === 0 ? 0 : 1;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
