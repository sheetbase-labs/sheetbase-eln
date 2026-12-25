import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'
import { z } from 'zod'

import { parseCreateContext } from '#/lib/create-context-search'
import { signInRedirect } from '#/lib/sign-in-redirect'

interface ScheduleSearch {
  book?: string
  new?: true
  experiment?: string
  returnTo?: string
}

const namedParam = z.string().min(1)

export const Route = createFileRoute('/schedule')({
  validateSearch: (search): ScheduleSearch => {
    const { experiment, returnTo } = parseCreateContext(search)
    const book = namedParam.safeParse(search.book)
    const decoded: ScheduleSearch = {}

    if (book.success) decoded.book = book.data

    if (search.new === true || search.new === 'true') decoded.new = true

    if (experiment) decoded.experiment = experiment

    if (returnTo) decoded.returnTo = returnTo

    return decoded
  },
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  // Already its own chunk: a second split shows an empty page while it loads.
  codeSplitGroupings: [],
  component: lazyRouteComponent(() => import('./-schedule-page'), 'Schedule'),
})
