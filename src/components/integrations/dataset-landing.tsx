import { objectLinkClass } from '#/components/ui/object-link'
import { cn } from '#/lib/utils'
import { Link } from '@tanstack/react-router'

import { t } from '#/copy'

export { invalidateDatasetLanding } from './dataset-landing-refresh'

export function DatasetLandingLink({ datasetId }: { datasetId: string }) {
  return (
    <Link
      to="/datasets/$datasetId"
      params={{ datasetId }}
      search={{ view: 'imports' }}
      className={cn(objectLinkClass)}
    >
      {t('settings.integrations.datasetLanding.openDatasetImport')}
    </Link>
  )
}
