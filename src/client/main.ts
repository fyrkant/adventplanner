import { Array, Clock, Duration, Effect, Option, Schema, Stream } from 'effect'
import { HttpClient, HttpClientRequest } from 'effect/http'
import { Command, Http, Runtime, Subscription, type Update } from 'foldkit'
import { defineMessageUnion } from 'foldkit/message'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

import { Gift, Gifts, GiftsResponse, Kid } from '../shared/api'

// CONSTANT

export const KIDS: ReadonlyArray<{ readonly id: Kid; readonly name: string }> =
  [
    { id: 'kajsa', name: 'Kajsa' },
    { id: 'linus', name: 'Linus' },
  ]
export const DAYS = Array.makeBy(24, index => index + 1)
export const GIFT_DAYS = Array.filter(DAYS, day => day % 2 === 1)
export const TOTAL_GIFTS = GIFT_DAYS.length * KIDS.length

const SAVE_DELAY = Duration.millis(700)
const RETRY_DELAY = Duration.seconds(4)
const SAVED_NOTICE_DURATION = Duration.millis(1500)
const REFRESH_INTERVAL = Duration.seconds(15)

// MODEL

export const SlotSync = defineTaggedUnion({
  Synced: {},
  Unsaved: {},
  FailedSave: {},
})
export type SlotSync = typeof SlotSync.Type

export const Slot = Schema.Struct({
  day: Schema.Number,
  kid: Kid,
  text: Schema.String,
  bought: Schema.Boolean,
  revision: Schema.Number,
  sync: SlotSync,
})
export type Slot = typeof Slot.Type

export const LoginState = defineTaggedUnion({
  Idle: {},
  Submitting: {},
  WrongPassword: {},
  Unreachable: {},
})
export type LoginState = typeof LoginState.Type

export const Session = defineTaggedUnion({
  Loading: {},
  LoadFailed: {},
  LoggedOut: { passwordInput: Schema.String, login: LoginState },
  LoggedIn: { slots: Schema.Array(Slot) },
})
export type Session = typeof Session.Type

export const CalendarDay = defineTaggedUnion({
  Unknown: {},
  BeforeDecember: { daysUntilFirst: Schema.Number },
  Advent: { day: Schema.Number },
  AfterAdvent: {},
})
export type CalendarDay = typeof CalendarDay.Type

export const SavedNotice = defineTaggedUnion({
  Hidden: {},
  Shown: { generation: Schema.Number },
})
export type SavedNotice = typeof SavedNotice.Type

export const Model = Schema.Struct({
  session: Session,
  calendarDay: CalendarDay,
  savedNotice: SavedNotice,
  saveCount: Schema.Number,
})
export type Model = typeof Model.Type

// MESSAGE

const FetchFailure = Schema.Literals(['Unauthorized', 'Unreachable'])
const LoginFailure = Schema.Literals(['WrongPassword', 'Unreachable'])

export const Message = defineMessageUnion({
  CompletedGetCalendarDay: { calendarDay: CalendarDay },
  SucceededFetchGifts: { gifts: Gifts },
  FailedFetchGifts: { reason: FetchFailure },
  TickedRefresh: {},
  ClickedRetryLoad: {},
  UpdatedPasswordInput: { value: Schema.String },
  SubmittedLogin: {},
  SucceededLogin: {},
  FailedLogin: { reason: LoginFailure },
  ClickedLogOut: {},
  CompletedLogOut: {},
  UpdatedGiftText: { day: Schema.Number, kid: Kid, text: Schema.String },
  ClickedBought: { day: Schema.Number, kid: Kid },
  CompletedWaitBeforeSave: {
    day: Schema.Number,
    kid: Kid,
    revision: Schema.Number,
  },
  SucceededSaveGift: {
    day: Schema.Number,
    kid: Kid,
    revision: Schema.Number,
    gifts: Gifts,
  },
  FailedSaveGift: {
    day: Schema.Number,
    kid: Kid,
    revision: Schema.Number,
    reason: FetchFailure,
  },
  CompletedWaitBeforeRetrySave: {
    day: Schema.Number,
    kid: Kid,
    revision: Schema.Number,
  },
  CompletedWaitBeforeHidingSavedNotice: { generation: Schema.Number },
})
export type Message = typeof Message.Type

// SLOTS

const findGift = (gifts: Gifts, day: number, kid: Kid) =>
  Array.findFirst(gifts, gift => gift.day === day && gift.kid === kid)

const slotsFromGifts = (gifts: Gifts): ReadonlyArray<Slot> =>
  Array.flatMap(GIFT_DAYS, day =>
    Array.map(KIDS, ({ id }) =>
      Option.match(findGift(gifts, day, id), {
        onNone: () => ({
          day,
          kid: id,
          text: '',
          bought: false,
          revision: 0,
          sync: SlotSync.Synced(),
        }),
        onSome: gift => ({
          day,
          kid: id,
          text: gift.text,
          bought: gift.bought,
          revision: 0,
          sync: SlotSync.Synced(),
        }),
      }),
    ),
  )

const mergeRemoteGifts = (
  slots: ReadonlyArray<Slot>,
  gifts: Gifts,
): ReadonlyArray<Slot> =>
  Array.map(slots, slot =>
    SlotSync.match(slot.sync, {
      Synced: () =>
        Option.match(findGift(gifts, slot.day, slot.kid), {
          onNone: () =>
            modifyFields(slot, { text: () => '', bought: () => false }),
          onSome: gift =>
            modifyFields(slot, {
              text: () => gift.text,
              bought: () => gift.bought,
            }),
        }),
      Unsaved: () => slot,
      FailedSave: () => slot,
    }),
  )

export const findSlot = (slots: ReadonlyArray<Slot>, day: number, kid: Kid) =>
  Array.findFirst(slots, slot => slot.day === day && slot.kid === kid)

const isSlot = (day: number, kid: Kid) => (slot: Slot) =>
  slot.day === day && slot.kid === kid

const hasPendingSaves = (slots: ReadonlyArray<Slot>) =>
  Array.some(slots, slot => slot.sync._tag !== 'Synced')

const toGift = (slot: Slot): Gift => ({
  day: slot.day,
  kid: slot.kid,
  text: slot.text,
  bought: slot.bought,
})

const loggedOut = (login: LoginState): Session =>
  Session.LoggedOut({ passwordInput: '', login })

// INIT

export const init: Runtime.ApplicationInit<Model, Message> = () => ({
  model: {
    session: Session.Loading(),
    calendarDay: CalendarDay.Unknown(),
    savedNotice: SavedNotice.Hidden(),
    saveCount: 0,
  },
  commands: [GetCalendarDay(), FetchGifts()],
})

// UPDATE

type UpdateReturn = Update.Return<Model, Message>

const withSlots = (
  model: Model,
  toUpdate: (slots: ReadonlyArray<Slot>) => UpdateReturn,
): UpdateReturn =>
  Session.match(model.session, {
    Loading: () => ({ model }),
    LoadFailed: () => ({ model }),
    LoggedOut: () => ({ model }),
    LoggedIn: ({ slots }) => toUpdate(slots),
  })

const setSlots = (model: Model, slots: ReadonlyArray<Slot>): Model =>
  modifyFields(model, { session: () => Session.LoggedIn({ slots }) })

export const update = (model: Model, message: Message) =>
  Message.match<UpdateReturn>(message, {
    CompletedGetCalendarDay: ({ calendarDay }) => ({
      model: modifyFields(model, { calendarDay: () => calendarDay }),
    }),

    SucceededFetchGifts: ({ gifts }) =>
      Session.match(model.session, {
        Loading: () => ({ model: setSlots(model, slotsFromGifts(gifts)) }),
        LoadFailed: () => ({ model: setSlots(model, slotsFromGifts(gifts)) }),
        LoggedOut: () => ({ model: setSlots(model, slotsFromGifts(gifts)) }),
        LoggedIn: ({ slots }) => ({
          model: setSlots(model, mergeRemoteGifts(slots, gifts)),
        }),
      }),

    FailedFetchGifts: ({ reason }) => {
      if (reason === 'Unauthorized') {
        return {
          model: modifyFields(model, {
            session: () => loggedOut(LoginState.Idle()),
          }),
        }
      }
      return Session.match(model.session, {
        Loading: () => ({
          model: modifyFields(model, { session: () => Session.LoadFailed() }),
        }),
        LoadFailed: () => ({ model }),
        LoggedOut: () => ({
          model: modifyFields(model, { session: () => Session.LoadFailed() }),
        }),
        LoggedIn: () => ({ model }),
      })
    },

    TickedRefresh: () => ({ model, commands: [FetchGifts()] }),

    ClickedRetryLoad: () => ({
      model: modifyFields(model, { session: () => Session.Loading() }),
      commands: [FetchGifts()],
    }),

    UpdatedPasswordInput: ({ value }) =>
      Session.match(model.session, {
        Loading: () => ({ model }),
        LoadFailed: () => ({ model }),
        LoggedIn: () => ({ model }),
        LoggedOut: ({ login }) => ({
          model: modifyFields(model, {
            session: () => Session.LoggedOut({ passwordInput: value, login }),
          }),
        }),
      }),

    SubmittedLogin: () =>
      Session.match(model.session, {
        Loading: () => ({ model }),
        LoadFailed: () => ({ model }),
        LoggedIn: () => ({ model }),
        LoggedOut: ({ passwordInput, login }) => {
          if (login._tag === 'Submitting') {
            return { model }
          }
          return {
            model: modifyFields(model, {
              session: () =>
                Session.LoggedOut({
                  passwordInput,
                  login: LoginState.Submitting(),
                }),
            }),
            commands: [LogIn({ password: passwordInput })],
          }
        },
      }),

    SucceededLogin: () => ({ model, commands: [FetchGifts()] }),

    FailedLogin: ({ reason }) =>
      Session.match(model.session, {
        Loading: () => ({ model }),
        LoadFailed: () => ({ model }),
        LoggedIn: () => ({ model }),
        LoggedOut: ({ passwordInput }) => ({
          model: modifyFields(model, {
            session: () =>
              Session.LoggedOut({
                passwordInput: reason === 'WrongPassword' ? '' : passwordInput,
                login:
                  reason === 'WrongPassword'
                    ? LoginState.WrongPassword()
                    : LoginState.Unreachable(),
              }),
          }),
        }),
      }),

    ClickedLogOut: () => ({ model, commands: [LogOut()] }),

    CompletedLogOut: () => ({
      model: modifyFields(model, {
        session: () => loggedOut(LoginState.Idle()),
      }),
    }),

    UpdatedGiftText: ({ day, kid, text }) =>
      withSlots(model, slots =>
        Option.match(findSlot(slots, day, kid), {
          onNone: () => ({ model }),
          onSome: slot => {
            const revision = slot.revision + 1
            const nextSlots = Array.map(slots, other =>
              isSlot(day, kid)(other)
                ? modifyFields(other, {
                    text: () => text,
                    revision: () => revision,
                    sync: () => SlotSync.Unsaved(),
                  })
                : other,
            )
            return {
              model: setSlots(model, nextSlots),
              commands: [WaitBeforeSave({ day, kid, revision })],
            }
          },
        }),
      ),

    ClickedBought: ({ day, kid }) =>
      withSlots(model, slots =>
        Option.match(findSlot(slots, day, kid), {
          onNone: () => ({ model }),
          onSome: slot => {
            const nextSlot = modifyFields(slot, {
              bought: bought => !bought,
              revision: revision => revision + 1,
              sync: () => SlotSync.Unsaved(),
            })
            const nextSlots = Array.map(slots, other =>
              isSlot(day, kid)(other) ? nextSlot : other,
            )
            return {
              model: setSlots(model, nextSlots),
              commands: [
                SaveGift({
                  gift: toGift(nextSlot),
                  revision: nextSlot.revision,
                }),
              ],
            }
          },
        }),
      ),

    CompletedWaitBeforeSave: ({ day, kid, revision }) =>
      withSlots(model, slots =>
        Option.match(
          Option.filter(
            findSlot(slots, day, kid),
            slot => slot.revision === revision,
          ),
          {
            onNone: () => ({ model }),
            onSome: slot => ({
              model,
              commands: [SaveGift({ gift: toGift(slot), revision })],
            }),
          },
        ),
      ),

    SucceededSaveGift: ({ day, kid, revision, gifts }) =>
      withSlots(model, slots => {
        const savedSlots = Array.map(slots, slot =>
          isSlot(day, kid)(slot) && slot.revision === revision
            ? modifyFields(slot, { sync: () => SlotSync.Synced() })
            : slot,
        )
        const nextSlots = mergeRemoteGifts(savedSlots, gifts)
        const generation = model.saveCount + 1
        const nextModel = modifyFields(setSlots(model, nextSlots), {
          saveCount: () => generation,
        })
        if (hasPendingSaves(nextSlots)) {
          return { model: nextModel }
        }
        return {
          model: modifyFields(nextModel, {
            savedNotice: () => SavedNotice.Shown({ generation }),
          }),
          commands: [WaitBeforeHidingSavedNotice({ generation })],
        }
      }),

    FailedSaveGift: ({ day, kid, revision, reason }) => {
      if (reason === 'Unauthorized') {
        return {
          model: modifyFields(model, {
            session: () => loggedOut(LoginState.Idle()),
          }),
        }
      }
      return withSlots(model, slots =>
        Option.match(
          Option.filter(
            findSlot(slots, day, kid),
            slot => slot.revision === revision,
          ),
          {
            onNone: () => ({ model }),
            onSome: () => ({
              model: setSlots(
                model,
                Array.map(slots, slot =>
                  isSlot(day, kid)(slot)
                    ? modifyFields(slot, { sync: () => SlotSync.FailedSave() })
                    : slot,
                ),
              ),
              commands: [WaitBeforeRetrySave({ day, kid, revision })],
            }),
          },
        ),
      )
    },

    CompletedWaitBeforeRetrySave: ({ day, kid, revision }) =>
      withSlots(model, slots =>
        Option.match(
          Option.filter(
            findSlot(slots, day, kid),
            slot =>
              slot.revision === revision && slot.sync._tag === 'FailedSave',
          ),
          {
            onNone: () => ({ model }),
            onSome: slot => ({
              model,
              commands: [SaveGift({ gift: toGift(slot), revision })],
            }),
          },
        ),
      ),

    CompletedWaitBeforeHidingSavedNotice: ({ generation }) =>
      SavedNotice.match(model.savedNotice, {
        Hidden: () => ({ model }),
        Shown: shown =>
          shown.generation === generation
            ? {
                model: modifyFields(model, {
                  savedNotice: () => SavedNotice.Hidden(),
                }),
              }
            : { model },
      }),
  })

// COMMAND

const toCalendarDay = (millis: number): CalendarDay => {
  const now = new Date(millis)
  const month = now.getMonth()
  const date = now.getDate()
  if (month < 11) {
    const firstOfDecember = new Date(now.getFullYear(), 11, 1)
    const startOfToday = new Date(now.getFullYear(), month, date)
    const daysUntilFirst = Math.round(
      (firstOfDecember.getTime() - startOfToday.getTime()) / 86_400_000,
    )
    return CalendarDay.BeforeDecember({ daysUntilFirst })
  }
  if (date <= 24) {
    return CalendarDay.Advent({ day: date })
  }
  return CalendarDay.AfterAdvent()
}

export const GetCalendarDay = Command.define('GetCalendarDay', {
  messages: [Message.CompletedGetCalendarDay],
  execute: Clock.currentTimeMillis.pipe(
    Effect.map(millis =>
      Message.CompletedGetCalendarDay({ calendarDay: toCalendarDay(millis) }),
    ),
  ),
})

export const FetchGifts = Command.define('FetchGifts', {
  messages: [Message.SucceededFetchGifts, Message.FailedFetchGifts],
  execute: Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const response = yield* client.execute(HttpClientRequest.get('/api/gifts'))
    if (response.status === 401) {
      return Message.FailedFetchGifts({ reason: 'Unauthorized' })
    }
    if (response.status !== 200) {
      return Message.FailedFetchGifts({ reason: 'Unreachable' })
    }
    const { gifts } = yield* Schema.decodeUnknownEffect(GiftsResponse)(
      yield* response.json,
    )
    return Message.SucceededFetchGifts({ gifts })
  }).pipe(
    Effect.catch(() =>
      Effect.succeed(Message.FailedFetchGifts({ reason: 'Unreachable' })),
    ),
    Effect.provide(Http.layer),
  ),
})

export const LogIn = Command.define('LogIn', {
  args: { password: Schema.String },
  messages: [Message.SucceededLogin, Message.FailedLogin],
  execute: ({ password }) =>
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      const response = yield* client.execute(
        HttpClientRequest.post('/api/login').pipe(
          HttpClientRequest.bodyJsonUnsafe({ password }),
        ),
      )
      if (response.status === 204) {
        return Message.SucceededLogin()
      }
      if (response.status === 401) {
        return Message.FailedLogin({ reason: 'WrongPassword' })
      }
      return Message.FailedLogin({ reason: 'Unreachable' })
    }).pipe(
      Effect.catch(() =>
        Effect.succeed(Message.FailedLogin({ reason: 'Unreachable' })),
      ),
      Effect.provide(Http.layer),
    ),
})

export const LogOut = Command.define('LogOut', {
  messages: [Message.CompletedLogOut],
  execute: Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    yield* client.execute(HttpClientRequest.post('/api/logout'))
    return Message.CompletedLogOut()
  }).pipe(
    Effect.catch(() => Effect.succeed(Message.CompletedLogOut())),
    Effect.provide(Http.layer),
  ),
})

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
    const failed = (reason: typeof FetchFailure.Type) =>
      Message.FailedSaveGift({ day: gift.day, kid: gift.kid, revision, reason })
    return Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      const response = yield* client.execute(
        HttpClientRequest.put('/api/gifts').pipe(
          HttpClientRequest.bodyJsonUnsafe(gift),
        ),
      )
      if (response.status === 401) {
        return failed('Unauthorized')
      }
      if (response.status !== 200) {
        return failed('Unreachable')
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
      Effect.catch(() => Effect.succeed(failed('Unreachable'))),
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

// SUBSCRIPTION

export const subscriptions = Subscription.make<Model, Message>()(entry => ({
  refresh: entry(
    { isLoggedIn: Schema.Boolean },
    {
      modelToDependencies: model => ({
        isLoggedIn: model.session._tag === 'LoggedIn',
      }),
      dependenciesToStream: ({ isLoggedIn }) =>
        Stream.when(
          Stream.tick(REFRESH_INTERVAL).pipe(
            Stream.drop(1),
            Stream.map(() => Message.TickedRefresh()),
          ),
          Effect.sync(() => isLoggedIn),
        ),
    },
  ),
}))
