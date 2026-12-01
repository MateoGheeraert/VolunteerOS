/**
 * Checks that the generated files match their source (`pnpm check:generated`): the migrations match
 * src/db/schema, and openapi.json matches the controllers and schemas.
 *
 * Everything is generated in .check/ and compared, so nothing in the working tree changes: it is
 * safe next to uncommitted migrations and a running `pnpm dev` (which uses dist/).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const backend = new URL('../', import.meta.url);
const work = new URL('.check/', backend);
const problems = [];

/** Runs a JS file with node in backend/. Returns its output, or null (and prints why) when it failed. */
function run(file, args = []) {
  const result = spawnSync(process.execPath, [file, ...args], {
    cwd: fileURLToPath(backend),
    // No stdin: drizzle-kit asks about renames, which must fail here instead of waiting.
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: 'postgres://check:check@localhost:5432/check' },
  });
  if (result.status === 0) return result.stdout;
  console.error(result.stdout, result.stderr);
  return null;
}

function checkMigrations() {
  const committed = new URL('src/db/migrations/', backend);
  const copy = new URL('migrations/', work);
  cpSync(committed, copy, { recursive: true });
  writeFileSync(
    new URL('drizzle.config.ts', work),
    "import base from '../drizzle.config';\nexport default { ...base, out: './.check/migrations' };\n",
  );

  const output = run('node_modules/drizzle-kit/bin.cjs', [
    'generate',
    '--config=.check/drizzle.config.ts',
  ]);
  // Only this line means up to date. drizzle-kit also exits with 0 and writes nothing when it can't
  // ask whether a column was renamed.
  if (!output?.includes('No schema changes')) {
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
  if (built === null || run('.check/dist/openapi-export.js') === null) {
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
