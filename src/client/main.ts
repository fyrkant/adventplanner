import { Runtime } from 'foldkit'

import { FetchGifts, GetCalendarDay } from './command'
import { CalendarDay } from './domain'
import { managedResources } from './liveSocket'
import { Message } from './message'
import { LiveConnection, Model, SavedNotice, Session } from './model'
import { subscriptions } from './subscription'
import { update } from './update'
import { view } from './view'

export const init: Runtime.ApplicationInit<Model, Message> = () => ({
  model: {
    session: Session.Loading(),
    live: LiveConnection.Off(),
    calendarDay: CalendarDay.Unknown(),
    savedNotice: SavedNotice.Hidden(),
    saveCount: 0,
  },
  commands: [GetCalendarDay(), FetchGifts()],
})

export { Message, Model, managedResources, subscriptions, update, view }
