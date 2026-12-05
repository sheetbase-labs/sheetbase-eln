import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ComponentProps } from 'react'

import { Button } from '#/components/ui/button'
import { toast } from '#/components/ui/sonner'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  describeSampleError,
  recordSampleLabelPrint,
  sampleQueryKeys,
} from '#/lib/samples'

import { t } from '#/copy'
import { SampleLabelCard } from './sample-label-card'
import type { LabelLook, SampleLabelRecord } from './sample-label-card'

export interface SamplePrintTarget {
  id: string
  identifier: string
  metadataVersion: number
}

export function SampleLabelPrint({
  record,
  host,
  template,
  source,
  hazards,
}: {
  record: SampleLabelRecord
  source?: ComponentProps<typeof SampleLabelCard>['source']
  hazards?: ComponentProps<typeof SampleLabelCard>['hazards']

  host?: string

  template?: LabelLook
}) {
  return (
    <div data-slot="sample-label-print" className="hidden">
      <SampleLabelCard
        record={record}
        host={host}
        template={template}
        source={source}
        hazards={hazards}
        fit={template ? 'mm' : 'natural'}
      />
      <SampleLabelPrintStyles
        widthMm={template?.widthMm}
        heightMm={template?.heightMm}
      />
    </div>
  )
}

export function SampleLabelPrintStyles({
  widthMm,
  heightMm,
}: {
  widthMm?: number
  heightMm?: number
} = {}) {
  const page =
    widthMm && heightMm
      ? `size: ${widthMm}mm ${heightMm}mm;\n    margin: 0;`
      : 'margin: 12mm;'

  return (
    <style>{`
@media print {
  @page {
    ${page}
  }
  /* The label document is the only thing on the sheet. Hiding visibility rather
     than display leaves the document's own layout intact while every other
     element on the page — the page chrome, the tabs and the label preview —
     disappears from the printout. */
  body * {
    visibility: hidden;
  }
  [data-slot="sample-label-print"],
  [data-slot="sample-label-print"] * {
    visibility: visible;
  }
  [data-slot="sample-label-print"] {
    display: block !important;
    position: absolute;
    top: 0;
    left: 0;
  }
}
`}</style>
  )
}

export function PrintLabelButton({
  record,
  client = notebookDataClient,
  onPrinted,
  className,
}: {
  record: SamplePrintTarget

  client?: DataClient

  onPrinted?: () => void
  className?: string
}) {
  const queryClient = useQueryClient()

  const recordPrint = useMutation({
    mutationFn: () =>
      recordSampleLabelPrint(client, {
        recordId: record.id,
        expectedMetadataVersion: record.metadataVersion,
        identifier: record.identifier,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: sampleQueryKeys.detail(record.id),
        }),
        queryClient.invalidateQueries({
          queryKey: sampleQueryKeys.events(record.id),
        }),
      ])
      onPrinted?.()
      toast(t('library.samples.sampleLabelPrint.labelSentToPrint'))
    },
    onError: (error) => toast.error(describeSampleError(error)),
  })

  return (
    <Button
      type="button"
      className={className}
      disabled={recordPrint.isPending}
      data-print-hide
      onClick={() => {
        recordPrint.mutate()
        window.print()
      }}
    >
      {t('library.samples.sampleLabelPrint.printLabel')}
    </Button>
  )
}
