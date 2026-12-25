import type {
  FigureMarkerStyle,
  FigureModel,
} from '@sheetbase-labs/sheetbase-explorer'

const MARKERS = ['circle', 'square', 'triangle'] as const

const COLOURS = [
  'var(--series-a)',
  'var(--series-b)',
  'var(--series-c)',
  'var(--series-d)',
] as const

/**
 * Whether a frozen chart keeps the first chart style: series in the order of
 * the rows, and a look that repeats after three. Freezing records the style
 * (`chartStyle` in `api.freeze_chart` and `api.freeze_analysis_block`); a chart
 * without one is from before that. The words around it may name a colour, so it
 * is always drawn as it was signed.
 */
export function keepsFirstSeriesLook(frozen: { chartStyle?: number }): boolean {
  return (frozen.chartStyle ?? 1) < 2
}

/**
 * How a series is drawn. The figure library repeats after three, so a fourth
 * series looked exactly like the first. Three markers against four colours
 * repeat only after twelve, and the first three keep the look they had.
 */
export function chartSeriesStyle(
  index: number,
  firstLook = false,
): FigureMarkerStyle {
  return {
    marker: MARKERS[index % MARKERS.length],
    colour: COLOURS[index % (firstLook ? MARKERS.length : COLOURS.length)],
  }
}

/** The figure with every series past the third drawn in its own style. */
export function withDistinctSeries(figure: FigureModel): FigureModel {
  if (figure.legend.length <= MARKERS.length) return figure

  const byLabel = new Map(
    figure.legend.map((item, index) => [item.label, chartSeriesStyle(index)]),
  )

  const recolour = <Mark extends { seriesId: string; colour: string }>(
    mark: Mark,
  ): Mark => ({
    ...mark,
    colour: byLabel.get(mark.seriesId)?.colour ?? mark.colour,
  })

  return {
    ...figure,
    legend: figure.legend.map((item, index) => ({
      ...item,
      style: chartSeriesStyle(index),
    })),
    series: figure.series.map((item, index) => ({
      ...item,
      style: chartSeriesStyle(index),
    })),
    bars: figure.bars?.map(recolour),
    boxes: figure.boxes?.map(recolour),
    violins: figure.violins?.map(recolour),
  }
}
