import { figureSvg } from './figure-svg'
import { reportFooter } from './report-document'
import type { ReportDocument } from './report-document'
import type { ReportPart, ReportRun } from './report-parts'

const STYLE = `
body{font-family:system-ui,sans-serif;max-width:820px;margin:3rem auto;padding:0 1.25rem;color:#16181d;line-height:1.55}
h1{font-size:1.75rem;line-height:1.25;margin:0 0 .25rem}
h2{font-size:1.2rem;margin:2.25rem 0 .5rem}
h3{font-size:1rem;margin:1rem 0 .25rem}
p{margin:.5rem 0}
.quiet{color:#5d646f}
.small{font-size:.85rem}
header{border-bottom:1px solid #e3e5e8;padding-bottom:1rem}
footer{border-top:1px solid #e3e5e8;margin-top:3rem;padding-top:.75rem}
.item{display:flex;gap:.6rem;margin:.2rem 0}
blockquote{margin:.75rem 0;padding-left:1rem;border-left:2px solid #d5d8dc;color:#5d646f}
pre{overflow:auto;background:#f5f6f7;padding:.75rem;border-radius:6px;font-size:.85rem}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.9rem;margin:.75rem 0 .25rem}
th,td{padding:.4rem .6rem;text-align:left;border-bottom:1px solid #e3e5e8;vertical-align:top}
th{background:#f5f6f7;font-weight:600}
.n{text-align:right;font-variant-numeric:tabular-nums}
svg{display:block;width:100%;height:auto;margin:.75rem 0}
img{display:block;max-width:100%;height:auto;margin:.75rem 0}
@media print{body{margin:0;max-width:none}table,svg{break-inside:avoid}h2,h3{break-after:avoid}}
`

function escape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function runHtml(run: ReportRun): string {
  let html = escape(run.text).replace(/\n/g, '<br/>')

  if (run.code) html = `<code>${html}</code>`

  if (run.raise) html = `<${run.raise}>${html}</${run.raise}>`

  if (run.italic) html = `<em>${html}</em>`

  if (run.bold) html = `<strong>${html}</strong>`

  return html
}

const runs = (list: ReportRun[]) => list.map(runHtml).join('')

async function partHtml(part: ReportPart): Promise<string> {
  switch (part.kind) {
    case 'text':
      return `<p>${runs(part.runs)}</p>`
    case 'heading':
      return part.top
        ? `<h2>${runs(part.runs)}</h2>`
        : `<h3>${runs(part.runs)}</h3>`
    case 'item':
      return `<div class="item" style="margin-left:${part.depth * 1.5}rem"><span class="quiet">${escape(part.marker)}</span><span>${runs(part.runs)}</span></div>`
    case 'quote':
      return `<blockquote>${runs(part.runs)}</blockquote>`
    case 'code':
      return `<pre>${escape(part.text)}</pre>`
    case 'note':
      return `<p class="quiet small">${escape(part.text)}</p>`
    case 'caption':
      return `<p class="quiet small">${part.label ? `<strong>${escape(part.label)}</strong> ` : ''}${escape(part.text)}</p>`
    case 'figure':
      return figureSvg(part.figure)
    case 'picture':
      return `<img alt="${escape(part.name)}" width="${part.picture.width}" src="data:image/png;base64,${Buffer.from(part.picture.png).toString('base64')}"/>`
    case 'table': {
      const cell = (tag: string) => (value: string, column: number) =>
        `<${tag}${part.numeric[column] ? ' class="n"' : ''}>${escape(value)}</${tag}>`

      return `<div class="scroll"><table><thead><tr>${part.columns.map(cell('th')).join('')}</tr></thead><tbody>${part.rows
        .map((row) => `<tr>${row.map(cell('td')).join('')}</tr>`)
        .join('')}</tbody></table></div>`
    }
  }
}

export async function renderReportHtml(
  doc: ReportDocument,
): Promise<Uint8Array> {
  const sections = await Promise.all(
    doc.sections.map(async (section) => {
      const parts = await Promise.all(section.parts.map(partHtml))

      return `<section>${section.title ? `<h2>${escape(section.title)}</h2>\n` : ''}${parts.join('\n')}</section>`
    }),
  )

  return new TextEncoder().encode(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escape(doc.title)}</title>
<style>${STYLE}</style></head>
<body>
<header><h1>${escape(doc.title)}</h1>${doc.subtitle ? `<p class="quiet">${escape(doc.subtitle)}</p>` : ''}</header>
${sections.join('\n')}
<footer class="quiet small">${escape(reportFooter(doc))}</footer>
</body>
</html>
`)
}
