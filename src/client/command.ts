import { Clock, Duration, Effect, Match, Option, Schema } from 'effect'
import { HttpClient, HttpClientRequest } from 'effect/http'
import { Command, Http } from 'foldkit'

import {
  ApiErrorBody,
  Gift,
  GiftsResponse,
  HEARTBEAT_PING,
  Kid,
} from '../shared/api'
import {
  MAX_RECONNECT_DELAY_SECONDS,
  RETRY_DELAY,
  SAVE_DELAY,
  SAVED_NOTICE_DURATION,
} from './constant'
import { toCalendarDay } from './domain'
import { LiveSocket } from './liveSocket'
import { Message } from './message'
import { LoadProblem } from './model'

// CALENDAR

export const GetCalendarDay = Command.define('GetCalendarDay', {
  messages: [Message.CompletedGetCalendarDay],
  execute: Clock.currentTimeMillis.pipe(
    Effect.map(millis =>
      Message.CompletedGetCalendarDay({ calendarDay: toCalendarDay(millis) }),
    ),
  ),
})

// LOADING

const toLoadProblem = (
  status: number,
  maybeBody: Option.Option<ApiErrorBody>,
): LoadProblem =>
  Option.match(maybeBody, {
    onNone: () => LoadProblem.ServerError({ status }),
    onSome: body =>
      Match.value(body.error).pipe(
        Match.withReturnType<LoadProblem>(),
        Match.when('unauthorized', () =>
          LoadProblem.AccessRejected({ detail: body.detail ?? '' }),
        ),
        Match.orElse(() => LoadProblem.ServerError({ status })),
      ),
  })

export const FetchGifts = Command.define('FetchGifts', {
  messages: [Message.SucceededFetchGifts, Message.FailedFetchGifts],
  execute: Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const response = yield* client.execute(HttpClientRequest.get('/api/gifts'))
    if (response.status !== 200) {
      const maybeBody = Schema.decodeUnknownOption(ApiErrorBody)(
        yield* response.json.pipe(Effect.orElseSucceed(() => null)),
      )
      return Message.FailedFetchGifts({
        problem: toLoadProblem(response.status, maybeBody),
      })
    }
    const { gifts } = yield* Schema.decodeUnknownEffect(GiftsResponse)(
      yield* response.json,
    )
    return Message.SucceededFetchGifts({ gifts })
  }).pipe(
    Effect.catch(() =>
      Effect.succeed(
        Message.FailedFetchGifts({ problem: LoadProblem.Unreachable() }),
      ),
    ),
    Effect.provide(Http.layer),
  ),
})

// SAVING

export const WaitBeforeSave = Command.define('WaitBeforeSave', {
  args: { day: Schema.Number, kid: Kid, revision: Schema.Number },
  messages: [Message.CompletedWaitBeforeSave],
  execute: ({ day, kid, revision }) =>
    Effect.sleep(SAVE_DELAY).pipe(
      Effect.as(Message.CompletedWaitBeforeSave({ day, kid, revision })),
    ),
})

export const SaveGift = Command.define('SaveGift', {
  args: { gift: Gift, revision: Schema.Number },
  messages: [Message.SucceededSaveGift, Message.FailedSaveGift],
  execute: ({ gift, revision }) => {
    const failed = () =>
      Message.FailedSaveGift({ day: gift.day, kid: gift.kid, revision })
    return Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      const response = yield* client.execute(
        HttpClientRequest.put('/api/gifts').pipe(
          HttpClientRequest.bodyJsonUnsafe(gift),
        ),
      )
      if (response.status !== 200) {
        return failed()
      }
      const { gifts } = yield* Schema.decodeUnknownEffect(GiftsResponse)(
        yield* response.json,
      )
      return Message.SucceededSaveGift({
        day: gift.day,
        kid: gift.kid,
        revision,
        gifts,
      })
    }).pipe(
      Effect.catch(() => Effect.succeed(failed())),
      Effect.provide(Http.layer),
    )
  },
})

export const WaitBeforeRetrySave = Command.define('WaitBeforeRetrySave', {
  args: { day: Schema.Number, kid: Kid, revision: Schema.Number },
  messages: [Message.CompletedWaitBeforeRetrySave],
  execute: ({ day, kid, revision }) =>
    Effect.sleep(RETRY_DELAY).pipe(
      Effect.as(Message.CompletedWaitBeforeRetrySave({ day, kid, revision })),
    ),
})

export const WaitBeforeHidingSavedNotice = Command.define(
  'WaitBeforeHidingSavedNotice',
  {
    args: { generation: Schema.Number },
    messages: [Message.CompletedWaitBeforeHidingSavedNotice],
    execute: ({ generation }) =>
      Effect.sleep(SAVED_NOTICE_DURATION).pipe(
        Effect.as(Message.CompletedWaitBeforeHidingSavedNotice({ generation })),
      ),
  },
)

// LIVE CONNECTION

const reconnectDelay = (attempt: number) =>
  Duration.seconds(Math.min(MAX_RECONNECT_DELAY_SECONDS, 2 ** attempt))

export const WaitBeforeReconnect = Command.define('WaitBeforeReconnect', {
  args: { attempt: Schema.Number },
  messages: [Message.CompletedWaitBeforeReconnect],
  execute: ({ attempt }) =>
    Effect.sleep(reconnectDelay(attempt)).pipe(
      Effect.as(Message.CompletedWaitBeforeReconnect({ attempt })),
    ),
})

export const SendHeartbeat = Command.define('SendHeartbeat', {
  messages: [Message.CompletedSendHeartbeat],
  execute: LiveSocket.get.pipe(
    Effect.flatMap(socket =>
      Effect.try({
        try: () => socket.send(HEARTBEAT_PING),
        catch: () => 'Failed to send heartbeat',
      }),
    ),
    Effect.ignore,
    Effect.as(Message.CompletedSendHeartbeat()),
  ),
})
