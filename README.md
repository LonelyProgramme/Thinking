# Thinking · 思维流程图

一个 ProcessOn 风格的纯前端在线绘图工具，同时支持**思维导图**与**流程图**。所有数据保存在浏览器本地（IndexedDB），无需后端与登录，离线也能用。

## 功能特性

### 思维导图
- 两种结构：左右对称 / 仅向右；5 套配色主题（经典蓝、清新绿、暖阳橙、极简灰、莓果紫）
- 主题样式：填充、边框、文字颜色、字号、内容对齐（默认靠左）
- **主题宽度按层级统一**：拖动主题边缘手柄或在右侧面板输入宽度，同层级所有主题一起使用该宽度；点「自适应」整层恢复随文字伸缩；新主题自动继承所在层级宽度
- 子主题编号：`1.`、`I.`、`·` 等多种格式，可一键清除
- 分支折叠 / 展开（折叠后的子树不参与布局，不占多余空间）
- 子主题共用主干的分支连线，行距按各主题实际高度排布

### 流程图
- ProcessOn 风格标准符号库（流程图 + 基础图形）
- 拖拽创建、连线、图形/连线属性面板
- 一键自动布局（dagre，支持上下左右四个方向）

### 富文本局部样式
- 双击节点进入编辑，选中部分文字后在选区上方弹出悬浮格式工具栏
- 支持字号、加粗、斜体、删除线、下划线，以及文字颜色：48 色板、`#hex` 输入、不透明度、彩虹取色器、「当前风格」主题色板、清除文字颜色 / 清除选中格式
- 快捷键：`Ctrl/⌘ + B / I / U` 切换样式，`Enter` 提交，`Shift + Enter` 换行，`Esc` 取消，`Tab` 提交
- 局部样式只作用于选中的文字，未选中部分仍继承节点整体样式

### 导入导出与文件管理
- **XMind 互通**：导入 `.xmind`（兼容 XMind Zen/2020+ 新版 JSON 与 XMind 8 旧版 XML，还原主题层级、配色、字号、折叠分支、自由主题与自定义宽度），也支持导出 `.xmind`
- 导出 PNG / SVG / JSON
- 26 套内置模板（带缩略图预览）
- 撤销 / 重做（最多 60 步）、自动保存、文件搜索、回收站

## 快速开始

```bash
npm install
npm run dev       # 开发预览，默认 http://localhost:5173
npm run build     # 类型检查 + 生产构建，产物输出到 dist/
npm run preview   # 预览构建产物
```

> 需要 Node.js 18+。项目为纯静态站点，`dist/` 可直接部署到任意静态服务器或 GitHub Pages。

## 技术栈

| 分类 | 选型 |
| --- | --- |
| 框架 | React 18 + TypeScript |
| 构建 | Vite 6 |
| 画布 | React Flow 12 (`@xyflow/react`) |
| 状态管理 | Zustand 5 |
| 本地存储 | IndexedDB (`idb`) |
| 布局 | d3-hierarchy（思维导图）、dagre（流程图） |
| 压缩 / 导出 | fflate（XMind 解压）、html-to-image（PNG/SVG） |
| 图标 | lucide-react |

## 目录结构

```
src/
├── components/          # 页面与组件
│   ├── HomePage.tsx         # 首页：我的文件 / 模板库 / 回收站
│   ├── EditorPage.tsx       # 编辑页：画布、工具栏、左右面板
│   ├── Toolbar.tsx          # 顶部工具栏（结构切换、导入导出等）
│   ├── MindPanel.tsx        # 思维导图配色 / 结构面板
│   ├── PropertiesPanel.tsx  # 右侧属性面板
│   ├── MindNodeView.tsx     # 思维导图主题节点
│   ├── FlowNodeView.tsx     # 流程图图形节点
│   ├── MindBranchEdge.tsx   # 思维导图共用主干分支连线
│   ├── InlineEditor.tsx     # 节点富文本内联编辑
│   ├── RichText.tsx         # 局部富文本渲染
│   ├── SelectionToolbar.tsx # 选中文字悬浮格式工具栏与调色板
│   └── ...
├── lib/                 # 纯逻辑
│   ├── layout.ts            # 思维导图 / 流程图布局算法
│   ├── mindSizing.ts        # 主题宽度测量与约束
│   ├── richText.ts / richTextDom.ts  # 富文本区间运算与 DOM 选区映射
│   ├── xmind.ts / xmindImport.ts     # XMind 导出 / 导入
│   ├── templates.ts         # 内置模板
│   ├── exporter.ts          # PNG / SVG / JSON 导出
│   └── db.ts                # IndexedDB 存取
├── store/editorStore.ts # 编辑器状态、撤销重做、节点操作
├── types.ts             # 类型定义
└── styles.css           # 全局样式
```

## 数据存储说明

文档、视图状态等全部保存在当前浏览器的 IndexedDB 中，不会上传到任何服务器；清除站点数据会一并清空本地文档，重要内容建议导出 JSON / XMind 备份。
