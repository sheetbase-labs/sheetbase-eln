import { t } from '#/copy'
import * as React from 'react'
import { createPortal } from 'react-dom'
import { EditorContent, Extension, useEditor } from '@tiptap/react'
import type { Editor } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import Link from '@tiptap/extension-link'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { Icon } from '#/components/icons'
import { useRouter } from '@tanstack/react-router'
import {
  openBesideOnAlt,
  useWorkspaceNavigation,
} from '#/components/workspace/workspace-navigation'
import { objectPath } from '#/lib/navigation'
import { RECORD_REF, useRecordRefs } from '#/lib/record-refs'

import { Button } from '#/components/ui/button'
import { RichTextContent } from '#/lib/blocks/rich-text'
import type {
  RichTextDocument,
  RichTextPayload,
} from '#/lib/blocks/rich-text-data'
import { cn } from '#/lib/utils'
import { colorForUser } from '#/lib/collaboration/provider'
import { CALCULATOR_PICKER_TYPE } from '#/lib/blocks/declarations'
import { SlashCommandMenu } from './slash-command-menu'
import {
  AI_SLASH_TYPE,
  HEADING_SLASH_TYPE,
  recordSlashUse,
  slashCommandFilterCount,
  slashCommandFilteredOptions,
  PLUGIN_COMMAND_PREFIX,
  pluginCommandOptions,
  pluginSlashOptions,
} from './slash-command-options'
import { pluginInsertContent } from './plugin-insert'
import { PLUGIN_BLOCK_PREFIX } from './add-block-menu'
import { useBlockChoices } from './block-choices'
import { usePluginActionHost } from '#/components/extensions/plugin-places'
import { usePluginPoints } from '#/components/extensions/use-plugin-points'
import { AiComposer } from './ai-composer'
import { LinkDialog } from './link-dialog'
import { usePageAi } from '#/lib/use-page-ai'
import { useAnchoredPlacement } from '#/lib/use-anchored-placement'
import { fingerprint, liveFieldName, useLiveRichText } from './live-rich-text'
import { useCommittedRef } from './use-committed-ref'
import { Card } from '#/components/ui/card'

const SLASH_MENU_MAX_HEIGHT = 416

// Blocks that open a dialog first. The typed "/gate" must not stay in the
// notebook if the dialog is cancelled.
const DIALOG_SLASH_TYPES: ReadonlySet<string> = new Set([
  'gate',
  CALCULATOR_PICKER_TYPE,
])

function contentExtensions(live: boolean) {
  return [
    StarterKit.configure({
      undoRedo: live ? false : undefined,
      blockquote: false,
      codeBlock: false,
      hardBreak: false,
      heading: { levels: [2, 3] },
      horizontalRule: false,
      link: false,
      strike: false,
      trailingNode: false,

      underline: false,
    }),
    Link.configure({
      openOnClick: false,
      defaultProtocol: 'https',
      HTMLAttributes: { class: null, rel: null, target: null },
    }),
    Subscript,
    Superscript,
  ]
}

const baseExtensions = contentExtensions(false)
const liveContentExtensions = contentExtensions(true)

function documentOf(editor: Pick<Editor, 'getJSON'>): RichTextDocument {
  // SAFETY: contentExtensions restricts nodes, heading levels and marks to the persisted rich-text schema. The keyboard-formatting regression checks this boundary too.
  return editor.getJSON() as RichTextDocument
}

const ADOPT_AFTER_MS = 4000

const MAX_AUTO_RESOLVES = 8

interface RichTextEditorProps {
  payload: RichTextPayload
  onChange: (payload: RichTextPayload) => void
  onBlur: () => void
  autoFocus?: boolean

  caretHint?: 'start' | 'end'
  className?: string

  anchorPrefix?: string

  hiddenNodeIndexes?: ReadonlySet<number>

  liveBlockId?: string

  savedDoc?: RichTextDocument

  conflict?: boolean

  conflictServerDoc?: RichTextDocument

  onResolveConflict?: () => void

  onSlashCommand?: (type: string) => void

  onEnterAtEnd?: () => void

  onBackspaceAtStart?: () => void

  onArrowUpFromStart?: () => void

  onArrowDownFromEnd?: () => void

  placeholder?: string
}

interface SlashMenuState {
  open: boolean
  query: string
  index: number
}

const SLASH_MENU_CLOSED: SlashMenuState = {
  open: false,
  query: '',
  index: 0,
}

const HEADING_ANCHOR_PLUGIN_KEY = new PluginKey('notebookHeadingAnchors')
const HIDDEN_NODES_PLUGIN_KEY = new PluginKey('notebookHiddenNodes')
const PLACEHOLDER_PLUGIN_KEY = new PluginKey('notebookPlaceholder')
const RECORD_REF_PLUGIN_KEY = new PluginKey('notebookRecordRefs')

function createRecordRefPlugin(
  knownRef: React.RefObject<ReadonlyMap<string, string>>,
  followRef: React.RefObject<
    (href: string, event: MouseEvent, editable: boolean) => boolean
  >,
) {
  return new Plugin({
    key: RECORD_REF_PLUGIN_KEY,
    props: {
      decorations(state) {
        const known = knownRef.current

        if (known.size === 0) return DecorationSet.empty
        const decorations: Decoration[] = []
        state.doc.descendants((node, pos) => {
          if (!node.isText || !node.text) return

          if (node.marks.some((mark) => mark.type.name === 'link')) return

          for (const match of node.text.matchAll(RECORD_REF)) {
            const kind = known.get(match[0])
            const href = kind ? objectPath(kind, match[0]) : null

            if (!href) continue
            const from = pos + match.index
            decorations.push(
              Decoration.inline(from, from + match[0].length, {
                class: 'text-link mono cursor-pointer',
                'data-record-link': '',
                'data-href': href,
                'data-title': match[0],
              }),
            )
          }
        })

        return DecorationSet.create(state.doc, decorations)
      },
      handleClick(view, _pos, event) {
        const target =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-record-link][data-href]')
            : null

        const href = target?.dataset.href

        if (!href) return false

        return followRef.current(href, event, view.editable)
      },
    },
  })
}

function createPlaceholderPlugin(placeholderRef: React.RefObject<string>) {
  return new Plugin({
    key: PLACEHOLDER_PLUGIN_KEY,
    props: {
      decorations(state) {
        const { doc } = state

        if (doc.childCount !== 1) return DecorationSet.empty
        const only = doc.firstChild

        if (!only || only.type.name !== 'paragraph') return DecorationSet.empty

        if (only.content.size > 0) return DecorationSet.empty

        return DecorationSet.create(doc, [
          Decoration.node(0, only.nodeSize, {
            class: 'sb-empty-placeholder',
            'data-placeholder': placeholderRef.current,
          }),
        ])
      },
    },
  })
}

function createDecorationPlugins(
  anchorPrefixRef: React.RefObject<string | undefined>,
  hiddenIndexesRef: React.RefObject<ReadonlySet<number> | undefined>,
  placeholderRef: React.RefObject<string>,
  knownRef: React.RefObject<ReadonlyMap<string, string>>,
  followRef: React.RefObject<
    (href: string, event: MouseEvent, editable: boolean) => boolean
  >,
) {
  const headingAnchors = new Plugin({
    key: HEADING_ANCHOR_PLUGIN_KEY,
    props: {
      decorations(state) {
        const prefix = anchorPrefixRef.current

        if (!prefix) return DecorationSet.empty
        const decorations: Decoration[] = []
        state.doc.forEach((node, offset, index) => {
          if (node.type.name !== 'heading') return
          decorations.push(
            Decoration.node(offset, offset + node.nodeSize, {
              id: `${prefix}-h${index}`,
              class: 'scroll-mt-28',
            }),
          )
        })

        return DecorationSet.create(state.doc, decorations)
      },
    },
  })

  const hiddenNodes = new Plugin({
    key: HIDDEN_NODES_PLUGIN_KEY,
    props: {
      decorations(state) {
        const hidden = hiddenIndexesRef.current

        if (!hidden || hidden.size === 0) return DecorationSet.empty
        const decorations: Decoration[] = []
        state.doc.forEach((node, offset, index) => {
          if (!hidden.has(index)) return
          decorations.push(
            Decoration.node(offset, offset + node.nodeSize, {
              class: 'hidden print:contents',
            }),
          )
        })

        return DecorationSet.create(state.doc, decorations)
      },
    },
  })

  return [
    headingAnchors,
    hiddenNodes,
    createPlaceholderPlugin(placeholderRef),
    createRecordRefPlugin(knownRef, followRef),
  ]
}

function useNotebookTextEditing({
  payload,
  onChange,
  onBlur,
  autoFocus,
  caretHint,
  anchorPrefix,
  hiddenNodeIndexes,
  liveBlockId,
  savedDoc,
  conflict,
  conflictServerDoc,
  onResolveConflict,
  onSlashCommand,
  onEnterAtEnd,
  onBackspaceAtStart,
  onArrowUpFromStart,
  onArrowDownFromEnd,
  placeholder = t('notebook.richTextEditor.typeForBlocksOr'),
}: RichTextEditorProps) {
  const [slashMenu, setSlashMenu] =
    React.useState<SlashMenuState>(SLASH_MENU_CLOSED)

  const [hasSelection, setHasSelection] = React.useState(false)

  const slashMenuRef = useCommittedRef(slashMenu)

  const replacingRef = React.useRef(false)

  const ai = usePageAi()
  const aiLiveRef = useCommittedRef(ai.live)
  const choices = useBlockChoices()
  const blockOptionsRef = useCommittedRef(choices.options)
  const pluginPoints = usePluginPoints()

  const placeHost = usePluginActionHost()
  const placeHostRef = useCommittedRef(placeHost)
  const commandsRef = useCommittedRef(pluginPoints.slashCommands)

  const pluginOptions = React.useMemo(
    () => [
      ...(choices.plugins
        ? pluginSlashOptions(pluginPoints.blocks, PLUGIN_BLOCK_PREFIX)
        : []),
      ...(placeHost?.record
        ? pluginCommandOptions(pluginPoints.slashCommands)
        : []),
    ],
    [
      choices.plugins,
      pluginPoints.blocks,
      pluginPoints.slashCommands,
      placeHost?.record,
    ],
  )

  const pluginOptionsRef = useCommittedRef(pluginOptions)

  const [aiComposer, setAiComposer] = React.useState<{
    selection: string
  } | null>(null)

  const anchorPrefixRef = useCommittedRef(anchorPrefix)
  const hiddenIndexesRef = useCommittedRef(hiddenNodeIndexes)

  const placeholderRef = useCommittedRef(placeholder)

  const refsInText = React.useMemo(
    () => [...new Set(JSON.stringify(payload.doc).match(RECORD_REF) ?? [])],
    [payload.doc],
  )

  const knownRefs = useRecordRefs(refsInText)
  const knownRefsRef = useCommittedRef<ReadonlyMap<string, string>>(knownRefs)
  const workspace = useWorkspaceNavigation()
  const router = useRouter({ warn: false })

  const followRef = useCommittedRef<
    (href: string, event: MouseEvent, editable: boolean) => boolean
  >((href, event, editable) => {
    if (editable && !event.altKey && !event.ctrlKey && !event.metaKey)
      return false

    if (openBesideOnAlt(workspace, href, event)) return true
    event.preventDefault()

    void router.navigate({ href })

    return true
  })

  const [decorationPlugins] = React.useState(() =>
    createDecorationPlugins(
      anchorPrefixRef,
      hiddenIndexesRef,
      placeholderRef,
      knownRefsRef,
      followRef,
    ),
  )

  const payloadRef = useCommittedRef(payload)
  const editedRef = React.useRef(false)

  const { live, provider } = useLiveRichText({
    blockId: liveBlockId,
    extensions: baseExtensions,
    getSaved: () => payloadRef.current.doc,
    edited: () => editedRef.current,
  })

  const liveProvider = live ? provider : null

  const extensions = React.useMemo(() => {
    const decorations = Extension.create({
      name: 'notebookDecorations',
      addProseMirrorPlugins: () => decorationPlugins,
    })

    if (!liveProvider || !liveBlockId) return [...baseExtensions, decorations]
    const identity = liveProvider.identity

    return [
      ...liveContentExtensions,
      decorations,
      Collaboration.configure({
        document: liveProvider.doc,
        field: liveFieldName(liveBlockId),
      }),
      CollaborationCaret.configure({
        provider: liveProvider,

        user: {
          id: identity?.id ?? '',
          name: identity?.name ?? '',
          avatar: identity?.avatar ?? null,
          color: identity?.color ?? colorForUser(identity?.id ?? ''),
        },
      }),
    ]
  }, [decorationPlugins, liveProvider, liveBlockId])

  const cbRef = useCommittedRef({
    onChange,
    onBlur,
    onSlashCommand,
    onEnterAtEnd,
    onBackspaceAtStart,
    onArrowUpFromStart,
    onArrowDownFromEnd,
  })

  const adoptTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  React.useEffect(
    () => () => {
      if (adoptTimer.current) clearTimeout(adoptTimer.current)
    },
    [],
  )
  const savedDocRef = useCommittedRef(savedDoc)

  const placeRef = React.useRef<{
    from: number
    to: number
    focused: boolean
  } | null>(null)

  const restoreRef = React.useRef<typeof placeRef.current>(null)
  const editorRef = React.useRef<Editor | null>(null)
  const lastLiveProvider = React.useRef(liveProvider)

  React.useLayoutEffect(() => {
    if (lastLiveProvider.current === liveProvider) return
    lastLiveProvider.current = liveProvider

    const old = editorRef.current
    restoreRef.current =
      old && !old.isDestroyed && old.isFocused
        ? {
            from: old.state.selection.from,
            to: old.state.selection.to,
            focused: true,
          }
        : null
  }, [liveProvider])

  const seenStates = React.useRef<string[]>([])

  const noteState = (current: Pick<Editor, 'getJSON'>) => {
    const seen = seenStates.current
    const key = fingerprint(current.getJSON())

    if (seen[seen.length - 1] === key) return
    seen.push(key)

    if (seen.length > 200) seen.splice(0, seen.length - 200)
  }

  const editor = useEditor(
    {
      extensions,

      content: liveProvider ? undefined : payload.doc,
      immediatelyRender: false,
      editorProps: {
        attributes: {
          'aria-label': t('notebook.richTextEditor.textContent'),
          'aria-multiline': 'true',
          role: 'textbox',
          class:
            'space-y-1.5 text-prose leading-6 text-fg outline-none [&_h2]:text-section [&_h3]:text-doc [&>h2:not(:first-child)]:mt-6 [&>h3:not(:first-child)]:mt-4 [[data-block-type]_&>h2:first-child]:mt-6 [[data-block-type]_&>h3:first-child]:mt-4 [&_ol]:list-decimal [&_ol]:space-y-0.5 [&_ol]:pl-5 [&_p]:min-h-[1.25rem] [&_ul]:list-disc [&_ul]:space-y-0.5 [&_ul]:pl-5',
        },
        handleKeyDown: (view, event) => {
          const menu = slashMenuRef.current
          const cb = cbRef.current

          if (menu.open) {
            if (event.key === 'ArrowDown') {
              event.preventDefault()

              const count = slashCommandFilterCount(
                menu.query,
                aiLiveRef.current,
                pluginOptionsRef.current,
                blockOptionsRef.current,
              )

              setSlashMenu((m) => ({
                ...m,
                index: Math.min(m.index + 1, Math.max(count - 1, 0)),
              }))

              return true
            }

            if (event.key === 'ArrowUp') {
              event.preventDefault()
              setSlashMenu((m) => ({ ...m, index: Math.max(m.index - 1, 0) }))

              return true
            }

            if (event.key === 'Enter') {
              event.preventDefault()

              const filtered = slashCommandFilteredOptions(
                menu.query,
                aiLiveRef.current,
                pluginOptionsRef.current,
                blockOptionsRef.current,
              )

              const selected = filtered.at(menu.index)

              if (!selected) return true

              recordSlashUse(selected.type)

              if (runPluginCommand(selected.type, view)) {
                setSlashMenu(SLASH_MENU_CLOSED)

                return true
              }

              if (selected.type === AI_SLASH_TYPE) {
                removeSlashQuery(view)
                setAiComposer({ selection: '' })
              } else if (selected.type === 'rich_text') {
                removeSlashQuery(view)
              } else if (selected.type === HEADING_SLASH_TYPE) {
                removeSlashQuery(view)
                editorRef.current
                  ?.chain()
                  .focus()
                  .setHeading({ level: 2 })
                  .run()
              } else {
                if (DIALOG_SLASH_TYPES.has(selected.type))
                  removeSlashQuery(view)
                replacingRef.current = true
                cb.onSlashCommand?.(selected.type)
              }

              setSlashMenu(SLASH_MENU_CLOSED)

              return true
            }

            if (event.key === 'Escape') {
              event.preventDefault()
              setSlashMenu(SLASH_MENU_CLOSED)

              return true
            }
          }

          if (!menu.open) {
            const { doc, selection } = view.state
            const isCollapsed = selection.from === selection.to

            const hasModifier =
              event.altKey || event.ctrlKey || event.metaKey || event.shiftKey

            if (event.key === 'Enter' && !hasModifier && isCollapsed) {
              const $from = selection.$from

              const isLastTopLevel =
                $from.depth === 1 &&
                $from.index(0) === doc.content.childCount - 1

              const isAtBlockEnd =
                $from.parentOffset === $from.parent.content.size

              if (
                isLastTopLevel &&
                isAtBlockEnd &&
                $from.parent.textContent.length > 0
              ) {
                event.preventDefault()
                cb.onEnterAtEnd?.()

                return true
              }
            }

            if (event.key === 'Backspace' && !hasModifier && isCollapsed) {
              const $from = selection.$from
              const isFirstTopLevel = $from.depth === 1 && $from.index(0) === 0

              if (isFirstTopLevel && $from.parentOffset === 0) {
                event.preventDefault()
                cb.onBackspaceAtStart?.()

                return true
              }
            }

            if (event.key === 'ArrowUp' && !hasModifier && isCollapsed) {
              const $from = selection.$from
              const isFirstTopLevel = $from.depth === 1 && $from.index(0) === 0

              if ($from.parentOffset === 0 && isFirstTopLevel) {
                event.preventDefault()
                cb.onArrowUpFromStart?.()

                return true
              }
            }

            if (event.key === 'ArrowDown' && !hasModifier && isCollapsed) {
              const $from = selection.$from

              const isLastTopLevel =
                $from.depth === 1 &&
                $from.index(0) === doc.content.childCount - 1

              const isAtParaEnd =
                $from.parentOffset === $from.parent.content.size

              if (isAtParaEnd && isLastTopLevel) {
                event.preventDefault()
                cb.onArrowDownFromEnd?.()

                return true
              }
            }
          }

          return false
        },
      },
      onCreate: ({ editor: created }) => {
        noteState(created)
        const place = restoreRef.current
        restoreRef.current = null

        if (!place) return
        const end = created.state.doc.content.size
        created.commands.setTextSelection({
          from: Math.min(place.from, end),
          to: Math.min(place.to, end),
        })
      },
      onFocus: ({ editor: focused }) => {
        replacingRef.current = false
        placeRef.current = {
          from: focused.state.selection.from,
          to: focused.state.selection.to,
          focused: true,
        }
      },
      onUpdate: ({ editor: currentEditor, transaction }) => {
        noteState(currentEditor)

        // SAFETY: ySyncPluginKey metadata is owned by y-tiptap; these optional flags are the booleans set by its sync/undo plugins, not external payload fields.
        const sync = transaction.getMeta(ySyncPluginKey) as
          | { isChangeOrigin?: boolean; isUndoRedoOperation?: boolean }
          | undefined

        if (sync?.isChangeOrigin && !sync.isUndoRedoOperation) {
          if (adoptTimer.current) clearTimeout(adoptTimer.current)
          adoptTimer.current = setTimeout(() => {
            adoptTimer.current = null
            const saved = savedDocRef.current

            if (currentEditor.isDestroyed || !saved) return
            const current = documentOf(currentEditor)
            const normalised = currentEditor.schema.nodeFromJSON(saved).toJSON()

            if (JSON.stringify(current) === JSON.stringify(normalised)) return
            editedRef.current = true
            cbRef.current.onChange({ doc: current })
          }, ADOPT_AFTER_MS)

          return
        }

        editedRef.current = true
        cbRef.current.onChange({
          doc: documentOf(currentEditor),
        })
        checkSlashCommand(currentEditor)
      },
      onSelectionUpdate: ({ editor: currentEditor }) => {
        placeRef.current = {
          from: currentEditor.state.selection.from,
          to: currentEditor.state.selection.to,
          focused: currentEditor.view.hasFocus(),
        }
        updateSelectionState(currentEditor)
      },
      onTransaction: ({ editor: currentEditor }) => {
        updateSelectionState(currentEditor)
      },
      onBlur: () => {
        if (!replacingRef.current) cbRef.current.onBlur()
        setSlashMenu(SLASH_MENU_CLOSED)
        setHasSelection(false)
      },
    },
    [liveProvider],
  )

  React.useLayoutEffect(() => {
    editorRef.current = editor
  }, [editor])

  const serializedPayload = JSON.stringify(payload.doc)
  React.useEffect(() => {
    if (liveProvider) return

    if (
      !editor ||
      editor.isDestroyed ||
      JSON.stringify(editor.getJSON()) === serializedPayload
    )
      return
    editor.commands.setContent(payload.doc, { emitUpdate: false })
  }, [editor, liveProvider, payload.doc, serializedPayload])

  const autoResolves = React.useRef(0)
  const resolveRef = useCommittedRef(onResolveConflict)
  React.useEffect(() => {
    if (!conflict || !liveProvider?.synced || !editor || editor.isDestroyed) {
      return
    }

    if (autoResolves.current >= MAX_AUTO_RESOLVES) return

    if (!conflictServerDoc) return

    const theirs = fingerprint(
      editor.schema.nodeFromJSON(conflictServerDoc).toJSON(),
    )

    if (!seenStates.current.includes(theirs)) return
    autoResolves.current += 1
    editedRef.current = true
    cbRef.current.onChange({ doc: documentOf(editor) })
    resolveRef.current?.()
  }, [conflict, conflictServerDoc, editor, liveProvider, cbRef, resolveRef])

  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return

    const place = restoreRef.current

    if (place) {
      if (place.focused) editor.commands.focus(null, { scrollIntoView: false })

      return
    }

    if (!autoFocus) return
    editor.commands.focus(caretHint === 'start' ? 'start' : 'end')
  }, [autoFocus, caretHint, editor])

  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return
    editor.view.dispatch(editor.state.tr.setMeta('notebookDecorations', 1))
  }, [editor, anchorPrefix, hiddenNodeIndexes, knownRefs])

  React.useEffect(() => {
    if (!slashMenu.open) return

    function handleClickOutside(e: MouseEvent) {
      if (e.target instanceof Element && e.target.closest('[data-slash-menu]'))
        return
      setSlashMenu(SLASH_MENU_CLOSED)
    }

    document.addEventListener('mousedown', handleClickOutside)

    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [slashMenu.open])

  function updateSelectionState(ed: typeof editor) {
    if (!ed) return
    const { from, to, empty } = ed.state.selection

    if (empty || from === to || slashMenuRef.current.open) {
      setHasSelection(false)

      return
    }

    setHasSelection(true)
  }

  // A query may hold spaces ("record reference") while it still matches a block.
  function slashQueryStillMatches(query: string) {
    if (!query.includes(' ')) return true

    return (
      slashCommandFilterCount(
        query,
        aiLiveRef.current,
        pluginOptionsRef.current,
      ) > 0
    )
  }

  function checkSlashCommand(ed: typeof editor) {
    if (!ed) return
    const { $from } = ed.state.selection
    const textBefore = $from.parent.textContent.slice(0, $from.parentOffset)
    const textAfter = $from.parent.textContent.slice($from.parentOffset)

    if (
      cbRef.current.onSlashCommand &&
      textBefore.startsWith('/') &&
      $from.parentOffset >= 1 &&
      textAfter === '' &&
      slashQueryStillMatches(textBefore.slice(1))
    ) {
      const query = textBefore.slice(1)
      setSlashMenu({ open: true, query, index: 0 })
    } else if (slashMenuRef.current.open) {
      setSlashMenu(SLASH_MENU_CLOSED)
    }
  }

  /** A plugin's slash command runs, and what it gives back goes where the "/" was. */
  function runPluginCommand(type: string, view: EditorView): boolean {
    if (!type.startsWith(PLUGIN_COMMAND_PREFIX)) return false
    const host = placeHostRef.current

    const item = commandsRef.current.find(
      (candidate) =>
        `${PLUGIN_COMMAND_PREFIX}${candidate.extensionKey}/${candidate.id}` ===
        type,
    )

    removeSlashQuery(view)

    if (!host?.record || !item) return true
    const query = slashMenuRef.current.query

    void host
      .run(item.declaration.title, {
        kind: 'place-action',
        extensionKey: item.extensionKey,
        point: 'slash-commands',
        itemId: item.id,
        context: { record: host.record, query },
      })
      .then((answer) => {
        const ed = editorRef.current

        if (!answer?.insert || !ed || ed.isDestroyed) return
        ed.chain()
          .focus()
          .insertContent(pluginInsertContent(answer.insert))
          .run()
      })

    return true
  }

  function removeSlashQuery(view: EditorView) {
    const { state, dispatch } = view
    const start = state.selection.$from.start()
    const end = state.selection.$from.pos
    dispatch(state.tr.delete(start, end))
  }

  function handleSlashSelect(type: string) {
    recordSlashUse(type)

    if (editor && runPluginCommand(type, editor.view)) {
      // The command runs on its own; the menu only has to close.
    } else if (type === AI_SLASH_TYPE) {
      if (editor) removeSlashQuery(editor.view)
      setAiComposer({ selection: '' })
    } else if (type === 'rich_text') {
      if (editor) removeSlashQuery(editor.view)
    } else if (type === HEADING_SLASH_TYPE) {
      if (editor) {
        removeSlashQuery(editor.view)
        editor.chain().focus().setHeading({ level: 2 }).run()
      }
    } else {
      if (editor && DIALOG_SLASH_TYPES.has(type)) removeSlashQuery(editor.view)
      replacingRef.current = true
      cbRef.current.onSlashCommand?.(type)
    }

    setSlashMenu(SLASH_MENU_CLOSED)
  }

  return {
    editor,
    slashMenu,
    setSlashMenu,
    hasSelection,
    ai,
    pluginOptions,
    aiComposer,
    setAiComposer,
    handleSlashSelect,
  }
}

export function RichTextEditor(props: RichTextEditorProps) {
  const { className, payload, anchorPrefix, hiddenNodeIndexes } = props

  const {
    editor,
    slashMenu,
    setSlashMenu,
    hasSelection,
    ai,
    pluginOptions,
    aiComposer,
    setAiComposer,
    handleSlashSelect,
  } = useNotebookTextEditing(props)

  const [portalTarget, setPortalTarget] = React.useState<HTMLElement | null>(
    null,
  )

  const [linkOpen, setLinkOpen] = React.useState(false)

  const mountEditor = React.useCallback((node: HTMLDivElement | null) => {
    setPortalTarget(node?.ownerDocument.body ?? null)
  }, [])

  const slashMenuElRef = React.useRef<HTMLDivElement>(null)

  const slashPlacement = useAnchoredPlacement({
    open: slashMenu.open,
    ref: slashMenuElRef,
    maxHeight: SLASH_MENU_MAX_HEIGHT,
    getAnchor: () => {
      if (!editor || editor.isDestroyed) return null
      const c = editor.view.coordsAtPos(editor.state.selection.from)

      return { top: c.top, bottom: c.bottom, left: c.left }
    },
  })

  const toolbarRef = React.useRef<HTMLDivElement>(null)

  const toolbarPlacement = useAnchoredPlacement({
    open: hasSelection,
    ref: toolbarRef,
    maxHeight: Number.POSITIVE_INFINITY,
    prefer: 'top',
    gap: 8,
    getAnchor: () => {
      if (!editor || editor.isDestroyed) return null
      const { from, to } = editor.state.selection
      const start = editor.view.coordsAtPos(from)
      const end = editor.view.coordsAtPos(to)
      const width = toolbarRef.current?.offsetWidth ?? 0

      return {
        top: Math.min(start.top, end.top),
        bottom: Math.max(start.bottom, end.bottom),
        left: (start.left + end.right) / 2 - width / 2,
      }
    },
  })

  if (!editor) {
    return (
      <div className={className}>
        <RichTextContent
          payload={payload}
          anchorPrefix={anchorPrefix}
          hiddenNodeIndexes={hiddenNodeIndexes}
        />
      </div>
    )
  }

  function setLink() {
    if (!editor) return

    if (editor.isActive('link')) {
      editor.chain().focus().unsetLink().run()

      return
    }

    setLinkOpen(true)
  }

  const controls = [
    {
      label: t('notebook.richTextEditor.label'),
      icon: <Icon name="pilcrow" className="size-3.5" />,
      active: editor.isActive('paragraph'),
      action: () => editor.chain().focus().setParagraph().run(),
    },
    {
      label: t('notebook.richTextEditor.heading2Label'),
      icon: <Icon name="heading2" className="size-3.5" />,
      active: editor.isActive('heading', { level: 2 }),
      action: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: t('notebook.richTextEditor.heading3Label'),
      icon: <Icon name="heading3" className="size-3.5" />,
      active: editor.isActive('heading', { level: 3 }),
      action: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      label: t('notebook.richTextEditor.boldLabel'),
      icon: <Icon name="bold" className="size-3.5" />,
      active: editor.isActive('bold'),
      action: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: t('notebook.richTextEditor.italicLabel'),
      icon: <Icon name="italic" className="size-3.5" />,
      active: editor.isActive('italic'),
      action: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: t('notebook.richTextEditor.linkLabel'),
      icon: <Icon name="link" className="size-3.5" />,
      active: editor.isActive('link'),
      action: setLink,
    },
    {
      label: t('notebook.richTextEditor.subscriptLabel'),
      icon: <Icon name="subscript" className="size-3.5" />,
      active: editor.isActive('subscript'),
      action: () => editor.chain().focus().toggleSubscript().run(),
    },
    {
      label: t('notebook.richTextEditor.superscriptLabel'),
      icon: <Icon name="superscript" className="size-3.5" />,
      active: editor.isActive('superscript'),
      action: () => editor.chain().focus().toggleSuperscript().run(),
    },
    {
      label: t('notebook.richTextEditor.inlineCodeLabel'),
      icon: <Icon name="code" className="size-3.5" />,
      active: editor.isActive('code'),
      action: () => editor.chain().focus().toggleCode().run(),
    },
    {
      label: t('notebook.richTextEditor.bulletListLabel'),
      icon: <Icon name="list" className="size-3.5" />,
      active: editor.isActive('bulletList'),
      action: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: t('notebook.richTextEditor.orderedListLabel'),
      icon: <Icon name="listOrdered" className="size-3.5" />,
      active: editor.isActive('orderedList'),
      action: () => editor.chain().focus().toggleOrderedList().run(),
    },
    ...(ai.live
      ? [
          {
            label: t('notebook.aiComposer.askAi'),
            icon: <Icon name="spark" className="size-3.5" />,
            active: false,
            action: () => {
              const { from, to } = editor.state.selection
              setAiComposer({
                selection: editor.state.doc.textBetween(from, to, ' '),
              })
            },
            disabled: false,
          },
        ]
      : []),
    {
      label: t('notebook.richTextEditor.undoLabel'),
      icon: <Icon name="undo" className="size-3.5" />,
      active: false,
      action: () => editor.chain().focus().undo().run(),
      disabled: !editor.can().undo(),
    },
    {
      label: t('notebook.richTextEditor.redoLabel'),
      icon: <Icon name="redo" className="size-3.5" />,
      active: false,
      action: () => editor.chain().focus().redo().run(),
      disabled: !editor.can().redo(),
    },
  ]

  return (
    <div className={className} ref={mountEditor}>
      <EditorContent editor={editor} />
      {linkOpen ? (
        <LinkDialog
          onSubmit={(href) => editor.chain().focus().setLink({ href }).run()}
          onClose={() => setLinkOpen(false)}
        />
      ) : null}
      {aiComposer && ai.live ? (
        <AiComposer
          editor={editor}
          selection={aiComposer.selection}
          onClose={() => {
            setAiComposer(null)
            editor.commands.focus()
          }}
        />
      ) : null}
      {hasSelection ? (
        <Card
          render={<div ref={toolbarRef} />}
          padding="none"
          aria-label={t('notebook.richTextEditor.ariaLabel')}
          role="toolbar"

          className="z-50 flex max-w-[calc(100vw-16px)] flex-wrap items-center gap-0.5 bg-popover p-1 shadow-md"
          style={toolbarPlacement.style}
          onMouseDown={(event) => event.preventDefault()}
        >
          {controls.map(({ label, icon, active, action, disabled }) => (
            <Button
              key={label}
              aria-label={label}
              aria-pressed={active || undefined}
              className={cn(
                'size-7 text-fg-muted shadow-none',
                active && 'bg-accent text-accent-foreground',
              )}
              disabled={disabled}
              onClick={action}
              onMouseDown={(event) => event.preventDefault()}
              size="icon"
              title={label}
              type="button"
              variant="quiet"
            >
              {icon}
            </Button>
          ))}
        </Card>
      ) : null}
      {slashMenu.open && portalTarget
        ? createPortal(
            <div data-slash-menu className="contents">
              <SlashCommandMenu
                ref={slashMenuElRef}
                withAi={ai.live}
                pluginOptions={pluginOptions}
                query={slashMenu.query}
                selectedIndex={slashMenu.index}
                onSelect={handleSlashSelect}
                onHoverIndex={(i) =>
                  setSlashMenu((m) => (m.index === i ? m : { ...m, index: i }))
                }
                style={slashPlacement.style}
              />
            </div>,
            portalTarget,
          )
        : null}
    </div>
  )
}
