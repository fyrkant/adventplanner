import { DurableObject, env } from 'cloudflare:workers'
import { Context, Data, Effect, Layer, Scheduler, Schema } from 'effect'
import {
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from 'effect/http'
import { createRemoteJWKSet, jwtVerify } from 'jose'

import {
  Gift,
  Gifts,
  GiftsResponse,
  HEARTBEAT_PING,
  ApiErrorBody,
  ApiErrorCode,
  HEARTBEAT_PONG,
  LIVE_PATH,
} from '../shared/api'

declare global {
  namespace Cloudflare {
    interface Env {
      CALENDAR: DurableObjectNamespace<CalendarObject>
      TEAM_DOMAIN?: string
      POLICY_AUD?: string
    }
  }
}

const CALENDAR_NAME = 'advent-2026'
const ACCESS_JWT_HEADER = 'cf-access-jwt-assertion'
const LOCAL_DEV_HOSTNAMES = ['localhost', '127.0.0.1']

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

class Unauthorized extends Data.TaggedError('Unauthorized')<{
  readonly reason: string
}> {}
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

const hostnameOf = (request: HttpServerRequest.HttpServerRequest) =>
  (request.headers['host'] ?? '').replace(/:\d+$/, '')

const normalizeTeamDomain = (value: string | undefined) => {
  const trimmed = value?.trim().replace(/\/+$/, '')
  if (!trimmed) {
    return undefined
  }
  return /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`
}

const verifyAccessToken = (
  token: string,
  teamDomain: string,
  audience: string,
) =>
  Effect.tryPromise({
    try: () =>
      jwtVerify(
        token,
        createRemoteJWKSet(new URL('/cdn-cgi/access/certs', teamDomain)),
        { issuer: teamDomain, audience },
      ),
    catch: cause =>
      new Unauthorized({
        reason: cause instanceof Error ? cause.message : String(cause),
      }),
  })

const requireAccess = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest
  if (LOCAL_DEV_HOSTNAMES.includes(hostnameOf(request))) {
    return
  }
  const teamDomain = normalizeTeamDomain(env.TEAM_DOMAIN)
  const audience = env.POLICY_AUD?.trim()
  if (!teamDomain || !audience) {
    return
  }
  const token = request.headers[ACCESS_JWT_HEADER]
  if (!token) {
    return yield* new Unauthorized({
      reason:
        'No Cf-Access-Jwt-Assertion header. Is Access enabled for this hostname?',
    })
  }
  yield* verifyAccessToken(token, teamDomain, audience)
})

// HANDLERS

type ApiError = Unauthorized | BadRequest | StorageFailed

const apiError = (error: ApiErrorCode, detail?: string): ApiErrorBody =>
  detail === undefined ? { error } : { error, detail }

const toResponse = <R>(
  handler: Effect.Effect<HttpServerResponse.HttpServerResponse, ApiError, R>,
) =>
  handler.pipe(
    Effect.catchTags({
      Unauthorized: ({ reason }) =>
        Effect.logWarning('Rejected Cloudflare Access token', reason).pipe(
          Effect.as(
            HttpServerResponse.jsonUnsafe(apiError('unauthorized', reason), {
              status: 401,
            }),
          ),
        ),
      BadRequest: () =>
        Effect.succeed(
          HttpServerResponse.jsonUnsafe(apiError('bad_request'), {
            status: 400,
          }),
        ),
      StorageFailed: error =>
        Effect.logError('Calendar storage failed', error.cause).pipe(
          Effect.as(
            HttpServerResponse.jsonUnsafe(apiError('storage_failed'), {
              status: 500,
            }),
          ),
        ),
    }),
  )

const listGifts = Effect.gen(function* () {
  yield* requireAccess
  const calendar = yield* Calendar
  const gifts = yield* calendar.list
  return yield* HttpServerResponse.schemaJson(GiftsResponse)({ gifts }).pipe(
    Effect.orDie,
  )
})

const saveGift = Effect.gen(function* () {
  yield* requireAccess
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
    yield* requireAccess
    return yield* Effect.promise(() => calendarStub().fetch(request))
  }).pipe(
    Effect.provideService(
      HttpServerRequest.HttpServerRequest,
      HttpServerRequest.fromWeb(request),
    ),
    Effect.catchTags({
      Unauthorized: () =>
        Effect.succeed(new Response('Unauthorized', { status: 401 })),
    }),
  )

export default {
  fetch: request =>
    new URL(request.url).pathname === LIVE_PATH
      ? Effect.runPromise(openLiveConnection(request))
      : app.handler(request),
} satisfies ExportedHandler<Cloudflare.Env>
