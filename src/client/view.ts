import { Array, Option } from 'effect'
import type { Document, Html, HtmlBuilder } from 'foldkit/html'

import type { Kid } from '../shared/api'
import {
  CalendarDay,
  DAYS,
  KIDS,
  LiveConnection,
  LoginState,
  Message,
  type Model,
  SavedNotice,
  Session,
  type Slot,
  TOTAL_GIFTS,
  findSlot,
} from './main'

// VIEW

export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: 'Advent calendar',
  body: Session.match(model.session, {
    Loading: () => statusView('Opening the calendar…', h),
    LoadFailed: () => loadFailedView(h),
    LoggedOut: ({ passwordInput, login }) => loginView(passwordInput, login, h),
    LoggedIn: ({ slots }) => calendarView(model, slots, h),
  }),
})

const statusView = (text: string, h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('center')],
    [h.p([h.Class('status'), h.Role('status')], [text])],
  )

const loadFailedView = (h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('center')],
    [
      h.div(
        [h.Class('card')],
        [
          h.div([h.Class('card-number'), h.AriaHidden(true)], ['24']),
          h.h1([h.Class('card-title')], ['Couldn’t reach the calendar']),
          h.p([h.Class('card-text')], ['Check your connection and try again.']),
          h.button(
            [
              h.Type('button'),
              h.Class('primary'),
              h.OnClick(Message.ClickedRetryLoad()),
            ],
            ['Try again'],
          ),
        ],
      ),
    ],
  )

const loginError = (login: LoginState, h: HtmlBuilder<Message>): Html =>
  LoginState.match(login, {
    Idle: () => h.empty,
    Submitting: () => h.empty,
    WrongPassword: () =>
      h.p([h.Class('error'), h.Role('alert')], ['Wrong password, try again.']),
    Unreachable: () =>
      h.p(
        [h.Class('error'), h.Role('alert')],
        ['Couldn’t reach the server, try again.'],
      ),
  })

const loginView = (
  passwordInput: string,
  login: LoginState,
  h: HtmlBuilder<Message>,
): Html =>
  h.div(
    [h.Class('center')],
    [
      h.form(
        [h.Class('card'), h.OnSubmit(Message.SubmittedLogin())],
        [
          h.div([h.Class('card-number'), h.AriaHidden(true)], ['24']),
          h.h1([h.Class('card-title')], ['Advent calendar']),
          h.p([h.Class('card-text')], ['Kajsa & Linus · December 2026']),
          h.label([h.For('password'), h.Class('field-label')], ['Password']),
          h.input([
            h.Id('password'),
            h.Type('password'),
            h.Class('field'),
            h.Value(passwordInput),
            h.Autocomplete('current-password'),
            h.Autofocus(true),
            h.Required(true),
            h.OnInput(value => Message.UpdatedPasswordInput({ value })),
          ]),
          h.button(
            [h.Type('submit'), h.Class('primary')],
            [login._tag === 'Submitting' ? 'Opening…' : 'Open calendar'],
          ),
          loginError(login, h),
        ],
      ),
    ],
  )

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

const todayNumber = (calendarDay: CalendarDay): Option.Option<number> =>
  CalendarDay.match(calendarDay, {
    Unknown: () => Option.none(),
    BeforeDecember: () => Option.none(),
    Advent: ({ day }) => Option.some(day),
    AfterAdvent: () => Option.none(),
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

const saveStatusView = (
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
      Array.match(tags, {
        onEmpty: () => h.empty,
        onNonEmpty: nonEmpty =>
          h.span([h.Class('door-tag')], [nonEmpty.join(' · ')]),
      }),
    ],
  )
}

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

const kidSlot = (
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

const doorView = (
  day: number,
  slots: ReadonlyArray<Slot>,
  isToday: boolean,
  h: HtmlBuilder<Message>,
): Html => {
  const todayClass = isToday ? ' door--today' : ''
  if (day % 2 === 0) {
    return h.keyed('li')(
      String(day),
      [h.Class(`door door--grandparents${todayClass}`)],
      [
        doorHeader(day, isToday, h),
        h.p([h.Class('grandparents')], ['GRANDPARENTS RESPONSIBILITY']),
      ],
    )
  }
  return h.keyed('li')(
    String(day),
    [h.Class(`door${todayClass}`)],
    [
      doorHeader(day, isToday, h),
      ...Array.map(KIDS, ({ id, name }) => kidSlot(slots, day, id, name, h)),
    ],
  )
}

const calendarView = (
  model: Model,
  slots: ReadonlyArray<Slot>,
  h: HtmlBuilder<Message>,
): Html => {
  const picked = Array.filter(slots, slot => slot.text.trim() !== '').length
  const bought = Array.filter(slots, slot => slot.bought).length
  const maybeToday = todayNumber(model.calendarDay)
  const isToday = (day: number) => Option.contains(maybeToday, day)
  return h.div(
    [h.Class('page')],
    [
      h.header(
        [h.Class('header')],
        [
          h.div(
            [h.Class('header-row')],
            [
              h.h1([h.Class('title')], ['Advent calendar']),
              h.button(
                [
                  h.Type('button'),
                  h.Class('log-out'),
                  h.OnClick(Message.ClickedLogOut()),
                ],
                ['Log out'],
              ),
            ],
          ),
          h.p(
            [h.Class('subtitle')],
            [
              'Kajsa & Linus · odd days are ours, even days are the grandparents’',
            ],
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
      ),
      h.main(
        [h.Class('main')],
        [
          h.ol(
            [h.Class('grid'), h.AriaLabel('December 1 to 24')],
            Array.map(DAYS, day => doorView(day, slots, isToday(day), h)),
          ),
        ],
      ),
      saveStatusView(model, slots, h),
    ],
  )
}
