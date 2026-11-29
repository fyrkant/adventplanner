import { Array, Option } from 'effect'
import type { Update } from 'foldkit'
import { modifyFields } from 'foldkit/struct'

import type { Gifts, Kid } from '../shared/api'
import {
  FetchGifts,
  SaveGift,
  SendHeartbeat,
  WaitBeforeHidingSavedNotice,
  WaitBeforeReconnect,
  WaitBeforeRetrySave,
  WaitBeforeSave,
} from './command'
import {
  type Slot,
  SlotSync,
  findSlot,
  hasPendingSaves,
  isSlot,
  mergeRemoteGifts,
  slotsFromGifts,
  toGift,
} from './domain'
import type { LiveSocketService } from './liveSocket'
import { Message } from './message'
import { LiveConnection, type Model, SavedNotice, Session } from './model'

type UpdateReturn = Update.Return<Model, Message, LiveSocketService>

// SESSION

const loadCalendar = (model: Model, gifts: Gifts): Model =>
  modifyFields(model, {
    session: () => Session.Ready({ slots: slotsFromGifts(gifts) }),
    live: live =>
      live._tag === 'Off' ? LiveConnection.Connecting({ attempt: 0 }) : live,
  })

const withSlots = (
  model: Model,
  toUpdate: (slots: ReadonlyArray<Slot>) => UpdateReturn,
): UpdateReturn =>
  Session.match(model.session, {
    Loading: () => ({ model }),
    LoadFailed: () => ({ model }),
    Ready: ({ slots }) => toUpdate(slots),
  })

const setSlots = (model: Model, slots: ReadonlyArray<Slot>): Model =>
  modifyFields(model, { session: () => Session.Ready({ slots }) })

// SLOTS

const withSlotAtRevision = (
  model: Model,
  day: number,
  kid: Kid,
  revision: number,
  toUpdate: (slot: Slot, slots: ReadonlyArray<Slot>) => UpdateReturn,
): UpdateReturn =>
  withSlots(model, slots =>
    Option.match(
      Option.filter(
        findSlot(slots, day, kid),
        slot => slot.revision === revision,
      ),
      {
        onNone: () => ({ model }),
        onSome: slot => toUpdate(slot, slots),
      },
    ),
  )

const replaceSlot = (
  slots: ReadonlyArray<Slot>,
  day: number,
  kid: Kid,
  toSlot: (slot: Slot) => Slot,
) => Array.map(slots, slot => (isSlot(day, kid)(slot) ? toSlot(slot) : slot))

// LIVE CONNECTION

const waitToReconnect = (model: Model, attempt: number): UpdateReturn => ({
  model: modifyFields(model, {
    live: () => LiveConnection.WaitingToReconnect({ attempt }),
  }),
  commands: [WaitBeforeReconnect({ attempt })],
})

const scheduleReconnect = (model: Model): UpdateReturn =>
  LiveConnection.match(model.live, {
    Off: () => ({ model }),
    WaitingToReconnect: () => ({ model }),
    Connecting: ({ attempt }) => waitToReconnect(model, attempt + 1),
    Connected: () => waitToReconnect(model, 1),
  })

// UPDATE

export const update = (model: Model, message: Message) =>
  Message.match<UpdateReturn>(message, {
    CompletedGetCalendarDay: ({ calendarDay }) => ({
      model: modifyFields(model, { calendarDay: () => calendarDay }),
    }),

    SucceededFetchGifts: ({ gifts }) =>
      Session.match(model.session, {
        Loading: () => ({ model: loadCalendar(model, gifts) }),
        LoadFailed: () => ({ model: loadCalendar(model, gifts) }),
        Ready: ({ slots }) => ({
          model: setSlots(model, mergeRemoteGifts(slots, gifts)),
        }),
      }),

    FailedFetchGifts: ({ problem }) =>
      Session.match(model.session, {
        Loading: () => ({
          model: modifyFields(model, {
            session: () => Session.LoadFailed({ problem }),
          }),
        }),
        LoadFailed: () => ({ model }),
        Ready: () => ({ model }),
      }),

    TickedRefresh: () => ({ model, commands: [FetchGifts()] }),

    UpdatedPageVisibility: ({ isVisible }) => {
      if (!isVisible || model.session._tag !== 'Ready') {
        return { model }
      }
      return {
        model: modifyFields(model, {
          live: live =>
            live._tag === 'WaitingToReconnect'
              ? LiveConnection.Connecting({ attempt: live.attempt })
              : live,
        }),
        commands: [FetchGifts()],
      }
    },

    UpdatedGiftText: ({ day, kid, text }) =>
      withSlots(model, slots =>
        Option.match(findSlot(slots, day, kid), {
          onNone: () => ({ model }),
          onSome: slot => {
            const revision = slot.revision + 1
            const nextSlots = replaceSlot(slots, day, kid, current =>
              modifyFields(current, {
                text: () => text,
                revision: () => revision,
                sync: () => SlotSync.Unsaved(),
              }),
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
            return {
              model: setSlots(
                model,
                replaceSlot(slots, day, kid, () => nextSlot),
              ),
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
      withSlotAtRevision(model, day, kid, revision, slot => ({
        model,
        commands: [SaveGift({ gift: toGift(slot), revision })],
      })),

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

    FailedSaveGift: ({ day, kid, revision }) =>
      withSlotAtRevision(model, day, kid, revision, (_slot, slots) => ({
        model: setSlots(
          model,
          replaceSlot(slots, day, kid, slot =>
            modifyFields(slot, { sync: () => SlotSync.FailedSave() }),
          ),
        ),
        commands: [WaitBeforeRetrySave({ day, kid, revision })],
      })),

    CompletedWaitBeforeRetrySave: ({ day, kid, revision }) =>
      withSlotAtRevision(model, day, kid, revision, slot =>
        slot.sync._tag === 'FailedSave'
          ? { model, commands: [SaveGift({ gift: toGift(slot), revision })] }
          : { model },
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

    ConnectedLiveSocket: () => ({
      model: modifyFields(model, {
        live: live =>
          live._tag === 'Connecting' ? LiveConnection.Connected() : live,
      }),
    }),

    FailedConnectLiveSocket: () => scheduleReconnect(model),

    DisconnectedLiveSocket: () => scheduleReconnect(model),

    ReleasedLiveSocket: () => ({ model }),

    ReceivedLiveGifts: ({ gifts }) =>
      withSlots(model, slots => ({
        model: setSlots(model, mergeRemoteGifts(slots, gifts)),
      })),

    CompletedWaitBeforeReconnect: ({ attempt }) =>
      LiveConnection.match(model.live, {
        Off: () => ({ model }),
        Connecting: () => ({ model }),
        Connected: () => ({ model }),
        WaitingToReconnect: waiting =>
          waiting.attempt === attempt
            ? {
                model: modifyFields(model, {
                  live: () => LiveConnection.Connecting({ attempt }),
                }),
              }
            : { model },
      }),

    TickedHeartbeat: () => ({ model, commands: [SendHeartbeat()] }),

    CompletedSendHeartbeat: () => ({ model }),
  })
