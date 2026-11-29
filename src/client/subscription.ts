import { Effect, Queue, Schema, Stream } from 'effect'
import { Subscription } from 'foldkit'

import { HEARTBEAT_INTERVAL, REFRESH_INTERVAL } from './constant'
import {
  LiveSocket,
  type LiveSocketService,
  streamLiveSocketMessages,
} from './liveSocket'
import { Message } from './message'
import type { Model } from './model'

const streamPageVisibility = Stream.callback<
  typeof Message.UpdatedPageVisibility.Type
>(queue =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const handleVisibilityChange = () => {
        Queue.offerUnsafe(
          queue,
          Message.UpdatedPageVisibility({
            isVisible: document.visibilityState === 'visible',
          }),
        )
      }
      document.addEventListener('visibilitychange', handleVisibilityChange)
      return handleVisibilityChange
    }),
    handleVisibilityChange =>
      Effect.sync(() =>
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        ),
      ),
  ).pipe(Effect.flatMap(() => Effect.never)),
)

const everyInterval = <A>(
  interval: typeof REFRESH_INTERVAL,
  toMessage: () => A,
) =>
  Stream.tick(interval).pipe(
    Stream.drop(1),
    Stream.map(() => toMessage()),
  )

export const subscriptions = Subscription.make<
  Model,
  Message,
  LiveSocketService
>()(entry => ({
  refreshWhileOffline: entry(
    { shouldPoll: Schema.Boolean },
    {
      modelToDependencies: model => ({
        shouldPoll:
          model.session._tag === 'Ready' && model.live._tag !== 'Connected',
      }),
      dependenciesToStream: ({ shouldPoll }) =>
        Stream.when(
          everyInterval(REFRESH_INTERVAL, () => Message.TickedRefresh()),
          Effect.sync(() => shouldPoll),
        ),
    },
  ),

  liveGifts: entry(
    { isConnected: Schema.Boolean },
    {
      modelToDependencies: model => ({
        isConnected: model.live._tag === 'Connected',
      }),
      dependenciesToStream: ({ isConnected }) =>
        Stream.when(
          Stream.unwrap(
            LiveSocket.get.pipe(
              Effect.map(streamLiveSocketMessages),
              Effect.catchTag('ResourceNotAvailable', () =>
                Effect.succeed(Stream.empty),
              ),
            ),
          ),
          Effect.sync(() => isConnected),
        ),
    },
  ),

  heartbeat: entry(
    { isConnected: Schema.Boolean },
    {
      modelToDependencies: model => ({
        isConnected: model.live._tag === 'Connected',
      }),
      dependenciesToStream: ({ isConnected }) =>
        Stream.when(
          everyInterval(HEARTBEAT_INTERVAL, () => Message.TickedHeartbeat()),
          Effect.sync(() => isConnected),
        ),
    },
  ),

  pageVisibility: entry(
    { isReady: Schema.Boolean },
    {
      modelToDependencies: model => ({
        isReady: model.session._tag === 'Ready',
      }),
      dependenciesToStream: ({ isReady }) =>
        Stream.when(
          streamPageVisibility,
          Effect.sync(() => isReady),
        ),
    },
  ),
}))
