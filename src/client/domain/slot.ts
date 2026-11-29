import { Array, Option, Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'
import { modifyFields } from 'foldkit/struct'

import { type Gift, type Gifts, Kid } from '../../shared/api'
import { GIFT_DAYS, KIDS } from './calendar'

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

const findGift = (gifts: Gifts, day: number, kid: Kid) =>
  Array.findFirst(gifts, gift => gift.day === day && gift.kid === kid)

export const slotsFromGifts = (gifts: Gifts): ReadonlyArray<Slot> =>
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

// NOTE: slots with a pending save keep the local value, so a pushed update
// never overwrites what someone is typing.
export const mergeRemoteGifts = (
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

export const isSlot = (day: number, kid: Kid) => (slot: Slot) =>
  slot.day === day && slot.kid === kid

export const hasPendingSaves = (slots: ReadonlyArray<Slot>) =>
  Array.some(slots, slot => slot.sync._tag !== 'Synced')

export const toGift = (slot: Slot): Gift => ({
  day: slot.day,
  kid: slot.kid,
  text: slot.text,
  bought: slot.bought,
})

export const countPicked = (slots: ReadonlyArray<Slot>) =>
  Array.filter(slots, slot => slot.text.trim() !== '').length

export const countBought = (slots: ReadonlyArray<Slot>) =>
  Array.filter(slots, slot => slot.bought).length
