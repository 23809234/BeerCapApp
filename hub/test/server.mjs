// Starts the Worker on this computer, plus a stand-in for Claude that records what it is sent.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
export const CODE = 'test-owner-code';

export async function start(port = 8790) {
  const state = join(here, '.state', String(port)), runs = [];
  rmSync(state, { recursive: true, force: true });
  const claude = createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; }).on('end', () => {
      if (claude.down) { res.writeHead(503).end(); return; }
      runs.push({ headers: req.headers, ...JSON.parse(JSON.parse(b).text) });
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ type: 'routine_fire', claude_code_session_id: 's', claude_code_session_url: 'https://claude.ai/code/session_test' }));
    });
  });
  await new Promise(ok => claude.listen(port + 1, '127.0.0.1', ok));
  const w = spawn(join(root, 'node_modules/.bin/wrangler'), ['dev', '-c', 'hub/test/wrangler.jsonc', '--local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0', '--persist-to', state, '--test-scheduled', '--show-interactive-dev-session=false',
    '--var', `OWNER_CODE:${CODE}`, '--var', `CLAUDE_URL:http://127.0.0.1:${port + 1}/fire`, '--var', 'CLAUDE_TOKEN:test-token'], { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' }, detached: true });
  let log = ''; w.stdout.on('data', d => { log += d; }); w.stderr.on('data', d => { log += d; });
  const url = `http://localhost:${port}`;
  const stop = () => { try { process.kill(-w.pid); } catch { /* gone */ } claude.close(); claude.closeAllConnections?.(); };
  for (let i = 0; ; i++) {
    try { if ((await fetch(url + '/robots.txt')).ok) break; } catch { /* not yet */ }
    if (i > 120 || w.exitCode !== null) { stop(); throw new Error('The Worker did not start:\n' + log); }
    await new Promise(ok => setTimeout(ok, 250));
  }
  return { url, runs, claude, stop, log: () => log, timer: () => fetch(url + '/__scheduled?cron=*/5+*+*+*+*') };
}
