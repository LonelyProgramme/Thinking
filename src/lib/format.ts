export function formatTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  const time = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `今天 ${time}`
  return `${d.getMonth() + 1}月${d.getDate()}日 ${time}`
}
