# Advent planner

Gift planner for Kajsa and Linus's advent calendar, December 2026. Odd days are ours, even days are the grandparents'.

- **Client:** [Foldkit](https://foldkit.dev) (Elm architecture on Effect), built with Vite into `dist/`
- **Server:** Cloudflare Worker using `effect/http` (`HttpRouter.toWebHandler`)
- **Storage:** one SQLite-backed Durable Object (`CalendarObject`) holding a row per gift slot. It also pushes changes to every open page over WebSockets.
- **Auth:** [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/) in front of the Worker. It can optionally verify the Access JWT itself too (see below).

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
2. Worker → Domains → enable Cloudflare Access. Edit the policy so it includes the allowed email addresses and allows One-time PIN. Make sure Preview URLs are covered too, or turned off, since they reach the same data.

That's all it needs.

**Optional extra check:** set `TEAM_DOMAIN` (`https://<team>.cloudflareaccess.com`) and `POLICY_AUD` (the Access app's AUD tag) as Worker variables. The Worker then also verifies the Access JWT on every request, so a URL that Access doesn't cover can't reach the data. Without them, the Worker trusts Access to have done the sign-in. `keep_vars` in `wrangler.jsonc` keeps dashboard variables when you deploy again.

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
src/shared/api.ts            Effect Schemas shared by client and Worker (Gift, error codes)
src/worker/index.ts          Worker routes, Access check, CalendarObject Durable Object

src/client/                  Foldkit app (Elm architecture, same split as Foldkit's kanban example)
  entry.ts                   boots the runtime
  main.ts                    init, and wires the pieces together
  model.ts                   Model: session, live connection, saved notice
  message.ts                 every Message the app can receive
  update.ts                  how each Message changes the Model and which Commands it starts
  command.ts                 side effects: HTTP calls, timers, heartbeat
  subscription.ts            polling while offline, live socket messages, heartbeat, page visibility
  liveSocket.ts              the WebSocket as a ManagedResource
  constant.ts                timings (save debounce, retry, reconnect, heartbeat)
  domain/calendar.ts         days, kids, weekdays, candy days, "today"
  domain/slot.ts             a gift slot and how local edits merge with pushed updates
  domain/grandparents.ts     the grandparents' list for the even days (read-only, edit here)
  view/view.ts               page shell: loading, error, or calendar
  view/header.ts             title, countdown, live indicator, progress
  view/door.ts               one door: weekday, candy tag, gift inputs
  view/saveStatus.ts         the Saving… / Saved pill
  view/status.ts             loading and error screens
  styles.css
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
