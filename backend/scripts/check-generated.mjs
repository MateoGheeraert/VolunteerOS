/**
 * Checks that the generated files match their source (`pnpm check:generated`): the migrations match
 * src/db/schema, and openapi.json matches the controllers and schemas.
 *
 * Everything is generated in .check/ and compared, so nothing in the working tree changes: it is
 * safe next to uncommitted migrations and a running `pnpm dev` (which uses dist/).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const backend = new URL('../', import.meta.url);
const work = new URL('.check/', backend);
const problems = [];

/** Runs a JS file with node in backend/. Returns whether it succeeded, and prints why when not. */
function run(file, args = []) {
  const result = spawnSync(process.execPath, [file, ...args], {
    cwd: fileURLToPath(backend),
    // No stdin: drizzle-kit asks about renames, which must fail here instead of waiting.
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: 'postgres://check:check@localhost:5432/check' },
  });
  if (result.status !== 0) console.error(result.stdout, result.stderr);
  return result.status === 0;
}

const listFiles = (dir) => readdirSync(dir, { recursive: true }).sort().join('\n');

function checkMigrations() {
  const committed = new URL('src/db/migrations/', backend);
  const copy = new URL('migrations/', work);
  cpSync(committed, copy, { recursive: true });
  writeFileSync(
    new URL('drizzle.config.ts', work),
    "import base from '../drizzle.config';\nexport default { ...base, out: './.check/migrations' };\n",
  );

  const generated = run('node_modules/drizzle-kit/bin.cjs', [
    'generate',
    '--config=.check/drizzle.config.ts',
  ]);
  // Generating from an up-to-date schema writes nothing.
  if (!generated || listFiles(copy) !== listFiles(committed)) {
    problems.push("Schema changes without a migration. Run 'pnpm db:generate --name <what>'.");
  }
}

function checkOpenApi() {
  const built = run('node_modules/typescript/bin/tsc', [
    '-p',
    'tsconfig.build.json',
    '--outDir',
    '.check/dist',
    '--incremental',
    'false',
  ]);
  // The export writes openapi.json next to the folder it runs from: .check/openapi.json.
  if (!built || !run('.check/dist/openapi-export.js')) {
    problems.push('The OpenAPI document could not be generated (see above).');
    return;
  }
  const parse = (base) => JSON.stringify(JSON.parse(readFileSync(new URL('openapi.json', base))));
  if (parse(work) !== parse(backend)) {
    problems.push("backend/openapi.json is out of date. Run 'pnpm openapi:export' in backend/.");
  }
}

rmSync(work, { recursive: true, force: true });
mkdirSync(work);
try {
  checkMigrations();
  checkOpenApi();
} finally {
  rmSync(work, { recursive: true, force: true });
}

for (const problem of problems) console.error(`✗ ${problem}`);
if (problems.length > 0) process.exit(1);
console.log('✓ Migrations and openapi.json are up to date.');
