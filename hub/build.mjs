// Puts the apps and the shared parts into hub/dist, ready for the Worker to serve.
// The app's own files are copied as they are. Files in hub/overlay/<app> replace them in the copy.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = dirname(fileURLToPath(import.meta.url)), root = join(hub, '..'), dist = join(hub, 'dist');
const apps = JSON.parse(readFileSync(join(hub, 'apps.json'), 'utf8'));
// Cloudflare gives the branch name here when a build was not started by a push
const commit = (/^[0-9a-f]{40}$/.test(process.env.WORKERS_CI_COMMIT_SHA) ? process.env.WORKERS_CI_COMMIT_SHA : (() => { try { return execSync('git rev-parse HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); } catch { return 'local'; } })()).trim().slice(0, 7);
const version = `${new Date().toISOString().slice(0, 10)} ${commit}`;

function change(file, from, to) {
  const text = readFileSync(file, 'utf8');
  if (text.split(from).length !== 2) throw new Error(`${file}: expected exactly one "${from}"`);
  writeFileSync(file, text.replace(from, () => to));
}

rmSync(dist, { recursive: true, force: true });
cpSync(join(hub, 'site'), join(dist, '_hub'), { recursive: true });
for (const [id, app] of Object.entries(apps)) {
  if (!/^[a-z][a-z0-9-]{0,30}$/.test(id) || id === 'api') throw new Error(`"${id}" cannot be used as an app name`);
  const to = join(dist, id); mkdirSync(to, { recursive: true });
  for (const f of app.files) cpSync(join(root, app.folder, f), join(to, f), { recursive: true });
  if (existsSync(join(hub, 'overlay', id))) cpSync(join(hub, 'overlay', id), to, { recursive: true });
  change(join(to, 'index.html'), '</body>', `<script type="module" src="../_hub/tab.js" data-app="${id}" data-version="${version}"></script>\n</body>`);
  if (existsSync(join(to, 'sw.js'))) change(join(to, 'sw.js'), 'const SHELL = [', "const SHELL = ['../_hub/shared.js', '../_hub/tab.js', ");
}
console.log(`Built ${Object.keys(apps).join(', ')} at version ${version}`);
