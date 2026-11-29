# Advent planner

Gift planner for Kajsa and Linus's advent calendar, December 2026. Odd days are ours, even days are the grandparents'.

- **Client:** [Foldkit](https://foldkit.dev) (Elm architecture on Effect), built with Vite into `dist/`
- **Server:** Cloudflare Worker using `effect/http` (`HttpRouter.toWebHandler`)
- **Storage:** one SQLite-backed Durable Object (`CalendarObject`) holding a row per gift slot. It also pushes changes to every open page over WebSockets.
- **Auth:** [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/) in front of the Worker. The Worker verifies the Access JWT on every API and WebSocket request.

## Deploy

### From the Cloudflare dashboard (works on a phone)

1. Workers & Pages → Create → Import a repository → pick `fyrkant/adventplanner`.
2. Leave the build command empty and keep the deploy command as `npx wrangler deploy`. Wrangler runs `npm run build` before deploying (see `build` in `wrangler.jsonc`).
3. Every push to `main` deploys again.

### From a laptop

```sh
npm install
npx wrangler login
npm run deploy
```

### Cloudflare Access

The app has no login of its own. Put it behind Access instead:

1. Zero Trust → Integrations → Identity providers → add **One-time PIN**, so people sign in with an emailed code and don't need a Cloudflare account.
2. Worker → Domains → enable Cloudflare Access. Edit the policy so it includes the allowed email addresses and allows One-time PIN.
3. Add two variables to the Worker (Settings → Variables and Secrets). Both values are shown when you enable Access, and in the Access application's settings:
   - `TEAM_DOMAIN`: `https://<your-team-name>.cloudflareaccess.com`
   - `POLICY_AUD`: the Access application's AUD tag

`keep_vars` in `wrangler.jsonc` keeps those dashboard variables when you deploy again. Until both are set, the API answers 500 (`access not configured`) on any non-local hostname, so it fails closed.

## Develop

```sh
npm install
npm run dev        # builds the client, then serves Worker + assets + Durable Object on :8787
                   # requests to localhost / 127.0.0.1 skip the Access check
npm run typecheck
npm run format
```

## Layout

```
src/shared/api.ts     Effect Schemas shared by client and Worker (Gift, requests, responses)
src/worker/index.ts   Worker routes, auth, CalendarObject Durable Object
src/client/main.ts    Foldkit Model, Messages, update, Commands, live socket, Subscriptions
src/client/view.ts    Foldkit view
src/client/styles.css
```

## API

| Method | Path         | Body                         | Notes                           |
| ------ | ------------ | ---------------------------- | ------------------------------- |
| GET    | `/api/gifts` |                              | `{ gifts: Gift[] }`             |
| PUT    | `/api/gifts` | `{ day, kid, text, bought }` | Odd days 1–23, text ≤ 200 chars |
| GET    | `/api/live`  | WebSocket upgrade            | Access JWT + same-origin check  |

## Live updates

Every open page keeps a WebSocket to the Durable Object, which uses the hibernation API so idle sockets cost nothing. When a gift is saved, the Durable Object pushes the full list to every socket as `{ gifts }`, so the other phone updates right away. On connect it sends the current list too.

- The client saves each gift slot on its own: 700 ms after you stop typing, or right away when you tick "bought".
- Pushed updates only touch slots you aren't in the middle of saving, so incoming changes never overwrite your typing.
- The client sends `ping` every 30 s. The Durable Object answers `pong` through `setWebSocketAutoResponse`, without waking up.
- If the socket drops, the client reconnects with backoff (2 s, 4 s, 8 s … up to 30 s). It reconnects right away and fetches again when the page becomes visible, and falls back to fetching every 15 s while it's offline.
