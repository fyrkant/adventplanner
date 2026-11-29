import { Array, Option, Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

import type { Kid } from '../../shared/api'

export const CALENDAR_YEAR = 2026

export const KIDS: ReadonlyArray<{ readonly id: Kid; readonly name: string }> =
  [
    { id: 'kajsa', name: 'Kajsa' },
    { id: 'linus', name: 'Linus' },
  ]

export const DAYS = Array.makeBy(24, index => index + 1)
export const GIFT_DAYS = Array.filter(DAYS, day => day % 2 === 1)
export const TOTAL_GIFTS = GIFT_DAYS.length * KIDS.length

export const isGrandparentsDay = (day: number) => day % 2 === 0

// WEEKDAYS

const DECEMBER = 11
const WEDNESDAY = 3
const SATURDAY = 6
const CANDY_WEEKDAYS: ReadonlyArray<number> = [WEDNESDAY, SATURDAY]

const weekdayFormat = new Intl.DateTimeFormat('en', {
  weekday: 'long',
  timeZone: 'UTC',
})

const decemberDate = (day: number) =>
  new Date(Date.UTC(CALENDAR_YEAR, DECEMBER, day))

export const weekdayName = (day: number) =>
  weekdayFormat.format(decemberDate(day))

export const isCandyDay = (day: number) =>
  Array.contains(CANDY_WEEKDAYS, decemberDate(day).getUTCDay())

// TODAY

export const CalendarDay = defineTaggedUnion({
  Unknown: {},
  BeforeDecember: { daysUntilFirst: Schema.Number },
  Advent: { day: Schema.Number },
  AfterAdvent: {},
})
export type CalendarDay = typeof CalendarDay.Type

const MILLIS_PER_DAY = 86_400_000

export const toCalendarDay = (millis: number): CalendarDay => {
  const now = new Date(millis)
  const month = now.getMonth()
  const date = now.getDate()
  if (month < DECEMBER) {
    const firstOfDecember = new Date(now.getFullYear(), DECEMBER, 1)
    const startOfToday = new Date(now.getFullYear(), month, date)
    const daysUntilFirst = Math.round(
      (firstOfDecember.getTime() - startOfToday.getTime()) / MILLIS_PER_DAY,
    )
    return CalendarDay.BeforeDecember({ daysUntilFirst })
  }
  if (date <= 24) {
    return CalendarDay.Advent({ day: date })
  }
  return CalendarDay.AfterAdvent()
}

export const todayInAdvent = (
  calendarDay: CalendarDay,
): Option.Option<number> =>
  CalendarDay.match(calendarDay, {
    Unknown: () => Option.none(),
    BeforeDecember: () => Option.none(),
    Advent: ({ day }) => Option.some(day),
    AfterAdvent: () => Option.none(),
  })
