import { t } from '#/copy'
import * as React from 'react'
import { useRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { CommentPanel } from '#/components/comments'
import { CommentButton } from '#/components/collaboration/comment-button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import {
  commentsQueryKeys,
  fetchCommentsForRecord,
  groupCommentsIntoThreads,
  threadState,
} from '#/lib/comments-data'
import { notebookDataClient } from '#/lib/notebook-data'
import { cn } from '#/lib/utils'

export function LiveBlockComments({
  workspaceId,
  recordId,
  blockId,
  canComment,
}: {
  workspaceId: string
  recordId: string
  blockId: string
  canComment: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const router = useRouter({ warn: false })
  const rootContext = router?.state.matches[0]?.context

  const comments = useQuery({
    queryKey: commentsQueryKeys.forRecord(recordId),
    queryFn: () => fetchCommentsForRecord(notebookDataClient, recordId),
  })

  const unresolved = groupCommentsIntoThreads(comments.data ?? []).filter(
    (thread) =>
      thread.root.target_kind === 'block' &&
      thread.root.target.blockId === blockId &&
      threadState(thread) === 'open',
  ).length

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <CommentButton
            count={unresolved}
            label={t('notebook.liveBlockComments.label', { blockId })}
            className={cn(
              'size-6 transition-opacity',
              unresolved === 0 &&
                'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-popup-open:opacity-100',
            )}
          />
        }
      />
      <PopoverContent align="end" className="w-96 p-3">
        <CommentPanel
          recordId={recordId}
          blockId={blockId}
          workspaceId={workspaceId}
          currentUserId={rootContext?.auth?.user.id ?? null}
          currentUserName={t('notebook.liveBlockComments.you')}
          canComment={canComment}
        />
      </PopoverContent>
    </Popover>
  )
}
