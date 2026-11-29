import { Array } from 'effect'
import type { Html, HtmlBuilder } from 'foldkit/html'

import type { Message } from '../message'
import { LoadProblem } from '../model'

export const loadingView = (h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('center')],
    [h.p([h.Class('status'), h.Role('status')], ['Opening the calendar…'])],
  )

const loadProblemText = (problem: LoadProblem): ReadonlyArray<string> =>
  LoadProblem.match(problem, {
    Unreachable: () => [
      'Check your connection. If your sign-in has expired, reloading asks you to sign in again.',
    ],
    AccessRejected: ({ detail }) => [
      'The Worker couldn’t verify your Cloudflare Access sign-in.',
      'Check that POLICY_AUD is the AUD tag of the Access app protecting this Worker, and TEAM_DOMAIN is https://<team>.cloudflareaccess.com.',
      ...(detail === '' ? [] : [`Details: ${detail}`]),
    ],
    ServerError: ({ status }) => [
      `The server answered with an error (${status}). Try reloading in a moment.`,
    ],
  })

export const loadFailedView = (
  problem: LoadProblem,
  h: HtmlBuilder<Message>,
): Html =>
  h.div(
    [h.Class('center')],
    [
      h.div(
        [h.Class('card')],
        [
          h.div([h.Class('card-number'), h.AriaHidden(true)], ['24']),
          h.h1([h.Class('card-title')], ['Couldn’t load the calendar']),
          ...Array.map(loadProblemText(problem), text =>
            h.p([h.Class('card-text')], [text]),
          ),
          h.a([h.Href('/'), h.Class('primary')], ['Reload']),
        ],
      ),
    ],
  )
