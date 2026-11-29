# Advent planner

Gift planner for Kajsa and Linus's advent calendar, December 2026. Odd days are ours, even days are the grandparents'.

- **Client:** [Foldkit](https://foldkit.dev) (Elm architecture on Effect), built with Vite into `dist/`
- **Server:** Cloudflare Worker using `effect/http` (`HttpRouter.toWebHandler`)
- **Storage:** one SQLite-backed Durable Object (`CalendarObject`) holding a row per gift slot. It also pushes changes to every open page over WebSockets.
- **Auth:** one shared password. Case and spaces are ignored, so "Christmas 2026" and "christmas2026" both work. A successful login sets an HttpOnly session cookie that lasts 90 days.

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

### Changing the password

The default password is `christmas2026`. This repo is public, so anyone reading the code can see that default. To use another password, set a secret. This works from the dashboard (Worker → Settings → Variables and Secrets) or from the CLI:

```sh
npx wrangler secret put PASSWORD
```

Changing it signs everyone out.

## Develop

```sh
npm install
npm run dev        # builds the client, then serves Worker + assets + Durable Object on :8787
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

| Method | Path          | Body                         | Notes                           |
| ------ | ------------- | ---------------------------- | ------------------------------- |
| POST   | `/api/login`  | `{ password }`               | 204 + cookie, or 401            |
| POST   | `/api/logout` |                              | Clears the cookie               |
| GET    | `/api/gifts`  |                              | `{ gifts: Gift[] }`             |
| PUT    | `/api/gifts`  | `{ day, kid, text, bought }` | Odd days 1–23, text ≤ 200 chars |
| GET    | `/api/live`   | WebSocket upgrade            | Needs the session cookie        |

## Live updates

Every open page keeps a WebSocket to the Durable Object, which uses the hibernation API so idle sockets cost nothing. When a gift is saved, the Durable Object pushes the full list to every socket as `{ gifts }`, so the other phone updates right away. On connect it sends the current list too.

- The client saves each gift slot on its own: 700 ms after you stop typing, or right away when you tick "bought".
- Pushed updates only touch slots you aren't in the middle of saving, so incoming changes never overwrite your typing.
- The client sends `ping` every 30 s. The Durable Object answers `pong` through `setWebSocketAutoResponse`, without waking up.
- If the socket drops, the client reconnects with backoff (2 s, 4 s, 8 s … up to 30 s). It reconnects right away and fetches again when the page becomes visible, and falls back to fetching every 15 s while it's offline.
