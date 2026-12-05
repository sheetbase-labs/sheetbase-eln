type SerializeChartSvg = (container: HTMLElement) => string | undefined

let serializer: SerializeChartSvg | null = null

export function registerChartSvgSerializer(fn: SerializeChartSvg): void {
  serializer = fn
}

export function serializeDrawnChart(
  container: HTMLElement,
): string | undefined {
  return serializer?.(container)
}
