import type { ShortcutDefinition } from './shortcuts'

export const PANE_SHORTCUTS: ShortcutDefinition[] = [
  {
    id: 'pane-focus',
    scope: 'panes',
    keys: ['mod+1'],
    description: 'Focus pane 1–9',
  },
  {
    id: 'pane-split-right',
    scope: 'panes',
    keys: ['mod+\\'],
    description: 'Split right',
  },
  {
    id: 'pane-split-below',
    scope: 'panes',
    keys: ['mod+shift+\\'],
    description: 'Split below',
  },
  {
    id: 'pane-close',
    scope: 'panes',
    keys: ['mod+w'],
    description: 'Close pane',
  },
  {
    id: 'pane-maximise',
    scope: 'panes',
    keys: ['mod+shift+enter'],
    description: 'Maximise pane',
  },
  {
    id: 'pane-make-primary',
    scope: 'panes',
    keys: ['mod+shift+p'],
    description: 'Make primary (Editing)',
  },
  {
    id: 'pane-link',
    scope: 'panes',
    keys: ['mod+l'],
    description: 'Link or unlink with neighbour',
  },
  {
    id: 'pane-back',
    scope: 'panes',
    keys: ['mod+['],
    description: 'Back in the trail',
  },
  {
    id: 'pane-forward',
    scope: 'panes',
    keys: ['mod+]'],
    description: 'Forward in the trail',
  },
  {
    id: 'pane-peek',
    scope: 'panes',
    keys: ['space'],
    description: 'Peek a record',
  },
  {
    id: 'list-tick-row',
    scope: 'panes',
    keys: ['shift+space'],
    description: 'Tick the focused row in a list',
  },
  { id: 'pane-pin', scope: 'panes', keys: ['p'], description: 'Keep on shelf' },
  {
    id: 'pane-open-beside',
    scope: 'panes',
    keys: ['alt+enter'],
    description: 'Open a link beside (or Alt-click)',
  },
  {
    id: 'pane-open-below',
    scope: 'panes',
    keys: ['alt+shift+enter'],
    description: 'Open a link below (or Alt+Shift-click)',
  },
  {
    id: 'workspace-new',
    scope: 'panes',
    keys: ['mod+t'],
    description: 'New workspace',
  },
  {
    id: 'workspace-next',
    scope: 'panes',
    keys: ['ctrl+tab'],
    description: 'Next workspace',
  },
  {
    id: 'workspace-save',
    scope: 'panes',
    keys: ['mod+s'],
    description: 'Save layout',
  },
]

export const SCOPED_SHORTCUTS: ShortcutDefinition[] = [
  ...PANE_SHORTCUTS,
  {
    id: 'list-move',
    scope: 'list',
    keys: ['arrowup', 'arrowdown'],
    description: 'Move between rows',
  },
  {
    id: 'list-next-previous',
    scope: 'list',
    keys: ['j', 'k'],
    description: 'Next and previous item',
  },
  { id: 'list-open', scope: 'list', keys: ['enter'], description: 'Open' },
  {
    id: 'list-add-to-selection',
    scope: 'list',
    keys: ['x'],
    description: 'Add to selection',
  },
  {
    id: 'list-filter',
    scope: 'list',
    keys: ['/'],
    description: 'Filter this list',
  },
  {
    id: 'notebook-insert-block',
    scope: 'notebook',
    keys: ['/'],
    description: 'Insert a block',
  },
  {
    id: 'notebook-edit-cell',
    scope: 'notebook',
    keys: ['enter'],
    description: 'Edit the cell',
  },
  {
    id: 'notebook-cancel-edit',
    scope: 'notebook',
    keys: ['escape'],
    description: 'Cancel the edit',
    allowInInput: true,
  },
  {
    id: 'notebook-next-cell',
    scope: 'notebook',
    keys: ['tab'],
    description: 'Next cell',
  },
  {
    id: 'notebook-save-row',
    scope: 'notebook',
    keys: ['mod+enter'],
    description: 'Save the row',
    allowInInput: true,
  },
  {
    id: 'notebook-comment-selection',
    scope: 'notebook',
    keys: ['alt+mod+m'],
    description: 'Comment on selection',
  },
  {
    id: 'review-next-previous-change',
    scope: 'review',
    keys: ['n', 'p'],
    description: 'Next and previous change',
  },
  {
    id: 'review-reply',
    scope: 'review',
    keys: ['r'],
    description: 'Reply to comment',
  },
  {
    id: 'review-approve-and-sign',
    scope: 'review',
    keys: ['mod+shift+enter'],
    description: 'Approve and sign…',
  },
]

function attachHandlers(
  handlers: Record<string, ShortcutDefinition['handler']>,
): ShortcutDefinition[] {
  return SCOPED_SHORTCUTS.flatMap((definition) => {
    const handler = handlers[definition.id]

    return handler ? [{ ...definition, handler }] : []
  })
}

export type PaneShortcutId = Exclude<
  (typeof PANE_SHORTCUTS)[number]['id'],
  'pane-focus'
>

export function paneShortcuts(
  handlers: Partial<
    Record<
      PaneShortcutId,
      {
        handler: (event: KeyboardEvent) => void
        when?: (event: KeyboardEvent) => boolean
      }
    >
  >,
): ShortcutDefinition[] {
  return PANE_SHORTCUTS.flatMap((definition) => {
    const attached = handlers[definition.id]

    return attached ? [{ ...definition, ...attached }] : []
  })
}

export interface ListShortcutHandlers {
  moveUp?: () => void
  moveDown?: () => void
  next?: () => void
  previous?: () => void
  open?: () => void
  addToSelection?: () => void
  filter?: () => void
}

/**
 * Moving through a list takes the keyboard back from a button or tab it was
 * left on, so Enter then opens the row that is picked, not that button.
 */
function backToTheList(move: () => void): void {
  const focused = document.activeElement

  if (
    focused instanceof HTMLElement &&
    focused.matches('button, summary, a[href], [role="button"], [role="tab"]')
  )
    focused.blur()

  move()
}

export function listShortcuts(
  handlers: ListShortcutHandlers,
): ShortcutDefinition[] {
  const { moveUp, moveDown, next, previous } = handlers

  return attachHandlers({
    'list-move':
      moveUp && moveDown
        ? (event) =>
            backToTheList(
              event.key.toLowerCase() === 'arrowup' ? moveUp : moveDown,
            )
        : undefined,
    'list-next-previous':
      next && previous
        ? (event) =>
            backToTheList(event.key.toLowerCase() === 'j' ? next : previous)
        : undefined,
    'list-open': handlers.open,
    'list-add-to-selection': handlers.addToSelection,
    'list-filter': handlers.filter,
  })
}

export interface NotebookShortcutHandlers {
  insertBlock?: () => void
  editCell?: () => void
  cancelEdit?: () => void
  nextCell?: () => void
  saveRow?: () => void
  commentSelection?: () => void
}

export function notebookShortcuts(
  handlers: NotebookShortcutHandlers,
): ShortcutDefinition[] {
  return attachHandlers({
    'notebook-insert-block': handlers.insertBlock,
    'notebook-edit-cell': handlers.editCell,
    'notebook-cancel-edit': handlers.cancelEdit,
    'notebook-next-cell': handlers.nextCell,
    'notebook-save-row': handlers.saveRow
      ? (event) => {
          event.preventDefault()
          handlers.saveRow?.()
        }
      : undefined,
    'notebook-comment-selection': handlers.commentSelection,
  })
}

export interface ReviewShortcutHandlers {
  nextChange?: () => void
  previousChange?: () => void
  reply?: () => void
  approveAndSign?: () => void
}

export function reviewShortcuts(
  handlers: ReviewShortcutHandlers,
): ShortcutDefinition[] {
  return attachHandlers({
    'review-next-previous-change':
      handlers.nextChange && handlers.previousChange
        ? (event) =>
            event.key.toLowerCase() === 'n'
              ? handlers.nextChange?.()
              : handlers.previousChange?.()
        : undefined,
    'review-reply': handlers.reply,
    'review-approve-and-sign': handlers.approveAndSign,
  })
}
