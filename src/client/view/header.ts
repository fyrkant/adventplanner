import type { Html, HtmlBuilder } from 'foldkit/html'

import {
  CalendarDay,
  type Slot,
  TOTAL_GIFTS,
  countBought,
  countPicked,
} from '../domain'
import type { Message } from '../message'
import { LiveConnection, type Model } from '../model'

const countdownText = (calendarDay: CalendarDay): string =>
  CalendarDay.match(calendarDay, {
    Unknown: () => '',
    BeforeDecember: ({ daysUntilFirst }) =>
      daysUntilFirst === 1
        ? 'Door 1 opens tomorrow'
        : `Door 1 opens in ${daysUntilFirst} days`,
    Advent: ({ day }) => `Door ${day} today`,
    AfterAdvent: () => 'God jul!',
  })

const liveIndicator = (live: LiveConnection, h: HtmlBuilder<Message>): Html =>
  LiveConnection.match(live, {
    Off: () => h.empty,
    Connecting: () => h.span([h.Class('live live--waiting')], ['Connecting…']),
    Connected: () =>
      h.span(
        [h.Class('live live--on'), h.Title('Changes show up instantly')],
        ['Live'],
      ),
    WaitingToReconnect: () =>
      h.span([h.Class('live live--waiting')], ['Reconnecting…']),
  })

export const headerView = (
  model: Model,
  slots: ReadonlyArray<Slot>,
  h: HtmlBuilder<Message>,
): Html => {
  const picked = countPicked(slots)
  const bought = countBought(slots)
  return h.header(
    [h.Class('header')],
    [
      h.h1([h.Class('title')], ['Advent calendar']),
      h.p(
        [h.Class('subtitle')],
        ['Kajsa & Linus · odd days are ours, even days are the grandparents’'],
      ),
      h.div(
        [h.Class('meta')],
        [
          h.span([], [countdownText(model.calendarDay)]),
          liveIndicator(model.live, h),
          h.div(
            [h.Class('meter'), h.AriaHidden(true)],
            [h.i([h.Style({ width: `${(picked / TOTAL_GIFTS) * 100}%` })])],
          ),
          h.span(
            [],
            [`${picked} of ${TOTAL_GIFTS} gifts picked · ${bought} bought`],
          ),
        ],
      ),
    ],
  )
}
