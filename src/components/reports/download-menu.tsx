import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { t } from '#/copy'

export type DownloadFormat = 'pdf' | 'docx' | 'html'

const FORMATS: readonly DownloadFormat[] = ['pdf', 'docx', 'html']

export function DownloadMenu({
  onDownload,
  pending = false,
  trigger,
}: {
  onDownload: (format: DownloadFormat) => void
  pending?: boolean
  trigger?: Pick<
    React.ComponentProps<typeof Button>,
    'variant' | 'disabled' | 'title'
  >
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending || trigger?.disabled}
        render={<Button icon="download" {...trigger} />}
      >
        {/* A phone's button row has room for the icon only. */}
        <span className="max-md:sr-only">
          {pending
            ? t('projects.reports.download.preparing')
            : t('projects.reports.download.action')}
        </span>
        <Icon name="chevronDown" size={10} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {FORMATS.map((format) => (
          <DropdownMenuItem
            key={format}
            icon="file"
            hint={t(`projects.reports.download.${format}Hint`)}
            onClick={() => onDownload(format)}
          >
            {t(`projects.reports.download.${format}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
