import { Schema } from 'effect'

export const LIVE_PATH = '/api/live'
export const HEARTBEAT_PING = 'ping'
export const HEARTBEAT_PONG = 'pong'

export const Kid = Schema.Literals(['kajsa', 'linus'])
export type Kid = typeof Kid.Type

export const GiftDay = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 23 }),
  Schema.makeFilter<number>(
    day => day % 2 === 1 || 'Gift days are the odd days',
  ),
)

export const GiftText = Schema.String.check(Schema.isMaxLength(200))

export const Gift = Schema.Struct({
  day: GiftDay,
  kid: Kid,
  text: GiftText,
  bought: Schema.Boolean,
})
export type Gift = typeof Gift.Type

export const Gifts = Schema.Array(Gift)
export type Gifts = typeof Gifts.Type

export const GiftsResponse = Schema.Struct({ gifts: Gifts })

export const ApiErrorCode = Schema.Literals([
  'unauthorized',
  'bad_request',
  'storage_failed',
])
export type ApiErrorCode = typeof ApiErrorCode.Type

export const ApiErrorBody = Schema.Struct({
  error: ApiErrorCode,
  detail: Schema.optionalKey(Schema.String),
})
export type ApiErrorBody = typeof ApiErrorBody.Type
