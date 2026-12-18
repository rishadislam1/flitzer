import type { TreeNodeRecord } from '@flitzer/contracts'
import { pathTo } from '@/store/library'

export const childrenOf = (nodes: TreeNodeRecord[], parentId: string | null) =>
  nodes.filter((node) => node.parentId === parentId).sort((a, b) => a.position - b.position)

/** Places that can hold requests and folders, labelled with their path. */
export function folderOptions(nodes: TreeNodeRecord[]) {
  const walk = (parentId: string | null): TreeNodeRecord[] =>
    childrenOf(nodes, parentId)
      .filter((node) => node.kind !== 'request')
      .flatMap((node) => [node, ...walk(node.id)])
  return walk(null).map((node) => ({
    id: node.id,
    label: pathTo(nodes, node.id)
      .map((item) => item.name)
      .join(' / '),
  }))
}
