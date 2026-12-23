import { isTermListAction } from './cards'
import type { TermListAction, TermListProposeToolName } from './cards'
import { defineAssistant } from '../define'

const words = (key: string) => `features.termLists.cards.${key}`

export const assistant = defineAssistant<
  TermListAction,
  TermListProposeToolName
>()({
  isAction: isTermListAction,
  async run(client, action) {
    const { runTermListAction } = await import('./cards-run')

    return runTermListAction(client, action)
  },
  cardWords: {
    'term_list.create': words('createList'),
    'term_list.update': words('updateList'),
    'term_list.from_field': words('listFromField'),
    'term_list.archive': words('archiveList'),
    'term.add': words('addTerm'),
    'term.update': words('updateTerm'),
    'term.retire': words('retireTerm'),
  },
})
