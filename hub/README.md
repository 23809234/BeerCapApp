# Private apps

One Cloudflare Worker (`wrangler.jsonc`, name `apps`) serves every private app, saves what people change, and collects the notes they send from the red tab. The address is `https://apps.<your name>.workers.dev`.

- `/` is the owner's inbox: plans to approve, new notes, people and their links. It opens with the owner code.
- `/caps/` is the cap collection. An app opens only with a personal link. The link becomes a cookie, and the home screen icon carries it too.

## Where things are

| | |
|---|---|
| `hub/apps.json` | the list of apps and the files each one is made of |
| `hub/build.mjs` | copies the apps and `hub/site` into `hub/dist`, adds the red tab to each app |
| `hub/overlay/<app>/` | files that replace the app's own in the private copy (the cap app saves online here, on its own device elsewhere) |
| `hub/site/shared.js` | saving on the device first, then online. Any app can use it |
| `hub/site/tab.js` | the red tab |
| `hub/site/inbox.*` | the owner's page |
| `hub/worker/` | the server: `who.js` who may open what, `saving.js` changes and photos, `notes.js` notes, plans and runs |
| `hub/ROUTINE.md` | what Claude is told when a note comes in or a plan is approved |
| `hub/test/` | `npm test` runs everything in a real browser against a Worker on your own computer |

## Setting it up

1. In Cloudflare: Workers & Pages, Create, import this repository, name it `apps`, deploy command `npx wrangler deploy`. The database is made on the first deploy. Every push to the default branch deploys again.
2. In the Worker's settings, Variables and Secrets, add a **secret** `OWNER_CODE`: at least 10 characters that nobody could guess. Open the address, sign in, and make a link for each person.
3. To have plans written and built: make a Claude scheduled task with the text of `hub/ROUTINE.md`, give it an API trigger, and add two more secrets: `CLAUDE_URL` (the trigger's address) and `CLAUDE_TOKEN` (its token). Allow the Worker's address in that task's network settings, so it can report back.

Secrets are never kept in this repository.

## A new app

Put its files in a folder, add it to `hub/apps.json`, and use `openShared('<app>', onRecords, onProblem)` from `../_hub/shared.js` for anything people can change. The page needs `<link rel="manifest" href="manifest.webmanifest">` and closes with `</body>`.
