// Guarded production deploy. The ONLY way to deploy: `npm run deploy` from a clean git worktree.
//
//   git worktree add --detach <dir-outside-the-repo> origin/main
//   cp -r .vercel <dir>/.vercel        (the CLI must target the existing project; never create one)
//   cd <dir> && npm run deploy         (add --dry-run to run every check and stop before deploying)
//
// It refuses, and stops at the first failure, unless:
//   (a) this is not the shared working folder (the main worktree);
//   (b) `git status --porcelain` is empty, now and again right before deploying;
//   (c) HEAD equals origin/main after a fetch;
//   (d) npm ci, tsc -b, vitest and the e2e suite all pass in this same directory.
// After deploying it checks that the production domain serves the new deployment, then runs the e2e
// suite against production (signed out: Playwright uses fresh contexts) from this same commit.
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';

const PROD = process.env.PROD_URL ?? 'https://bangkok-y10-condo-feasibility.vercel.app';
const dry = process.argv.includes('--dry-run');
const norm = (p) => path.resolve(p).replaceAll(String.fromCharCode(92), '/').toLowerCase();

function fail(msg) {
  console.error(`\nDEPLOY REFUSED: ${msg}`);
  process.exit(1);
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32', stdio: opts.capture ? ['ignore', 'pipe', opts.both ? 'pipe' : 'inherit'] : 'inherit', env: { ...process.env, ...opts.env } });
  if (r.status !== 0) fail(`\`${cmd} ${args.join(' ')}\` failed with exit code ${r.status}.`);
  return (r.stdout ?? '') + (opts.both ? (r.stderr ?? '') : '');
}
const git = (...a) => run('git', a, { capture: true }).trim();
const step = (s) => console.log(`\n=== ${s}`);

// Whatever happens, free the disk and memory this worktree's install uses (it is hundreds of MB).
// A script cannot remove the directory it runs in, so it also prints the command that removes the worktree.
let cleanupHint = '';
process.on('exit', () => {
  try { rmSync('node_modules', { recursive: true, force: true }); rmSync('test-results', { recursive: true, force: true }); } catch { /* best effort */ }
  if (cleanupHint) console.log(cleanupHint);
});

// (a) not the shared working folder
const top = realpathSync(git('rev-parse', '--show-toplevel'));
const mainTree = realpathSync(git('worktree', 'list', '--porcelain').split('\n')[0].replace(/^worktree /, '').trim());
if (norm(top) === norm(mainTree)) fail(`${top} is the shared working folder (the main worktree). Deploy from a separate worktree: git worktree add --detach <dir> origin/main`);
if (norm(process.cwd()) !== norm(top)) fail(`run it from the repository root (${top}), not ${process.cwd()}.`);
if (!existsSync('.vercel/project.json')) fail('.vercel/project.json is missing. Copy the shared folder\'s .vercel into this worktree so the CLI targets the existing project.');
cleanupHint = `
node_modules removed. Remove this worktree from the shared folder:
  git -C "${mainTree}" worktree remove --force "${top}"`;
step(`(a) ${top} is a separate worktree of ${mainTree}`);

// (b) clean tree
const clean = () => { if (git('status', '--porcelain') !== '') fail(`working tree is not clean:\n${git('status', '--porcelain')}`); };
clean();
step('(b) working tree is clean');

// (c) HEAD equals origin/main
git('fetch', 'origin');
const head = git('rev-parse', 'HEAD');
const origin = git('rev-parse', 'origin/main');
if (head !== origin) fail(`HEAD ${head.slice(0, 7)} is not origin/main ${origin.slice(0, 7)}. Push first (or git checkout --detach origin/main).`);
step(`(c) HEAD = origin/main = ${head.slice(0, 7)}`);

// (d) checks, in this directory
step('(d) npm ci');
run('npm', ['ci', '--no-fund', '--no-audit']);
step('(d) tsc -b');
run('npx', ['tsc', '-b']);
step('(d) vitest');
run('npx', ['vitest', 'run']);
step('(d) e2e (local)');
run('npx', ['playwright', 'test']);
clean(); // the checks must not have changed tracked or untracked files
step('(d) tsc, vitest and e2e passed in this directory; tree still clean');

if (dry) {
  console.log(`\nDRY RUN OK: ${head.slice(0, 7)} would be deployed. Nothing was deployed.`);
  process.exit(0);
}

step('deploy --prod');
const out = run('vercel', ['deploy', '--prod', '--yes'], { capture: true });
console.log(out);
const deployed = out.match(/https:\/\/bangkok-y10-condo-feasibility-[a-z0-9]+-[a-z0-9-]+\.vercel\.app/g)?.pop();
if (!deployed) fail('could not read the deployment URL from the Vercel output.');
// `vercel inspect` prints to stderr, so read both streams.
const inspect = run('vercel', ['inspect', PROD.replace(/^https:\/\//, '')], { capture: true, both: true });
const serving = inspect.match(/https:\/\/bangkok-y10-condo-feasibility-[a-z0-9]+-[a-z0-9-]+\.vercel\.app/)?.[0];
if (serving !== deployed) fail(`the production domain serves ${serving}, not the new deployment ${deployed}. After a rollback, run \`vercel promote ${deployed}\` and re-run the production e2e.`);
step(`production domain serves ${deployed}`);

step('e2e against production (signed out)');
run('npx', ['playwright', 'test'], { env: { BASE_URL: PROD } });
console.log(`\nDEPLOYED ${head.slice(0, 7)} -> ${PROD} (${deployed}); production e2e passed.`);
