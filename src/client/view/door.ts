import { Array, Option } from 'effect'
import type { Html, HtmlBuilder } from 'foldkit/html'

import type { Kid } from '../../shared/api'
import {
  GrandparentsGift,
  KIDS,
  type Slot,
  findSlot,
  grandparentsGiftOn,
  isCandyDay,
  isGrandparentsDay,
  weekdayName,
} from '../domain'
import { Message } from '../message'

const doorHeader = (
  day: number,
  isToday: boolean,
  h: HtmlBuilder<Message>,
): Html => {
  const tags = Array.filter(
    [isToday ? 'Today' : '', day === 24 ? 'Julafton' : ''],
    tag => tag !== '',
  )
  return h.div(
    [h.Class('door-top')],
    [
      h.span([h.Class('door-number')], [String(day)]),
      h.span(
        [h.Class('door-meta')],
        [
          h.span([h.Class('door-weekday')], [weekdayName(day)]),
          isCandyDay(day) ? h.span([h.Class('candy')], ['Candy']) : h.empty,
          Array.match(tags, {
            onEmpty: () => h.empty,
            onNonEmpty: nonEmpty =>
              h.span([h.Class('door-tag')], [nonEmpty.join(' · ')]),
          }),
        ],
      ),
    ],
  )
}

const grandparentsGiftView = (
  gift: GrandparentsGift,
  h: HtmlBuilder<Message>,
): Html =>
  GrandparentsGift.match(gift, {
    ForBoth: ({ text }) => h.p([h.Class('gp-gift')], [text]),
    PerKid: ({ gifts }) =>
      h.div(
        [h.Class('gp-gifts')],
        Array.map(KIDS, ({ id, name }) =>
          h.p(
            [h.Class('gp-gift')],
            [h.span([h.Class('gp-gift-kid')], [name]), gifts[id]],
          ),
        ),
      ),
  })

const giftSlotView = (
  slot: Slot,
  name: string,
  h: HtmlBuilder<Message>,
): Html => {
  const inputId = `gift-${slot.day}-${slot.kid}`
  return h.div(
    [h.Class('slot')],
    [
      h.label([h.For(inputId), h.Class('slot-label')], [name]),
      h.div(
        [h.Class('slot-row')],
        [
          h.input([
            h.Id(inputId),
            h.Type('text'),
            h.Class('field'),
            h.Value(slot.text),
            h.Maxlength(200),
            h.Placeholder(`Gift for ${name}`),
            h.Autocomplete('off'),
            h.EnterKeyHint('done'),
            h.OnInput(text =>
              Message.UpdatedGiftText({ day: slot.day, kid: slot.kid, text }),
            ),
          ]),
          h.label(
            [h.Class('bought'), h.Title('Bought')],
            [
              h.input([
                h.Type('checkbox'),
                h.Checked(slot.bought),
                h.AriaLabel(`${name}'s day ${slot.day} gift bought`),
                h.OnClick(
                  Message.ClickedBought({ day: slot.day, kid: slot.kid }),
                ),
              ]),
              h.span([h.Class('bought-box'), h.AriaHidden(true)]),
            ],
          ),
        ],
      ),
    ],
  )
}

const kidSlotView = (
  slots: ReadonlyArray<Slot>,
  day: number,
  kid: Kid,
  name: string,
  h: HtmlBuilder<Message>,
): Html =>
  Option.match(findSlot(slots, day, kid), {
    onNone: () => h.empty,
    onSome: slot => giftSlotView(slot, name, h),
  })

export const doorView = (
  day: number,
  slots: ReadonlyArray<Slot>,
  isToday: boolean,
  h: HtmlBuilder<Message>,
): Html => {
  const todayClass = isToday ? ' door--today' : ''
  if (isGrandparentsDay(day)) {
    return h.keyed('li')(
      String(day),
      [h.Class(`door door--grandparents${todayClass}`)],
      [
        doorHeader(day, isToday, h),
        h.p([h.Class('grandparents')], ['GRANDPARENTS RESPONSIBILITY']),
        Option.match(grandparentsGiftOn(day), {
          onNone: () => h.empty,
          onSome: gift => grandparentsGiftView(gift, h),
        }),
      ],
    )
  }
  return h.keyed('li')(
    String(day),
    [h.Class(`door${todayClass}`)],
    [
      doorHeader(day, isToday, h),
      ...Array.map(KIDS, ({ id, name }) =>
        kidSlotView(slots, day, id, name, h),
      ),
    ],
  )
}
