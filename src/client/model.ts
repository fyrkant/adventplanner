import { Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

import { CalendarDay, Slot } from './domain'

export const LoadProblem = defineTaggedUnion({
  Unreachable: {},
  AccessRejected: { detail: Schema.String },
  ServerError: { status: Schema.Number },
})
export type LoadProblem = typeof LoadProblem.Type

export const Session = defineTaggedUnion({
  Loading: {},
  LoadFailed: { problem: LoadProblem },
  Ready: { slots: Schema.Array(Slot) },
})
export type Session = typeof Session.Type

export const LiveConnection = defineTaggedUnion({
  Off: {},
  Connecting: { attempt: Schema.Number },
  Connected: {},
  WaitingToReconnect: { attempt: Schema.Number },
})
export type LiveConnection = typeof LiveConnection.Type

export const SavedNotice = defineTaggedUnion({
  Hidden: {},
  Shown: { generation: Schema.Number },
})
export type SavedNotice = typeof SavedNotice.Type

export const Model = Schema.Struct({
  session: Session,
  live: LiveConnection,
  calendarDay: CalendarDay,
  savedNotice: SavedNotice,
  saveCount: Schema.Number,
})
export type Model = typeof Model.Type
