import { Array } from 'effect'
import type { Html, HtmlBuilder } from 'foldkit/html'

import type { Slot } from '../domain'
import type { Message } from '../message'
import { type Model, SavedNotice } from '../model'

export const saveStatusView = (
  model: Model,
  slots: ReadonlyArray<Slot>,
  h: HtmlBuilder<Message>,
): Html => {
  const hasFailed = Array.some(slots, slot => slot.sync._tag === 'FailedSave')
  const hasUnsaved = Array.some(slots, slot => slot.sync._tag === 'Unsaved')
  const showSaved = SavedNotice.match(model.savedNotice, {
    Hidden: () => false,
    Shown: () => true,
  })
  const [state, text] = hasFailed
    ? ['failed', 'Couldn’t save, retrying…']
    : hasUnsaved
      ? ['saving', 'Saving…']
      : showSaved
        ? ['saved', 'Saved']
        : ['hidden', '']
  return h.div(
    [h.Class(`save-status save-status--${state}`), h.Role('status')],
    [text],
  )
}
