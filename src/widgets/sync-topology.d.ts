export interface TopologyNode {
  id: string
  label: string
  detail: string
  x: number
  y: number
  kind?: 'computer' | 'phone' | 'cloud'
  selected?: boolean
}
export interface TopologyLink {
  id: string
  from: string
  to: string
  label: string
  shortLabel?: string
  up: boolean
  blocked?: boolean
  x: number
  y: number
}
export function mountSyncTopology(root: HTMLElement, options: {
  label?: string
  selectNode(id: string): void
  toggleLink(id: string): void
}): {
  update(topology: { nodes: TopologyNode[]; links: TopologyLink[] }): void
  dispose(): void
}
