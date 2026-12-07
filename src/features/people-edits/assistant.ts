import { defineAssistant } from '../define'
import { isPeopleEditsAction } from './cards'
import type { PeopleEditsAction, PeopleEditsProposeToolName } from './cards'

const words = (key: string) => `features.peopleEdits.cards.${key}`

export const assistant = defineAssistant<
  PeopleEditsAction,
  PeopleEditsProposeToolName
>()({
  isAction: isPeopleEditsAction,
  async run(client, action) {
    const { runPeopleEditsAction } = await import('./cards-run')

    return runPeopleEditsAction(client, action)
  },
  cardWords: {
    'people_edits.edit_comment': words('editComment'),
    'people_edits.delete_comment': words('deleteComment'),
    'people_edits.rename_group': words('renameGroup'),
  },
})
