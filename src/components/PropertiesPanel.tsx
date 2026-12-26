import { useEffect, useState } from 'react'
import { MarkerType } from '@xyflow/react'
import { Plus, Search, Trash2 } from 'lucide-react'
import type { FlowNodeData, MindNodeData, NodeShape } from '../types'
import { SHAPE_DEFS } from '../lib/shapes'
import { MIND_NUMBER_FORMATS } from '../lib/mindNumbering'
import { MIND_MIN_WIDTH, clampMindWidth, minMindNodeWidth } from '../lib/mindSizing'
import { getMindBlocks } from '../lib/mindBlocks'
import type { MindOutlineNodeData } from '../lib/mindOutline'
import { MindBlocksPanel } from './MindBlocksPanel'
import { MindLinksPanel } from './MindLinksPanel'
import { MindOutlinePanel } from './MindOutlinePanel'
import { useEditorStore } from '../store/editorStore'
import { useSearchStore } from '../store/searchStore'

const FLOW_SHAPES = SHAPE_DEFS.filter((s) => s.category === 'flow')
const BASIC_SHAPES = SHAPE_DEFS.filter((s) => s.category === 'basic')

/** 思维导图主题宽度输入：输入过程中不打断，失焦或回车时提交；清空即恢复自适应 */
function MindWidthControl({
  nodeId,
  width,
  minWidth,
  level,
}: {
  nodeId: string
  width?: number
  minWidth: number
  level: number
}) {
  const setMindNodeWidth = useEditorStore((s) => s.setMindNodeWidth)
  const [draft, setDraft] = useState(width != null ? String(width) : '')
  const minAllowed = Math.max(MIND_MIN_WIDTH, Math.round(minWidth))

  useEffect(() => {
    setDraft(width != null ? String(width) : '')
  }, [width, nodeId])

  const commitDraft = () => {
    const text = draft.trim()
    if (!text) {
      if (width != null) setMindNodeWidth(nodeId, null)
      return
    }
    const parsed = Number(text)
    if (!Number.isFinite(parsed)) {
      setDraft(width != null ? String(width) : '')
      return
    }
    // 下限为本层主题的内容实际宽度，上限不限
    const next = clampMindWidth(parsed, minAllowed)
    setDraft(String(next))
    if (next !== width) setMindNodeWidth(nodeId, next)
  }

  return (
    <>
      <div className="field-row">
        <label className="field">
          <span>主题宽度 (px)</span>
          <input
            type="number"
            min={minAllowed}
            step={10}
            placeholder="自动"
            title={`按层级生效：同层级主题共用此宽度；最小 ${minAllowed}px（本层内容实际宽度），不设上限`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitDraft()
                e.currentTarget.blur()
              } else if (e.key === 'Escape') {
                setDraft(width != null ? String(width) : '')
                e.currentTarget.blur()
              }
            }}
          />
        </label>
        <div className="field">
          <span>宽度模式</span>
          <button
            type="button"
            className="secondary-btn width-auto-btn"
            disabled={width == null}
            onClick={() => setMindNodeWidth(nodeId, null)}
            title="清除本层级手动宽度，同层级主题一起恢复随文字自动伸缩"
          >
            自适应
          </button>
        </div>
      </div>
      <small className="field-tip">
        宽度按层级生效：修改后第 {level + 1} 级的所有主题一起使用该宽度；点「自适应」则整层恢复随文字伸缩
      </small>
    </>
  )
}

export function PropertiesPanel() {
  const nodes = useEditorStore((s) => s.nodes)
  const edges = useEditorStore((s) => s.edges)
  const selectedNodeId = useEditorStore((s) => s.selectedNodeId)
  const selectedEdgeId = useEditorStore((s) => s.selectedEdgeId)
  const doc = useEditorStore((s) => s.doc)
  const updateNode = useEditorStore((s) => s.updateNode)
  const updateEdge = useEditorStore((s) => s.updateEdge)
  const deleteNode = useEditorStore((s) => s.deleteNode)
  const deleteEdge = useEditorStore((s) => s.deleteEdge)
  const addMindChild = useEditorStore((s) => s.addMindChild)
  const addMindSibling = useEditorStore((s) => s.addMindSibling)
  const numberMindChildren = useEditorStore((s) => s.numberMindChildren)
  const setMindSearchEnabled = useEditorStore((s) => s.setMindSearchEnabled)
  const openSearch = useSearchStore((s) => s.openSearch)

  const node = nodes.find((n) => n.id === selectedNodeId)
  const edge = edges.find((e) => e.id === selectedEdgeId)
  const hasChildren = node ? edges.some((e) => e.source === node.id) : false

  if (!node && !edge) {
    return (
      <div className="panel-content empty-panel">
        <div className="empty-icon">◇</div>
        <p>选中图形或连线后</p>
        <p>在这里编辑样式属性</p>
      </div>
    )
  }

  if (node) {
    const data = node.data as unknown as FlowNodeData
    const isFlow = doc?.type === 'flow'
    const level = (node.data.level as number) ?? 0
    const mindAlign: NonNullable<MindNodeData['textAlign']> =
      (node.data as MindNodeData).textAlign ?? 'left'
    const searchEnabled = (node.data as MindNodeData).searchEnabled === true
    const patch = (value: Record<string, unknown>) => updateNode(node.id, value)
    const fillColor = data.fill === 'transparent' ? '#ffffff' : data.fill
    // 思维导图宽度按层级生效：下限取同层级所有主题中最大的内容实际宽度，保证整层等宽
    const levelPeers = isFlow
      ? []
      : nodes.filter((n) => ((n.data.level as number | undefined) ?? 0) === level)
    const levelMinWidth = levelPeers.reduce(
      (max, n) =>
        Math.max(
          max,
          minMindNodeWidth({ data: { ...(n.data as Record<string, unknown>), level } }),
        ),
      0,
    )

    return (
      <div className="panel-content">
        {!isFlow && (
          <>
            <MindLinksPanel
              key={`links-${node.id}`}
              nodeId={node.id}
              data={node.data as unknown as MindOutlineNodeData}
            />
            <MindOutlinePanel
              key={node.id}
              nodeId={node.id}
              data={node.data as unknown as MindOutlineNodeData}
            />
          </>
        )}
        <div className="panel-heading">
          <span>{isFlow ? '图形样式' : '主题样式'}</span>
          {!isFlow && <span className="panel-badge">第 {level + 1} 级</span>}
        </div>

        <label className="field">
          <span>{isFlow ? '文本' : '主题内容'}</span>
          <textarea
            rows={3}
            value={String(data.label ?? '')}
            onChange={(e) => patch({ label: e.target.value })}
          />
          <small className="field-tip">双击画布中的文字，选中部分文字可设置颜色、加粗、字号等</small>
        </label>

        {isFlow && (
          <label className="field">
            <span>图形符号</span>
            <select value={data.shape} onChange={(e) => patch({ shape: e.target.value as NodeShape })}>
              <optgroup label="流程图">
                {FLOW_SHAPES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="基础图形">
                {BASIC_SHAPES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        )}

        <div className="field-row">
          <label className="field">
            <span>填充颜色</span>
            <input type="color" value={fillColor} onChange={(e) => patch({ fill: e.target.value })} />
          </label>
          <label className="field">
            <span>边框颜色</span>
            <input type="color" value={data.stroke} onChange={(e) => patch({ stroke: e.target.value })} />
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span>文字颜色</span>
            <input type="color" value={data.color} onChange={(e) => patch({ color: e.target.value })} />
          </label>
          <label className="field">
            <span>字号</span>
            <input
              type="number"
              min={10}
              max={48}
              value={data.fontSize}
              onChange={(e) => patch({ fontSize: Number(e.target.value) || 14 })}
            />
          </label>
        </div>

        {!isFlow && (
          <>
            <MindWidthControl
              nodeId={node.id}
              width={typeof data.width === 'number' ? data.width : undefined}
              minWidth={
                levelMinWidth ||
                minMindNodeWidth({ data: { ...(node.data as Record<string, unknown>), level } })
              }
              level={level}
            />
            <div className="field">
              <span>内容对齐</span>
              <div className="segmented" role="group" aria-label="主题内容对齐方式">
                {(
                  [
                    ['left', '靠左'],
                    ['center', '居中'],
                    ['right', '靠右'],
                    ['justify', '两端'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={mindAlign === value ? 'active' : ''}
                    onClick={() => patch({ textAlign: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {typeof data.width !== 'number' && (
                <p className="panel-hint">自适应宽度下主题紧贴文字；设置「主题宽度」或文字换行后对齐效果更明显</p>
              )}
            </div>
            <MindBlocksPanel
              nodeId={node.id}
              blockCount={getMindBlocks(node.data as Record<string, unknown>).length}
            />
            <div className="panel-heading spaced">
              <span>分支搜索</span>
              {searchEnabled && <span className="panel-badge">已开启</span>}
            </div>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={searchEnabled}
                onChange={(e) => setMindSearchEnabled(node.id, e.target.checked)}
              />
              <span>为此主题添加搜索功能</span>
            </label>
            <div className="button-row">
              <button
                type="button"
                className="secondary-btn full-width"
                onClick={() => openSearch({ scopeId: node.id, includeChildren: true })}
                title="打开搜索栏，只在这个主题及其子主题中搜索"
              >
                <Search size={14} /> 搜索此分支
              </button>
            </div>
            <p className="panel-hint">
              {searchEnabled
                ? '主题左上角已显示搜索图标，点击只搜该分支；顶部搜索栏（Ctrl+F）的范围下拉也可选择此主题，并切换「仅当前主题 / 含子主题」。'
                : '添加后主题左上角会出现搜索图标，点击只搜索这个主题及其子主题，不影响其他分支；搜索不会移动到其他分支。'}
            </p>
          </>
        )}

        {isFlow && (
          <div className="field-row">
            <label className="field">
              <span>边框粗细</span>
              <input
                type="number"
                min={1}
                max={8}
                value={data.strokeWidth}
                onChange={(e) => patch({ strokeWidth: Number(e.target.value) || 2 })}
              />
            </label>
            <label className="field">
              <span>文字对齐</span>
              <select
                value={data.align}
                onChange={(e) => patch({ align: e.target.value as FlowNodeData['align'] })}
              >
                <option value="left">左对齐</option>
                <option value="center">居中</option>
                <option value="right">右对齐</option>
              </select>
            </label>
          </div>
        )}

        <div className="checkbox-row">
          {isFlow && (
            <>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={Boolean(data.dashed)}
                  onChange={(e) => patch({ dashed: e.target.checked })}
                />
                <span>虚线边框</span>
              </label>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={Boolean(data.bold)}
                  onChange={(e) => patch({ bold: e.target.checked })}
                />
                <span>文字加粗</span>
              </label>
            </>
          )}
        </div>

        {!isFlow && (
          <>
            <div className="panel-heading spaced">
              <span>子主题编号</span>
            </div>
            <div className="segmented">
              {MIND_NUMBER_FORMATS.map((f) => (
                <button
                  key={f.key}
                  disabled={!hasChildren}
                  title={`给直接子主题添加「${f.sample}」序号`}
                  onClick={() => numberMindChildren(node.id, f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="button-row">
              <button
                className="secondary-btn full-width"
                disabled={!hasChildren}
                onClick={() => numberMindChildren(node.id, null)}
                title="去掉直接子主题已有的序号前缀"
              >
                清除编号
              </button>
            </div>
            {!hasChildren && <p className="panel-hint">当前主题还没有子主题</p>}
          </>
        )}

        {!isFlow && (
          <div className="button-row">
            <button
              className="secondary-btn"
              onClick={() => addMindChild(node.id)}
              title="在选中主题下添加子主题 Tab"
            >
              <Plus size={14} /> 子主题
            </button>
            {level > 0 && (
              <button
                className="secondary-btn"
                onClick={() => addMindSibling(node.id)}
                title="在选中主题后添加同级主题 Enter"
              >
                同级主题
              </button>
            )}
          </div>
        )}

        <button className="danger-btn full-width" onClick={() => deleteNode(node.id)}>
          <Trash2 size={14} /> {isFlow ? '删除图形' : level === 0 ? '中心主题不可删除' : '删除主题及子节点'}
        </button>
      </div>
    )
  }

  const stroke = typeof edge?.style?.stroke === 'string' ? edge.style.stroke : '#64748b'
  const strokeWidth = typeof edge?.style?.strokeWidth === 'number' ? edge.style.strokeWidth : 2
  const dashed = edge?.style?.strokeDasharray != null
  const hasArrow = Boolean(edge?.markerEnd)

  return (
    <div className="panel-content">
      <div className="panel-heading">
        <span>连线样式</span>
      </div>

      <label className="field">
        <span>连线标签</span>
        <input
          type="text"
          value={typeof edge?.label === 'string' ? edge.label : ''}
          placeholder="例如：是 / 否"
          onChange={(e) => updateEdge(edge!.id, { label: e.target.value })}
        />
      </label>

      <label className="field">
        <span>连线类型</span>
        <select
          value={String(edge?.type || 'smoothstep')}
          onChange={(e) => updateEdge(edge!.id, { type: e.target.value })}
        >
          <option value="smoothstep">折线</option>
          <option value="bezier">曲线</option>
          <option value="straight">直线</option>
        </select>
      </label>

      <div className="field-row">
        <label className="field">
          <span>线条颜色</span>
          <input
            type="color"
            value={stroke}
            onChange={(e) =>
              updateEdge(edge!.id, {
                style: { ...edge!.style, stroke: e.target.value, strokeWidth },
                markerEnd: hasArrow
                  ? { type: MarkerType.ArrowClosed, color: e.target.value, width: 18, height: 18 }
                  : undefined,
              })
            }
          />
        </label>
        <label className="field">
          <span>线条粗细</span>
          <input
            type="number"
            min={1}
            max={8}
            value={strokeWidth}
            onChange={(e) =>
              updateEdge(edge!.id, {
                style: { ...edge!.style, stroke, strokeWidth: Number(e.target.value) || 2 },
              })
            }
          />
        </label>
      </div>

      <div className="field-row">
        <label className="field">
          <span>箭头</span>
          <select
            value={hasArrow ? 'arrow' : 'none'}
            onChange={(e) =>
              updateEdge(edge!.id, {
                markerEnd:
                  e.target.value === 'arrow'
                    ? { type: MarkerType.ArrowClosed, color: stroke, width: 18, height: 18 }
                    : undefined,
              })
            }
          >
            <option value="arrow">实心箭头</option>
            <option value="none">无箭头</option>
          </select>
        </label>
        <label className="field">
          <span>虚线</span>
          <select
            value={dashed ? 'dashed' : 'solid'}
            onChange={(e) =>
              updateEdge(edge!.id, {
                style: {
                  ...edge!.style,
                  stroke,
                  strokeWidth,
                  strokeDasharray: e.target.value === 'dashed' ? '6 4' : undefined,
                },
              })
            }
          >
            <option value="solid">实线</option>
            <option value="dashed">虚线</option>
          </select>
        </label>
      </div>

      <button className="danger-btn full-width" onClick={() => deleteEdge(edge!.id)}>
        <Trash2 size={14} /> 删除连线
      </button>
    </div>
  )
}
