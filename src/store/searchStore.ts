import { create } from 'zustand'
import type { MindSearchHit } from '../lib/mindSearch'
import { useEditorStore } from './editorStore'

/**
 * 思维导图分支搜索的界面状态（不持久化，随文档切换 / 关闭搜索清空）：
 * - scopeId 为 null 表示搜索整张导图；否则只搜索该主题（及其子主题）；
 * - hitIds / activeNodeId 供画布节点做命中与当前项高亮；
 * - 命中列表由搜索面板根据导图内容实时计算后通过 setHits 写回，节点增删改会自动刷新。
 */

export interface OpenSearchOptions {
  /** 指定范围主题 id；传 null 表示整张导图；不传则按当前选中主题自动判断 */
  scopeId?: string | null
  /** 指定范围时是否包含子主题（默认 true） */
  includeChildren?: boolean
}

interface SearchState {
  open: boolean
  scopeId: string | null
  includeChildren: boolean
  query: string
  hits: MindSearchHit[]
  /** 当前定位项在 hits 中的下标；无结果时为 -1 */
  activeIndex: number
  activeNodeId: string | null
  hitIds: string[]
  /** 每次请求聚焦输入框时递增 */
  focusNonce: number
  openSearch: (opts?: OpenSearchOptions) => void
  closeSearch: () => void
  setScope: (scopeId: string | null) => void
  setIncludeChildren: (include: boolean) => void
  setQuery: (query: string) => void
  setHits: (hits: MindSearchHit[]) => void
  setActiveIndex: (index: number) => void
}

const INITIAL = {
  open: false,
  scopeId: null as string | null,
  includeChildren: true,
  query: '',
  hits: [] as MindSearchHit[],
  activeIndex: -1,
  activeNodeId: null as string | null,
  hitIds: [] as string[],
}

export const useSearchStore = create<SearchState>((set, get) => ({
  ...INITIAL,
  focusNonce: 0,

  openSearch: (opts) => {
    const editor = useEditorStore.getState()
    if (editor.doc?.type !== 'mind') return
    const nodes = editor.nodes
    const exists = (id: string | null | undefined): id is string =>
      Boolean(id) && nodes.some((n) => n.id === id)
    const explicitScope = opts?.scopeId !== undefined
    const resolveScope = (): string | null => {
      if (explicitScope) return exists(opts?.scopeId) ? (opts!.scopeId as string) : null
      const selectedId = editor.selectedNodeId
      const selected = selectedId ? nodes.find((n) => n.id === selectedId) : undefined
      // 选中主题已开启分支搜索时，直接以该主题为默认范围；否则搜索整张导图
      return selected && selected.data.searchEnabled === true ? selected.id : null
    }
    const scopeId = resolveScope()
    const includeChildren = opts?.includeChildren ?? true

    if (get().open) {
      // 已打开时：快捷键 / 工具栏按钮仅重新聚焦输入框；
      // 点击某个主题的搜索徽章（明确指定范围）则直接切换搜索范围
      const sameScope =
        !explicitScope || (get().scopeId === scopeId && get().includeChildren === includeChildren)
      if (sameScope) {
        set({ focusNonce: get().focusNonce + 1 })
        return
      }
      set({
        scopeId,
        includeChildren,
        activeIndex: -1,
        activeNodeId: null,
        hits: [],
        hitIds: [],
        focusNonce: get().focusNonce + 1,
      })
      return
    }
    set({
      open: true,
      scopeId,
      includeChildren,
      query: '',
      hits: [],
      activeIndex: -1,
      activeNodeId: null,
      hitIds: [],
      focusNonce: get().focusNonce + 1,
    })
  },

  closeSearch: () => set({ ...INITIAL }),

  setScope: (scopeId) =>
    set({ scopeId, activeIndex: -1, activeNodeId: null, hits: [], hitIds: [] }),

  setIncludeChildren: (includeChildren) =>
    set({ includeChildren, activeIndex: -1, activeNodeId: null, hits: [], hitIds: [] }),

  setQuery: (query) => set({ query, activeIndex: -1, activeNodeId: null }),

  setHits: (hits) => {
    const prevIndex = get().activeIndex
    const nextIndex =
      hits.length === 0 ? -1 : prevIndex < 0 ? 0 : Math.min(prevIndex, hits.length - 1)
    set({
      hits,
      hitIds: hits.map((hit) => hit.nodeId),
      activeIndex: nextIndex,
      activeNodeId: nextIndex >= 0 ? hits[nextIndex].nodeId : null,
    })
  },

  setActiveIndex: (index) => {
    const { hits } = get()
    if (!hits.length) return
    const clamped = Math.min(Math.max(index, 0), hits.length - 1)
    set({ activeIndex: clamped, activeNodeId: hits[clamped].nodeId })
  },
}))
