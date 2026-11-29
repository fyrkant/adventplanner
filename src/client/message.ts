import { Schema } from 'effect'
import { defineMessageUnion } from 'foldkit/message'

import { Gifts, Kid } from '../shared/api'
import { CalendarDay } from './domain'
import { LoadProblem } from './model'

const SlotRevision = {
  day: Schema.Number,
  kid: Kid,
  revision: Schema.Number,
}

export const Message = defineMessageUnion({
  CompletedGetCalendarDay: { calendarDay: CalendarDay },

  SucceededFetchGifts: { gifts: Gifts },
  FailedFetchGifts: { problem: LoadProblem },
  TickedRefresh: {},
  UpdatedPageVisibility: { isVisible: Schema.Boolean },

  UpdatedGiftText: { day: Schema.Number, kid: Kid, text: Schema.String },
  ClickedBought: { day: Schema.Number, kid: Kid },
  CompletedWaitBeforeSave: SlotRevision,
  SucceededSaveGift: { ...SlotRevision, gifts: Gifts },
  FailedSaveGift: SlotRevision,
  CompletedWaitBeforeRetrySave: SlotRevision,
  CompletedWaitBeforeHidingSavedNotice: { generation: Schema.Number },

  ConnectedLiveSocket: {},
  FailedConnectLiveSocket: {},
  DisconnectedLiveSocket: {},
  ReleasedLiveSocket: {},
  ReceivedLiveGifts: { gifts: Gifts },
  CompletedWaitBeforeReconnect: { attempt: Schema.Number },
  TickedHeartbeat: {},
  CompletedSendHeartbeat: {},
})
export type Message = typeof Message.Type
