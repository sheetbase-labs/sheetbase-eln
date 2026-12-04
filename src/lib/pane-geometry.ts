import type { PaneTree, SplitDirection } from './pane-tree'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Divider {
  splitId: string
  index: number
  direction: SplitDirection

  rect: Rect

  parent: Rect
}

export interface Geometry {
  panes: Map<string, Rect>
  dividers: Divider[]
}

export function layoutGeometry(
  tree: PaneTree,
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 },
): Geometry {
  const panes = new Map<string, Rect>()
  const dividers: Divider[] = []

  const walk = (node: PaneTree, box: Rect) => {
    if (node.type === 'pane') {
      panes.set(node.id, box)

      return
    }

    let offset = 0
    node.children.forEach((child, index) => {
      const size = node.sizes[index]

      const childBox: Rect =
        node.direction === 'row'
          ? { x: box.x + offset * box.w, y: box.y, w: size * box.w, h: box.h }
          : { x: box.x, y: box.y + offset * box.h, w: box.w, h: size * box.h }

      walk(child, childBox)
      offset += size

      if (index < node.children.length - 1) {
        dividers.push({
          splitId: node.id,
          index,
          direction: node.direction,
          parent: box,
          rect:
            node.direction === 'row'
              ? { x: box.x + offset * box.w, y: box.y, w: 0, h: box.h }
              : { x: box.x, y: box.y + offset * box.h, w: box.w, h: 0 },
        })
      }
    })
  }

  walk(tree, rect)

  return { panes, dividers }
}

export function dragFraction(
  divider: Divider,
  deltaPx: number,
  stage: { width: number; height: number },
): number {
  const extent =
    divider.direction === 'row'
      ? divider.parent.w * stage.width
      : divider.parent.h * stage.height

  return extent > 0 ? deltaPx / extent : 0
}

export type DropEdge = 'left' | 'right' | 'top' | 'bottom'

export function dropEdge(
  point: { x: number; y: number },
  box: { width: number; height: number },
): DropEdge {
  const dx = point.x / box.width - 0.5
  const dy = point.y / box.height - 0.5

  return Math.abs(dx) >= Math.abs(dy)
    ? dx < 0
      ? 'left'
      : 'right'
    : dy < 0
      ? 'top'
      : 'bottom'
}
