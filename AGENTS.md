# Agent Development Notes

This is a Foldkit app. Read [`FOLDKIT.md`](./FOLDKIT.md) before writing any code in this project. It covers the architecture, the APIs, and the conventions the project is built on.

Foldkit owns `FOLDKIT.md` and replaces it whole on upgrade. This file is yours. Anything you want an agent to know about this project goes below, where an upgrade won't touch it.

`FOLDKIT.md` reads the line below to decide whether it has already offered to vendor the Foldkit source. Leave it in place.

subtree_prompted: false

## Project Notes

Domain vocabulary, deployment steps, local conventions that differ from Foldkit's defaults: write them here.

- Kids are `kajsa` and `linus` (see `Kid` in `src/shared/api.ts`). Gift days are the odd days 1–23; even days belong to the grandparents and hold no data.
- Shared Schemas live in `src/shared/api.ts` and are used by both the Foldkit client and the Worker. Change them there, not in either side.
- The Worker uses `effect/http` and is built once at module scope (`HttpRouter.toWebHandler`). Bindings come from `cloudflare:workers` `env`.
- Storage is one Durable Object named `advent-2026`. Its SQLite table is created in the constructor.
- `wrangler deploy` runs `npm run build` first (see `build` in `wrangler.jsonc`), so the Cloudflare Git integration needs no build command.
- Password comes from the `PASSWORD` secret, falling back to `christmas2026`. It is compared lowercased with whitespace removed.
- Live updates: `/api/live` is handled before the Effect router (it returns the Durable Object's 101 response untouched). The Durable Object broadcasts `{ gifts }` after every save. On the client, the `LiveSocket` ManagedResource is held while `live` is `Connecting` or `Connected`.
