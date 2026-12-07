# DuoTrace

DuoTrace helps League of Legends players find games that two Riot IDs have in common.

Enter two Riot IDs in the `GameName#TAG` format, choose their server region, and DuoTrace searches the match history Riot makes available. It shows each shared game’s queue, duration, champions, KDA, patch, and whether the players were on the same team or opposing teams.

Searches start on the latest patch once Riot's version list loads. If it is unavailable, All patches keeps searches usable. Open Patches to select multiple versions or search for a patch number. Selections stay checked while you filter the list.

Shared games appear as the histories are scanned. Stop a search to keep the games found so far, or clear results to cancel and reset it. Scans check up to 10,000 games per player.

## Local development

Run `npm ci`, copy `.dev.vars.example` to `.dev.vars`, and set `RIOT_API_KEY` there. Start the Worker with `npm run dev:api` and Vite with `npm run dev` in a second terminal. Vite forwards `/api` requests to the local Worker on port 8787.

Run `npm test` for the search and Worker checks, `npm run build` for a production build, and `npm run deploy` to publish the Worker and frontend together.

Run `npm run test:browser` for keyboard, patch selection, search results and responsive layout checks. These use mocked Riot responses and send no requests to Riot. Chrome is required; set `CHROME_PATH` if it is not installed in a standard location.

The live application is [duotrace.riftgg.workers.dev](https://duotrace.riftgg.workers.dev/). GitHub Pages redirects there because the search API runs in the Worker. Its API key is a Cloudflare secret; update it with `npx wrangler secret put RIOT_API_KEY`. Riot development keys expire after 24 hours, so a public application needs an appropriate longer-lived key. Never commit credentials.
