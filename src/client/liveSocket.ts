import { Effect, Match, Option, Queue, Schema, Stream } from 'effect'
import { ManagedResource } from 'foldkit'

import { GiftsResponse, LIVE_PATH } from '../shared/api'
import { LIVE_CONNECT_TIMEOUT } from './constant'
import { Message } from './message'
import type { Model } from './model'

export const LiveSocket = ManagedResource.tag<WebSocket>()('LiveSocket')
export type LiveSocketService = ManagedResource.ServiceOf<typeof LiveSocket>

const liveUrl = () => {
  const url = new URL(LIVE_PATH, window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

const openSocket = Effect.callback<WebSocket, Error>(resume => {
  const socket = new WebSocket(liveUrl())
  const handleOpen = () => {
    socket.removeEventListener('error', handleError)
    resume(Effect.succeed(socket))
  }
  const handleError = () => {
    socket.removeEventListener('open', handleOpen)
    resume(Effect.fail(new Error('Failed to open live connection')))
  }
  socket.addEventListener('open', handleOpen)
  socket.addEventListener('error', handleError)
  return Effect.sync(() => {
    socket.removeEventListener('open', handleOpen)
    socket.removeEventListener('error', handleError)
    if (socket.readyState === WebSocket.CONNECTING) {
      socket.close()
    }
  })
}).pipe(
  Effect.timeout(LIVE_CONNECT_TIMEOUT),
  Effect.catchTag('TimeoutError', () =>
    Effect.fail(new Error('Live connection timed out')),
  ),
)

export const managedResources = ManagedResource.make<Model, Message>()(
  entry => ({
    liveSocket: entry(Schema.Option(Schema.Null), {
      resource: LiveSocket,
      modelToMaybeRequirements: model =>
        Match.value(model.live).pipe(
          Match.tag('Connecting', () => Option.some(null)),
          Match.tag('Connected', () => Option.some(null)),
          Match.orElse(() => Option.none()),
        ),
      acquire: () => openSocket,
      release: socket => Effect.sync(() => socket.close()),
      onAcquired: () => Message.ConnectedLiveSocket(),
      onReleased: () => Message.ReleasedLiveSocket(),
      onAcquireError: () => Message.FailedConnectLiveSocket(),
    }),
  }),
)

const decodeGiftsMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.toCodecJson(GiftsResponse)),
)

export const streamLiveSocketMessages = (socket: WebSocket) =>
  Stream.callback<
    | typeof Message.ReceivedLiveGifts.Type
    | typeof Message.DisconnectedLiveSocket.Type
  >(queue =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const handleMessage = (event: MessageEvent) => {
          Option.match(decodeGiftsMessage(event.data), {
            onNone: () => undefined,
            onSome: ({ gifts }) =>
              Queue.offerUnsafe(queue, Message.ReceivedLiveGifts({ gifts })),
          })
        }
        const handleClose = () => {
          Queue.offerUnsafe(queue, Message.DisconnectedLiveSocket())
          Queue.endUnsafe(queue)
        }
        socket.addEventListener('message', handleMessage)
        socket.addEventListener('close', handleClose)
        return { handleMessage, handleClose }
      }),
      ({ handleMessage, handleClose }) =>
        Effect.sync(() => {
          socket.removeEventListener('message', handleMessage)
          socket.removeEventListener('close', handleClose)
        }),
    ).pipe(Effect.flatMap(() => Effect.never)),
  )
