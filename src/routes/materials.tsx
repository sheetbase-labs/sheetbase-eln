import {
  createFileRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router'

import { z } from 'zod'

import { tabs as materialsTabs } from './-materials-page-model'
import type { MaterialTab } from './-materials-page'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { filterSearch } from '#/lib/list-filter'
import type { FilterParam } from '#/lib/search-filter'

const tabField = z.enum(materialsTabs)

const textField = z.string()

const newField = z.union([z.literal(true), z.literal('true')])

interface MaterialsSearch {
  q?: string
  tab?: MaterialTab
  selected?: string
  new?: true
  filter?: FilterParam
}

export const Route = createFileRoute('/materials')({
  validateSearch: (search): MaterialsSearch => ({
    new: newField.safeParse(search.new).success ? true : undefined,
    q: textField.safeParse(search.q).data,
    selected: textField.safeParse(search.selected).data,
    tab: tabField.safeParse(search.tab).data,
    ...filterSearch(search.filter),
  }),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  // Already its own chunk: a second split shows an empty page while it loads.
  codeSplitGroupings: [],
  component: lazyRouteComponent(
    () => import('./-materials-page'),
    'MaterialsRoute',
  ),
})
