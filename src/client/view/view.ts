import { Array, Option } from 'effect'
import type { Document, Html, HtmlBuilder } from 'foldkit/html'

import { DAYS, type Slot, todayInAdvent } from '../domain'
import type { Message } from '../message'
import { type Model, Session } from '../model'
import { doorView } from './door'
import { headerView } from './header'
import { saveStatusView } from './saveStatus'
import { loadFailedView, loadingView } from './status'

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Advent calendar',
  body: Session.match(model.session, {
    Loading: () => loadingView(h),
    LoadFailed: ({ problem }) => loadFailedView(problem, h),
    Ready: ({ slots }) => calendarView(model, slots, h),
  }),
})

const calendarView = (
  model: Model,
  slots: ReadonlyArray<Slot>,
  h: HtmlBuilder<Message>,
): Html => {
  const maybeToday = todayInAdvent(model.calendarDay)
  return h.div(
    [h.Class('page')],
    [
      headerView(model, slots, h),
      h.main(
        [h.Class('main')],
        [
          h.ol(
            [h.Class('grid'), h.AriaLabel('December 1 to 24')],
            Array.map(DAYS, day =>
              doorView(day, slots, Option.contains(maybeToday, day), h),
            ),
          ),
        ],
      ),
      saveStatusView(model, slots, h),
    ],
  )
}
