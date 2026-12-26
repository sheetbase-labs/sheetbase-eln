import { figurePng } from './figure-png.server'
import type { ReportDocument, ReportFormat } from './report-document'
import { renderReportDocx } from './report-docx'
import { renderReportHtml } from './report-html'
import { renderReportPdf } from './report-pdf'

/** Writes a report out as the file that was asked for. */
export function renderReport(
  document: ReportDocument,
  format: ReportFormat,
): Promise<Uint8Array> {
  switch (format) {
    case 'docx':
      return renderReportDocx(document, figurePng)
    case 'pdf':
      return renderReportPdf(document)
    case 'html':
      return renderReportHtml(document)
  }
}
