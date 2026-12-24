import { EmptyState } from '#/components/ui/empty-state'
import { SectionHeading } from '#/components/ui/section-heading'
import { Tooltip } from '#/components/ui/tooltip'
import { t } from '#/copy'
import { describeRunnerAdds } from '#/lib/extensions/runner-points'
import type { ExtensionAddDetail } from '#/lib/extensions/runner-points'

function detailLabel(detail: string) {
  // SAFETY: describeRunnerAdds writes details from its fixed ExtensionAddDetail vocabulary.
  return t(`plugins.admin.access.${detail as ExtensionAddDetail}`)
}

/** Everything a plugin adds, by place: what its page lists under "What it adds". */
export function PluginAdds({ manifest }: { manifest: unknown }) {
  const groups = describeRunnerAdds(manifest)

  if (groups.length === 0)
    return <EmptyState icon="puzzle" title={t('plugins.admin.addsNothing')} />

  return (
    <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
      {groups.map((group) => (
        <section key={group.point} aria-labelledby={`adds-${group.point}`}>
          <SectionHeading
            as="h2"
            level="small"
            id={`adds-${group.point}`}
            count={group.items.length}
          >
            <Tooltip content={t(`plugins.admin.pointHint.${group.point}`)}>
              <span>{t(`plugins.admin.points.${group.point}`)}</span>
            </Tooltip>
          </SectionHeading>
          <ul className="mt-2 flex flex-col gap-1.5 text-body">
            {group.items.map((item) => (
              <li key={item.id} className="flex items-baseline gap-2">
                <span className="text-fg">{item.title}</span>
                <span className="text-caption text-fg-muted">
                  {detailLabel(item.detail)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
