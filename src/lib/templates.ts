import { MarkerType, type Edge } from '@xyflow/react'
import type { AnyDiagramNode, DiagramType, FlowNodeType, MindNodeType, MindStructure, MindTheme, NodeShape } from '../types'
import { createFlowEdge, createFlowNode, createMindNode } from './factory'
import { layoutFlow, mindLayoutPipeline, type LayoutDirection } from './layout'
import { MIND_THEMES } from './mindTheme'
import { uid } from './id'

export type TemplateCategory =
  | '商务办公'
  | '项目管理'
  | '学习成长'
  | '软件研发'
  | '产品设计'
  | '生活规划'

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  '商务办公',
  '项目管理',
  '学习成长',
  '软件研发',
  '产品设计',
  '生活规划',
]

export interface TemplateDef {
  id: string
  name: string
  type: DiagramType
  category: TemplateCategory
  description: string
  accent: string
  build: () => {
    nodes: AnyDiagramNode[]
    edges: Edge[]
    theme?: MindTheme
    mindStructure?: MindStructure
  }
}

interface FlowItem {
  key: string
  label: string
  shape: NodeShape
  /** 可选自定义配色（便于模板做出区分度） */
  fill?: string
  stroke?: string
}

/** 模板里常用的节点配色 */
const C = {
  blue: { fill: '#e8f3ff', stroke: '#3b82f6' },
  indigo: { fill: '#eef2ff', stroke: '#6366f1' },
  green: { fill: '#ecfdf5', stroke: '#10b981' },
  amber: { fill: '#fff8e6', stroke: '#f59e0b' },
  purple: { fill: '#f5f3ff', stroke: '#8b5cf6' },
  rose: { fill: '#fff1f2', stroke: '#f43f5e' },
  sky: { fill: '#f0f9ff', stroke: '#0ea5e9' },
  slate: { fill: '#f8fafc', stroke: '#64748b' },
} as const

function buildFlow(
  items: FlowItem[],
  links: [string, string, string?][],
  direction: LayoutDirection = 'TB',
): { nodes: AnyDiagramNode[]; edges: Edge[] } {
  const map = new Map<string, FlowNodeType>()
  const nodes = items.map((it) => {
    const node = createFlowNode(it.shape, { x: 0, y: 0 }, it.label)
    if (it.fill) node.data.fill = it.fill
    if (it.stroke) node.data.stroke = it.stroke
    map.set(it.key, node)
    return node
  })
  const edges = links.map(([from, to, label]) => createFlowEdge(map.get(from)!.id, map.get(to)!.id, label || ''))
  return { nodes: layoutFlow(nodes, edges, direction), edges }
}

interface MindTree {
  label: string
  children?: MindTree[]
}

function buildMindTree(
  rootLabel: string,
  children: MindTree[],
  theme: MindTheme,
  structure: MindStructure,
): { nodes: AnyDiagramNode[]; edges: Edge[] } {
  const root = createMindNode(rootLabel, 0, theme)
  const nodes: AnyDiagramNode[] = [root]
  const edges: Edge[] = []
  const edgeStyle = MIND_THEMES[theme].edge

  const walk = (parent: MindNodeType, items: MindTree[], level: number) => {
    for (const item of items) {
      const child = createMindNode(item.label, level, theme)
      nodes.push(child)
      edges.push({
        id: uid('e'),
        source: parent.id,
        target: child.id,
        type: 'smoothstep',
        style: { stroke: edgeStyle, strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color: edgeStyle, width: 16, height: 16 },
      })
      if (item.children?.length) walk(child, item.children, level + 1)
    }
  }
  walk(root, children, 1)

  const result = mindLayoutPipeline(nodes, edges, structure)
  return { nodes: result.nodes, edges: result.edges }
}

const mind = (
  rootLabel: string,
  children: MindTree[],
  theme: MindTheme,
  structure: MindStructure = 'right',
) => () => ({
  ...buildMindTree(rootLabel, children, theme, structure),
  theme,
  mindStructure: structure,
})

export const TEMPLATES: TemplateDef[] = [
  // ==================== 流程图 ====================
  {
    id: 'tpl-leave',
    name: '请假审批流程',
    type: 'flow',
    category: '商务办公',
    description: '提交申请 → 主管审批 → 通过/驳回',
    accent: '#4f6ef7',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.blue },
          { key: 'submit', label: '提交请假申请', shape: 'process' },
          { key: 'review', label: '主管审批', shape: 'decision', ...C.amber },
          { key: 'approve', label: '人事备案', shape: 'process', ...C.green },
          { key: 'reject', label: '驳回修改', shape: 'process', ...C.rose },
          { key: 'end', label: '结束', shape: 'terminator', ...C.blue },
        ],
        [
          ['start', 'submit'],
          ['submit', 'review'],
          ['review', 'approve', '通过'],
          ['approve', 'end'],
          ['review', 'reject', '驳回'],
          ['reject', 'submit'],
        ],
      ),
  },
  {
    id: 'tpl-login',
    name: '用户登录流程',
    type: 'flow',
    category: '软件研发',
    description: '输入账号 → 校验 → 成功/失败',
    accent: '#10b981',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.green },
          { key: 'input', label: '输入账号密码', shape: 'data', ...C.sky },
          { key: 'check', label: '账号密码正确？', shape: 'decision', ...C.amber },
          { key: 'ok', label: '登录成功', shape: 'process', ...C.green },
          { key: 'fail', label: '提示错误信息', shape: 'process', ...C.rose },
          { key: 'end', label: '结束', shape: 'terminator', ...C.green },
        ],
        [
          ['start', 'input'],
          ['input', 'check'],
          ['check', 'ok', '是'],
          ['ok', 'end'],
          ['check', 'fail', '否'],
          ['fail', 'input', '重新输入'],
        ],
      ),
  },
  {
    id: 'tpl-order',
    name: '订单处理流程',
    type: 'flow',
    category: '商务办公',
    description: '下单 → 支付判断 → 发货/取消',
    accent: '#f59e0b',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.amber },
          { key: 'order', label: '用户下单', shape: 'process', ...C.blue },
          { key: 'pay', label: '支付成功？', shape: 'decision', ...C.amber },
          { key: 'ship', label: '仓库发货', shape: 'process', ...C.indigo },
          { key: 'receive', label: '确认收货', shape: 'process', ...C.green },
          { key: 'cancel', label: '取消订单', shape: 'process', ...C.rose },
          { key: 'end', label: '结束', shape: 'terminator', ...C.amber },
        ],
        [
          ['start', 'order'],
          ['order', 'pay'],
          ['pay', 'ship', '是'],
          ['ship', 'receive'],
          ['receive', 'end'],
          ['pay', 'cancel', '否'],
          ['cancel', 'end'],
        ],
      ),
  },
  {
    id: 'tpl-base-flow',
    name: '基础流程模板',
    type: 'flow',
    category: '商务办公',
    description: '开始 → 步骤 → 判断 → 结束的通用骨架',
    accent: '#4f6ef7',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.blue },
          { key: 'step1', label: '步骤一', shape: 'process' },
          { key: 'step2', label: '步骤二', shape: 'process', ...C.indigo },
          { key: 'check', label: '是否满足条件？', shape: 'decision', ...C.amber },
          { key: 'step3', label: '步骤三', shape: 'process', ...C.purple },
          { key: 'end', label: '结束', shape: 'terminator', ...C.blue },
        ],
        [
          ['start', 'step1'],
          ['step1', 'step2'],
          ['step2', 'check'],
          ['check', 'step3', '是'],
          ['step3', 'end'],
          ['check', 'step1', '否'],
        ],
      ),
  },
  {
    id: 'tpl-expense',
    name: '报销审批流程',
    type: 'flow',
    category: '商务办公',
    description: '发票校验 → 分级审批 → 财务付款',
    accent: '#6366f1',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.blue },
          { key: 'fill', label: '填写报销单', shape: 'process', ...C.blue },
          { key: 'invoice', label: '发票齐全？', shape: 'decision', ...C.amber },
          { key: 'revise', label: '补充修改', shape: 'process', ...C.rose },
          { key: 'manager', label: '部门经理审批', shape: 'process', ...C.indigo },
          { key: 'amount', label: '金额超 5000？', shape: 'decision', ...C.amber },
          { key: 'gm', label: '总经理审批', shape: 'process', ...C.purple },
          { key: 'pay', label: '财务付款', shape: 'process', ...C.green },
          { key: 'archive', label: '凭证归档', shape: 'data', ...C.sky },
          { key: 'end', label: '结束', shape: 'terminator', ...C.blue },
        ],
        [
          ['start', 'fill'],
          ['fill', 'invoice'],
          ['invoice', 'manager', '是'],
          ['invoice', 'revise', '否'],
          ['revise', 'fill'],
          ['manager', 'amount'],
          ['amount', 'gm', '是'],
          ['amount', 'pay', '否'],
          ['gm', 'pay'],
          ['pay', 'archive'],
          ['archive', 'end'],
        ],
      ),
  },
  {
    id: 'tpl-onboard',
    name: '新员工入职流程',
    type: 'flow',
    category: '商务办公',
    description: 'Offer → 报到签约 → 培训考核 → 转正',
    accent: '#059669',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.green },
          { key: 'offer', label: '发放 Offer', shape: 'document', ...C.purple },
          { key: 'accept', label: '接受 Offer？', shape: 'decision', ...C.amber },
          { key: 'decline', label: '候选人放弃', shape: 'process', ...C.slate },
          { key: 'report', label: '入职报到', shape: 'process', ...C.blue },
          { key: 'contract', label: '签订劳动合同', shape: 'document', ...C.purple },
          { key: 'account', label: 'IT 开通账号', shape: 'process', ...C.indigo },
          { key: 'train', label: '岗前培训', shape: 'process', ...C.sky },
          { key: 'trial', label: '试用期考核', shape: 'process', ...C.blue },
          { key: 'pass', label: '考核通过？', shape: 'decision', ...C.amber },
          { key: 'regular', label: '正式转正', shape: 'process', ...C.green },
          { key: 'extend', label: '延长试用期', shape: 'process', ...C.rose },
          { key: 'end', label: '结束', shape: 'terminator', ...C.green },
        ],
        [
          ['start', 'offer'],
          ['offer', 'accept'],
          ['accept', 'report', '是'],
          ['accept', 'decline', '否'],
          ['decline', 'end'],
          ['report', 'contract'],
          ['contract', 'account'],
          ['account', 'train'],
          ['train', 'trial'],
          ['trial', 'pass'],
          ['pass', 'regular', '通过'],
          ['pass', 'extend', '未通过'],
          ['extend', 'train'],
          ['regular', 'end'],
        ],
      ),
  },
  {
    id: 'tpl-complaint',
    name: '客户投诉处理流程',
    type: 'flow',
    category: '商务办公',
    description: '登记分类 → 分派处理 → 回访闭环',
    accent: '#f43f5e',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.rose },
          { key: 'receive', label: '接收投诉', shape: 'data', ...C.sky },
          { key: 'register', label: '登记并分类', shape: 'process', ...C.blue },
          { key: 'judge', label: '投诉类型？', shape: 'decision', ...C.amber },
          { key: 'cs', label: '客服解释安抚', shape: 'process', ...C.green },
          { key: 'tech', label: '技术排查处理', shape: 'process', ...C.indigo },
          { key: 'refund', label: '财务退款处理', shape: 'process', ...C.purple },
          { key: 'reply', label: '回复处理结果', shape: 'process', ...C.blue },
          { key: 'follow', label: '回访确认', shape: 'process', ...C.sky },
          { key: 'satisfied', label: '客户满意？', shape: 'decision', ...C.amber },
          { key: 'escalate', label: '升级主管处理', shape: 'process', ...C.rose },
          { key: 'end', label: '结束', shape: 'terminator', ...C.rose },
        ],
        [
          ['start', 'receive'],
          ['receive', 'register'],
          ['register', 'judge'],
          ['judge', 'cs', '服务问题'],
          ['judge', 'tech', '产品问题'],
          ['judge', 'refund', '费用问题'],
          ['cs', 'reply'],
          ['tech', 'reply'],
          ['refund', 'reply'],
          ['reply', 'follow'],
          ['follow', 'satisfied'],
          ['satisfied', 'end', '是'],
          ['satisfied', 'escalate', '否'],
          ['escalate', 'end'],
        ],
      ),
  },
  {
    id: 'tpl-recruit',
    name: '招聘面试流程',
    type: 'flow',
    category: '商务办公',
    description: '筛选 → 初试复试 → Offer → 入职',
    accent: '#0ea5e9',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.sky },
          { key: 'post', label: '发布职位', shape: 'process', ...C.blue },
          { key: 'screen', label: '简历筛选', shape: 'process', ...C.sky },
          { key: 'ok', label: '符合条件？', shape: 'decision', ...C.amber },
          { key: 'reject', label: '婉拒并反馈', shape: 'process', ...C.slate },
          { key: 'first', label: '初试', shape: 'process', ...C.indigo },
          { key: 'second', label: '复试', shape: 'process', ...C.indigo },
          { key: 'pass', label: '综合评估通过？', shape: 'decision', ...C.amber },
          { key: 'talent', label: '纳入人才库', shape: 'data', ...C.slate },
          { key: 'bg', label: '背景调查', shape: 'process', ...C.purple },
          { key: 'offer', label: '发放录用通知', shape: 'document', ...C.green },
          { key: 'onboard', label: '办理入职', shape: 'process', ...C.green },
          { key: 'end', label: '结束', shape: 'terminator', ...C.sky },
        ],
        [
          ['start', 'post'],
          ['post', 'screen'],
          ['screen', 'ok'],
          ['ok', 'first', '是'],
          ['ok', 'reject', '否'],
          ['reject', 'end'],
          ['first', 'second'],
          ['second', 'pass'],
          ['pass', 'bg', '是'],
          ['pass', 'talent', '否'],
          ['talent', 'end'],
          ['bg', 'offer'],
          ['offer', 'onboard'],
          ['onboard', 'end'],
        ],
      ),
  },
  {
    id: 'tpl-risk',
    name: '项目风险管理流程',
    type: 'flow',
    category: '项目管理',
    description: '识别风险 → 评估等级 → 应对与复盘',
    accent: '#8b5cf6',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.purple },
          { key: 'identify', label: '识别风险', shape: 'process', ...C.blue },
          { key: 'assess', label: '评估风险等级', shape: 'process', ...C.indigo },
          { key: 'high', label: '是否高风险？', shape: 'decision', ...C.amber },
          { key: 'planA', label: '制定专项应对方案', shape: 'document', ...C.rose },
          { key: 'planB', label: '常规预案与监控', shape: 'process', ...C.sky },
          { key: 'track', label: '跟踪复盘', shape: 'process', ...C.sky },
          { key: 'closed', label: '风险已关闭？', shape: 'decision', ...C.amber },
          { key: 'end', label: '结束', shape: 'terminator', ...C.purple },
        ],
        [
          ['start', 'identify'],
          ['identify', 'assess'],
          ['assess', 'high'],
          ['high', 'planA', '是'],
          ['high', 'planB', '否'],
          ['planA', 'track'],
          ['planB', 'track'],
          ['track', 'closed'],
          ['closed', 'end', '是'],
          ['closed', 'track', '否'],
        ],
      ),
  },
  {
    id: 'tpl-release',
    name: '产品发布流程',
    type: 'flow',
    category: '产品设计',
    description: '需求评审 → 开发测试 → 灰度发布',
    accent: '#6366f1',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.indigo },
          { key: 'collect', label: '需求收集', shape: 'data', ...C.sky },
          { key: 'review', label: '需求评审', shape: 'process', ...C.blue },
          { key: 'design', label: '方案设计', shape: 'document', ...C.purple },
          { key: 'develop', label: '开发实现', shape: 'process', ...C.indigo },
          { key: 'test', label: '测试验证', shape: 'process', ...C.sky },
          { key: 'quality', label: '质量达标？', shape: 'decision', ...C.amber },
          { key: 'fix', label: '缺陷修复', shape: 'process', ...C.rose },
          { key: 'gray', label: '灰度发布', shape: 'process', ...C.green },
          { key: 'monitor', label: '数据监控', shape: 'process', ...C.blue },
          { key: 'anomaly', label: '指标异常？', shape: 'decision', ...C.amber },
          { key: 'rollback', label: '版本回滚', shape: 'process', ...C.rose },
          { key: 'full', label: '全量上线', shape: 'process', ...C.green },
          { key: 'end', label: '结束', shape: 'terminator', ...C.indigo },
        ],
        [
          ['start', 'collect'],
          ['collect', 'review'],
          ['review', 'design'],
          ['design', 'develop'],
          ['develop', 'test'],
          ['test', 'quality'],
          ['quality', 'gray', '是'],
          ['quality', 'fix', '否'],
          ['fix', 'test'],
          ['gray', 'monitor'],
          ['monitor', 'anomaly'],
          ['anomaly', 'rollback', '是'],
          ['rollback', 'fix'],
          ['anomaly', 'full', '否'],
          ['full', 'end'],
        ],
      ),
  },
  {
    id: 'tpl-content-review',
    name: '内容审核流程',
    type: 'flow',
    category: '产品设计',
    description: '机审 → 人工复审 → 发布/驳回',
    accent: '#0ea5e9',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.sky },
          { key: 'submit', label: '用户投稿', shape: 'data', ...C.blue },
          { key: 'auto', label: '机器初审', shape: 'process', ...C.indigo },
          { key: 'autoOk', label: '初审结果？', shape: 'decision', ...C.amber },
          { key: 'manual', label: '人工复审', shape: 'process', ...C.purple },
          { key: 'manualOk', label: '复审通过？', shape: 'decision', ...C.amber },
          { key: 'publish', label: '发布内容', shape: 'process', ...C.green },
          { key: 'reject', label: '驳回并通知', shape: 'process', ...C.rose },
          { key: 'block', label: '违规封禁', shape: 'process', ...C.slate },
          { key: 'end', label: '结束', shape: 'terminator', ...C.sky },
        ],
        [
          ['start', 'submit'],
          ['submit', 'auto'],
          ['auto', 'autoOk'],
          ['autoOk', 'publish', '通过'],
          ['autoOk', 'manual', '疑似'],
          ['autoOk', 'reject', '违规'],
          ['manual', 'manualOk'],
          ['manualOk', 'publish', '是'],
          ['manualOk', 'reject', '否'],
          ['manualOk', 'block', '严重违规'],
          ['publish', 'end'],
          ['reject', 'end'],
          ['block', 'end'],
        ],
      ),
  },
  {
    id: 'tpl-dev-flow',
    name: '软件研发流程',
    type: 'flow',
    category: '软件研发',
    description: '需求 → 设计 → 编码评审 → 测试上线',
    accent: '#4f46e5',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.indigo },
          { key: 'require', label: '需求分析', shape: 'process', ...C.blue },
          { key: 'plan', label: '方案设计', shape: 'document', ...C.purple },
          { key: 'code', label: '编码实现', shape: 'process', ...C.indigo },
          { key: 'cr', label: '代码评审', shape: 'process', ...C.sky },
          { key: 'crOk', label: '评审通过？', shape: 'decision', ...C.amber },
          { key: 'test', label: '测试验证', shape: 'process', ...C.sky },
          { key: 'testOk', label: '测试通过？', shape: 'decision', ...C.amber },
          { key: 'fix', label: '修复缺陷', shape: 'process', ...C.rose },
          { key: 'deploy', label: '部署上线', shape: 'process', ...C.green },
          { key: 'monitor', label: '线上监控', shape: 'process', ...C.blue },
          { key: 'end', label: '结束', shape: 'terminator', ...C.indigo },
        ],
        [
          ['start', 'require'],
          ['require', 'plan'],
          ['plan', 'code'],
          ['code', 'cr'],
          ['cr', 'crOk'],
          ['crOk', 'test', '是'],
          ['crOk', 'code', '否'],
          ['test', 'testOk'],
          ['testOk', 'deploy', '是'],
          ['testOk', 'fix', '否'],
          ['fix', 'code'],
          ['deploy', 'monitor'],
          ['monitor', 'end'],
        ],
      ),
  },

  {
    id: 'tpl-incident',
    name: '线上故障处理流程',
    type: 'flow',
    category: '软件研发',
    description: '告警定级 → 应急恢复 → 验证 → 复盘',
    accent: '#f43f5e',
    build: () =>
      buildFlow(
        [
          { key: 'start', label: '开始', shape: 'terminator', ...C.rose },
          { key: 'alert', label: '监控告警', shape: 'data', ...C.sky },
          { key: 'grade', label: '故障定级', shape: 'process', ...C.indigo },
          { key: 'judge', label: '故障类型？', shape: 'decision', ...C.amber },
          { key: 'rollback', label: '回滚版本', shape: 'process', ...C.rose },
          { key: 'scale', label: '扩容降级', shape: 'process', ...C.purple },
          { key: 'fix', label: '紧急修复', shape: 'process', ...C.blue },
          { key: 'verify', label: '服务恢复？', shape: 'decision', ...C.amber },
          { key: 'reopen', label: '继续排查', shape: 'process', ...C.slate },
          { key: 'recover', label: '恢复服务', shape: 'process', ...C.green },
          { key: 'review', label: '故障复盘', shape: 'document', ...C.slate },
          { key: 'end', label: '结束', shape: 'terminator', ...C.rose },
        ],
        [
          ['start', 'alert'],
          ['alert', 'grade'],
          ['grade', 'judge'],
          ['judge', 'rollback', '发布问题'],
          ['judge', 'scale', '流量过载'],
          ['judge', 'fix', '代码缺陷'],
          ['rollback', 'verify'],
          ['scale', 'verify'],
          ['fix', 'verify'],
          ['verify', 'recover', '是'],
          ['verify', 'reopen', '否'],
          ['reopen', 'fix'],
          ['recover', 'review'],
          ['review', 'end'],
        ],
      ),
  },

  // ==================== 思维导图 ====================
  {
    id: 'tpl-project',
    name: '项目规划',
    type: 'mind',
    category: '项目管理',
    description: '目标、里程碑、分工、风险与预算',
    accent: '#4f46e5',
    build: mind(
      '项目规划',
      [
        {
          label: '项目目标',
          children: [{ label: '明确核心价值' }, { label: '设定可量化指标' }],
        },
        {
          label: '关键里程碑',
          children: [{ label: '需求评审' }, { label: '开发完成' }, { label: '上线发布' }],
        },
        {
          label: '团队分工',
          children: [{ label: '产品' }, { label: '设计' }, { label: '研发' }, { label: '测试' }],
        },
        {
          label: '风险与应对',
          children: [{ label: '进度风险' }, { label: '技术风险' }],
        },
        {
          label: '预算管理',
          children: [{ label: '人力成本' }, { label: '工具采购' }],
        },
      ],
      'classic',
      'both',
    ),
  },
  {
    id: 'tpl-reading',
    name: '读书笔记',
    type: 'mind',
    category: '学习成长',
    description: '核心观点、摘录、思考与行动',
    accent: '#059669',
    build: mind(
      '读书笔记',
      [
        {
          label: '核心观点',
          children: [{ label: '观点一' }, { label: '观点二' }, { label: '观点三' }],
        },
        {
          label: '精彩摘录',
          children: [{ label: '摘录一' }, { label: '摘录二' }],
        },
        {
          label: '个人思考',
          children: [{ label: '启发' }, { label: '疑问' }],
        },
        {
          label: '行动清单',
          children: [{ label: '本周实践' }, { label: '长期习惯' }],
        },
      ],
      'fresh',
      'right',
    ),
  },
  {
    id: 'tpl-swot',
    name: 'SWOT 分析',
    type: 'mind',
    category: '商务办公',
    description: '优势、劣势、机会、威胁',
    accent: '#ea580c',
    build: mind(
      'SWOT 分析',
      [
        {
          label: '优势 S',
          children: [{ label: '核心能力' }, { label: '资源优势' }],
        },
        {
          label: '劣势 W',
          children: [{ label: '能力短板' }, { label: '资源不足' }],
        },
        {
          label: '机会 O',
          children: [{ label: '市场趋势' }, { label: '政策红利' }],
        },
        {
          label: '威胁 T',
          children: [{ label: '竞争加剧' }, { label: '替代风险' }],
        },
      ],
      'warm',
      'both',
    ),
  },
  {
    id: 'tpl-mind-meeting',
    name: '会议纪要',
    type: 'mind',
    category: '商务办公',
    description: '会议信息、讨论要点、行动项与跟进',
    accent: '#4f6ef7',
    build: mind(
      '会议纪要',
      [
        {
          label: '会议信息',
          children: [{ label: '时间地点' }, { label: '参会人员' }, { label: '会议议题' }],
        },
        {
          label: '讨论要点',
          children: [{ label: '要点一' }, { label: '要点二' }, { label: '要点三' }],
        },
        {
          label: '行动项',
          children: [{ label: '任务一 · 负责人' }, { label: '任务二 · 截止时间' }],
        },
        {
          label: '待跟进',
          children: [{ label: '待确认事项' }, { label: '下次会议安排' }],
        },
      ],
      'classic',
      'right',
    ),
  },
  {
    id: 'tpl-mind-plan',
    name: '学习计划',
    type: 'mind',
    category: '学习成长',
    description: '目标、时间安排、学习资源与检验',
    accent: '#10b981',
    build: mind(
      '学习计划',
      [
        {
          label: '学习目标',
          children: [{ label: '阶段目标' }, { label: '长期目标' }],
        },
        {
          label: '时间安排',
          children: [{ label: '每日学习' }, { label: '每周复盘' }],
        },
        {
          label: '学习资源',
          children: [{ label: '书籍' }, { label: '课程' }, { label: '实践项目' }],
        },
        {
          label: '复习与检验',
          children: [{ label: '笔记整理' }, { label: '阶段自测' }, { label: '成果输出' }],
        },
      ],
      'fresh',
      'right',
    ),
  },
  {
    id: 'tpl-mind-thesis',
    name: '毕业论文框架',
    type: 'mind',
    category: '学习成长',
    description: '选题背景、文献综述、研究方法与提纲',
    accent: '#6366f1',
    build: mind(
      '毕业论文框架',
      [
        {
          label: '选题背景',
          children: [{ label: '研究背景' }, { label: '研究问题' }, { label: '研究意义' }],
        },
        {
          label: '文献综述',
          children: [{ label: '理论基础' }, { label: '国内外现状' }],
        },
        {
          label: '研究方法',
          children: [{ label: '文献研究' }, { label: '调查问卷' }, { label: '案例分析' }],
        },
        {
          label: '论文提纲',
          children: [{ label: '绪论' }, { label: '理论框架' }, { label: '实证分析' }, { label: '结论建议' }],
        },
        {
          label: '进度安排',
          children: [{ label: '开题' }, { label: '初稿' }, { label: '修改' }, { label: '答辩' }],
        },
      ],
      'classic',
      'right',
    ),
  },
  {
    id: 'tpl-mind-product',
    name: '产品需求分析',
    type: 'mind',
    category: '产品设计',
    description: '用户、场景、痛点、功能与竞品分析',
    accent: '#0ea5e9',
    build: mind(
      '产品需求分析',
      [
        {
          label: '目标用户',
          children: [{ label: '核心用户' }, { label: '潜在用户' }],
        },
        {
          label: '使用场景',
          children: [{ label: '高频场景' }, { label: '低频场景' }],
        },
        {
          label: '核心痛点',
          children: [{ label: '效率问题' }, { label: '成本问题' }],
        },
        {
          label: '功能规划',
          children: [{ label: '核心功能' }, { label: '增值功能' }, { label: '优先级排序' }],
        },
        {
          label: '竞品分析',
          children: [{ label: '竞品 A' }, { label: '竞品 B' }, { label: '差异化机会' }],
        },
        {
          label: '成功指标',
          children: [{ label: '留存率' }, { label: '转化率' }],
        },
      ],
      'classic',
      'both',
    ),
  },
  {
    id: 'tpl-mind-competitor',
    name: '竞品分析',
    type: 'mind',
    category: '产品设计',
    description: '功能、价格、优劣势与机会点',
    accent: '#8b5cf6',
    build: mind(
      '竞品分析',
      [
        {
          label: '竞品选择',
          children: [{ label: '直接竞品' }, { label: '间接竞品' }, { label: '标杆产品' }],
        },
        {
          label: '功能对比',
          children: [{ label: '核心功能' }, { label: '特色功能' }, { label: '体验细节' }],
        },
        {
          label: '价格策略',
          children: [{ label: '定价模式' }, { label: '优惠策略' }],
        },
        {
          label: '优劣势',
          children: [{ label: '竞品优势' }, { label: '竞品短板' }],
        },
        {
          label: '机会点',
          children: [{ label: '差异化方向' }, { label: '功能空白' }],
        },
      ],
      'berry',
      'right',
    ),
  },
  {
    id: 'tpl-mind-marketing',
    name: '营销活动策划',
    type: 'mind',
    category: '商务办公',
    description: '目标、人群、创意、渠道与预算',
    accent: '#ea580c',
    build: mind(
      '营销活动策划',
      [
        {
          label: '活动目标',
          children: [{ label: '拉新' }, { label: '转化' }, { label: '品牌曝光' }],
        },
        {
          label: '目标人群',
          children: [{ label: '核心用户' }, { label: '潜在用户' }],
        },
        {
          label: '核心创意',
          children: [{ label: '活动主题' }, { label: '玩法设计' }],
        },
        {
          label: '渠道投放',
          children: [{ label: '线上渠道' }, { label: '线下渠道' }],
        },
        {
          label: '预算与排期',
          children: [{ label: '预算分配' }, { label: '时间节点' }],
        },
        {
          label: '效果评估',
          children: [{ label: '参与数据' }, { label: '转化数据' }],
        },
      ],
      'warm',
      'right',
    ),
  },
  {
    id: 'tpl-mind-retro',
    name: '项目复盘',
    type: 'mind',
    category: '项目管理',
    description: '目标回顾、结果评估、原因与改进',
    accent: '#a21caf',
    build: mind(
      '项目复盘',
      [
        {
          label: '目标回顾',
          children: [{ label: '预期目标' }, { label: '关键结果' }],
        },
        {
          label: '结果评估',
          children: [{ label: '亮点' }, { label: '不足' }],
        },
        {
          label: '原因分析',
          children: [{ label: '成功因素' }, { label: '失败原因' }],
        },
        {
          label: '经验沉淀',
          children: [{ label: '可复用方法' }, { label: '风险清单' }],
        },
        {
          label: '改进行动',
          children: [{ label: '待优化事项' }, { label: '负责人与期限' }],
        },
      ],
      'berry',
      'both',
    ),
  },
  {
    id: 'tpl-mind-annual',
    name: '年度计划',
    type: 'mind',
    category: '生活规划',
    description: '职业、学习、健康、财务与人际',
    accent: '#ea580c',
    build: mind(
      '年度计划',
      [
        {
          label: '职业发展',
          children: [{ label: '晋升目标' }, { label: '技能提升' }],
        },
        {
          label: '学习成长',
          children: [{ label: '阅读计划' }, { label: '课程学习' }],
        },
        {
          label: '健康管理',
          children: [{ label: '运动习惯' }, { label: '规律作息' }],
        },
        {
          label: '财务规划',
          children: [{ label: '储蓄目标' }, { label: '理性消费' }],
        },
        {
          label: '人际关系',
          children: [{ label: '陪伴家人' }, { label: '拓展社交' }],
        },
      ],
      'warm',
      'both',
    ),
  },
  {
    id: 'tpl-mind-travel',
    name: '旅行计划',
    type: 'mind',
    category: '生活规划',
    description: '行程、交通住宿、预算与行李清单',
    accent: '#059669',
    build: mind(
      '旅行计划',
      [
        {
          label: '目的地',
          children: [{ label: '城市与景点' }, { label: '特色体验' }],
        },
        {
          label: '行程安排',
          children: [{ label: '每日路线' }, { label: '交通方式' }],
        },
        {
          label: '交通住宿',
          children: [{ label: '机票火车' }, { label: '酒店民宿' }],
        },
        {
          label: '预算费用',
          children: [{ label: '交通' }, { label: '住宿' }, { label: '餐饮' }, { label: '门票' }],
        },
        {
          label: '行李清单',
          children: [{ label: '证件' }, { label: '衣物' }, { label: '电子设备' }],
        },
        {
          label: '注意事项',
          children: [{ label: '天气' }, { label: '安全' }, { label: '当地习俗' }],
        },
      ],
      'fresh',
      'right',
    ),
  },
  {
    id: 'tpl-mind-quadrant',
    name: '时间管理四象限',
    type: 'mind',
    category: '生活规划',
    description: '重要紧急四象限任务划分',
    accent: '#4f46e5',
    build: mind(
      '时间管理四象限',
      [
        {
          label: '重要且紧急',
          children: [{ label: '危机处理' }, { label: '临近截止' }],
        },
        {
          label: '重要不紧急',
          children: [{ label: '长期规划' }, { label: '能力提升' }],
        },
        {
          label: '紧急不重要',
          children: [{ label: '临时会议' }, { label: '他人请求' }],
        },
        {
          label: '不紧急不重要',
          children: [{ label: '无意义刷屏' }, { label: '无效社交' }],
        },
      ],
      'classic',
      'both',
    ),
  },
]
