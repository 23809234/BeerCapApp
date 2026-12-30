import worker from '../worker/index.js';
let fail = 0;
const AI = { run: async (model, { audio }) => {
  if (fail > 0) { fail--; throw new Error('test: not now'); }
  if (typeof audio !== 'string' || !audio.length) throw new Error('test: the first model gets base64');
  return { text: ' Make the letters on the map bigger, please. ' };
} };
export default {
  fetch: (req, env, ctx) => { const m = new URL(req.url).pathname.match(/^\/test-fail\/(\d+)$/); if (m) { fail = +m[1]; return new Response('ok'); } return worker.fetch(req, { ...env, AI }, ctx); },
  scheduled: (e, env, ctx) => worker.scheduled(e, { ...env, AI }, ctx),
};
