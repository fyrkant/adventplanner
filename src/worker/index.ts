import { DurableObject, env } from 'cloudflare:workers'
import { Context, Data, Effect, Layer, Scheduler, Schema } from 'effect'
import {
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http'

import {
  Gift,
  Gifts,
  GiftsResponse,
  HEARTBEAT_PING,
  HEARTBEAT_PONG,
  LIVE_PATH,
  LoginRequest,
  SESSION_COOKIE,
} from '../shared/api'

declare global {
  namespace Cloudflare {
    interface Env {
      CALENDAR: DurableObjectNamespace<CalendarObject>
      PASSWORD?: string
    }
  }
}

const DEFAULT_PASSWORD = 'christmas2026'
const CALENDAR_NAME = 'advent-2026'
const SESSION_MAX_AGE_DAYS = 90

// DURABLE OBJECT

const GiftRow = Schema.Struct({
  day: Schema.Number,
  kid: Schema.String,
  text: Schema.String,
  bought: Schema.Number,
})

const decodeRows = Schema.decodeUnknownSync(Schema.Array(GiftRow))
const decodeGifts = Schema.decodeUnknownSync(Gifts)
const encodeGiftsMessage = Schema.encodeSync(
  Schema.fromJsonString(Schema.toCodecJson(GiftsResponse)),
)

export class CalendarObject extends DurableObject<Cloudflare.Env> {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS gifts (
      day INTEGER NOT NULL,
      kid TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      bought INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (day, kid)
    )`)
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(HEARTBEAT_PING, HEARTBEAT_PONG),
    )
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 })
    }
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.send(encodeGiftsMessage({ gifts: this.listGifts() }))
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketClose(socket: WebSocket, code: number, reason: string) {
    socket.close(code, reason)
  }

  listGifts(): Gifts {
    const rows = decodeRows(
      this.ctx.storage.sql
        .exec('SELECT day, kid, text, bought FROM gifts ORDER BY day, kid')
        .toArray(),
    )
    return decodeGifts(rows.map(row => ({ ...row, bought: row.bought === 1 })))
  }

  saveGift(gift: Gift): Gifts {
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO gifts (day, kid, text, bought, updated_at) VALUES (?, ?, ?, ?, ?)',
      gift.day,
      gift.kid,
      gift.text,
      gift.bought ? 1 : 0,
      Date.now(),
    )
    const gifts = this.listGifts()
    this.broadcast(gifts)
    return gifts
  }

  private broadcast(gifts: Gifts) {
    const message = encodeGiftsMessage({ gifts })
    this.ctx.getWebSockets().forEach(socket => {
      try {
        socket.send(message)
      } catch {
        socket.close(1011, 'Send failed')
      }
    })
  }
}

// ERRORS

class Unauthorized extends Data.TaggedError('Unauthorized') {}
class BadRequest extends Data.TaggedError('BadRequest') {}
class StorageFailed extends Data.TaggedError('StorageFailed')<{
  readonly cause: unknown
}> {}

// SERVICES

class Calendar extends Context.Service<
  Calendar,
  {
    readonly list: Effect.Effect<Gifts, StorageFailed>
    readonly save: (gift: Gift) => Effect.Effect<Gifts, StorageFailed>
  }
>()('adventplanner/Calendar') {}

const calendarStub = () =>
  env.CALENDAR.get(env.CALENDAR.idFromName(CALENDAR_NAME))

const fromStub = (call: () => Promise<unknown>) =>
  Effect.tryPromise({
    try: call,
    catch: cause => new StorageFailed({ cause }),
  }).pipe(
    Effect.flatMap(raw =>
      Schema.decodeUnknownEffect(Gifts)(raw).pipe(
        Effect.mapError(cause => new StorageFailed({ cause })),
      ),
    ),
  )

const CalendarLive = Layer.succeed(Calendar, {
  list: fromStub(() => calendarStub().listGifts()),
  save: gift => fromStub(() => calendarStub().saveGift(gift)),
})

// AUTH

const normalizePassword = (password: string) =>
  password.toLowerCase().replace(/\s+/g, '')

const expectedPassword = () =>
  normalizePassword(env.PASSWORD || DEFAULT_PASSWORD)

const sessionToken = Effect.promise(() =>
  crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`advent-session:${expectedPassword()}`),
  ),
).pipe(
  Effect.map(hash =>
    [...new Uint8Array(hash)]
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join(''),
  ),
)

const requireSession = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  const token = yield* sessionToken
  if (request.cookies[SESSION_COOKIE] !== token) {
    return yield* new Unauthorized()
  }
})

const sessionCookieOptions = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
} as const

// HANDLERS

type ApiError = Unauthorized | BadRequest | StorageFailed

const toResponse = <R>(
  handler: Effect.Effect<HttpServerResponse.HttpServerResponse, ApiError, R>,
) =>
  handler.pipe(
    Effect.catchTags({
      Unauthorized: () =>
        Effect.succeed(
          HttpServerResponse.jsonUnsafe(
            { error: 'unauthorized' },
            { status: 401 },
          ),
        ),
      BadRequest: () =>
        Effect.succeed(
          HttpServerResponse.jsonUnsafe(
            { error: 'bad request' },
            { status: 400 },
          ),
        ),
      StorageFailed: error =>
        Effect.logError('Calendar storage failed', error.cause).pipe(
          Effect.as(
            HttpServerResponse.jsonUnsafe(
              { error: 'storage failed' },
              { status: 500 },
            ),
          ),
        ),
    }),
  )

const login = Effect.gen(function* () {
  const { password } = yield* HttpServerRequest.schemaBodyJson(
    LoginRequest,
  ).pipe(Effect.mapError(() => new BadRequest()))
  if (normalizePassword(password) !== expectedPassword()) {
    return yield* new Unauthorized()
  }
  const token = yield* sessionToken
  return HttpServerResponse.empty({ status: 204 }).pipe(
    HttpServerResponse.setCookieUnsafe(SESSION_COOKIE, token, {
      ...sessionCookieOptions,
      maxAge: `${SESSION_MAX_AGE_DAYS} days`,
    }),
  )
})

const logout = Effect.succeed(
  HttpServerResponse.empty({ status: 204 }).pipe(
    HttpServerResponse.setCookieUnsafe(SESSION_COOKIE, '', {
      ...sessionCookieOptions,
      maxAge: 0,
    }),
  ),
)

const listGifts = Effect.gen(function* () {
  yield* requireSession
  const calendar = yield* Calendar
  const gifts = yield* calendar.list
  return yield* HttpServerResponse.schemaJson(GiftsResponse)({ gifts }).pipe(
    Effect.orDie,
  )
})

const saveGift = Effect.gen(function* () {
  yield* requireSession
  const gift = yield* HttpServerRequest.schemaBodyJson(Gift).pipe(
    Effect.mapError(() => new BadRequest()),
  )
  const calendar = yield* Calendar
  const gifts = yield* calendar.save(gift)
  return yield* HttpServerResponse.schemaJson(GiftsResponse)({ gifts }).pipe(
    Effect.orDie,
  )
})

// APP

const Routes = Layer.mergeAll(
  HttpRouter.add('POST', '/api/login', toResponse(login)),
  HttpRouter.add('POST', '/api/logout', logout),
  HttpRouter.add(
    'GET',
    '/api/gifts',
    toResponse(listGifts.pipe(Effect.provide(CalendarLive))),
  ),
  HttpRouter.add(
    'PUT',
    '/api/gifts',
    toResponse(saveGift.pipe(Effect.provide(CalendarLive))),
  ),
)

const SyncScheduler = Layer.succeed(
  Scheduler.Scheduler,
  new Scheduler.MixedScheduler('sync'),
)

const app = HttpRouter.toWebHandler(
  Routes.pipe(
    Layer.provide(HttpServer.layerServices),
    Layer.provideMerge(SyncScheduler),
  ),
  { disableLogger: true },
)

// LIVE UPDATES

const openLiveConnection = (request: Request) =>
  Effect.gen(function* () {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 })
    }
    const origin = request.headers.get('Origin')
    if (origin !== null && origin !== new URL(request.url).origin) {
      return new Response('Forbidden', { status: 403 })
    }
    yield* requireSession
    return yield* Effect.promise(() => calendarStub().fetch(request))
  }).pipe(
    Effect.provideService(
      HttpServerRequest.HttpServerRequest,
      HttpServerRequest.fromWeb(request),
    ),
    Effect.catchTag('Unauthorized', () =>
      Effect.succeed(new Response('Unauthorized', { status: 401 })),
    ),
  )

export default {
  fetch: request =>
    new URL(request.url).pathname === LIVE_PATH
      ? Effect.runPromise(openLiveConnection(request))
      : app.handler(request),
} satisfies ExportedHandler<Cloudflare.Env>
