export function formatCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0'
  if (value >= 100_000_000) {
    const formatted = (value / 100_000_000).toFixed(1)
    return `${formatted.endsWith('.0') ? formatted.slice(0, -2) : formatted}亿`
  }
  if (value >= 10_000) {
    const formatted = (value / 10_000).toFixed(1)
    return `${formatted.endsWith('.0') ? formatted.slice(0, -2) : formatted}万`
  }
  return String(Math.floor(value))
}

export function formatDuration(totalSecs: number): string {
  const secs = Math.max(0, Math.floor(totalSecs || 0))
  const hours = Math.floor(secs / 3600)
  const minutes = Math.floor((secs % 3600) / 60)
  const seconds = secs % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`
  }
  return `${pad(minutes)}:${pad(seconds)}`
}

export function formatRelativeTime(unixSecs: number): string {
  if (!Number.isFinite(unixSecs) || unixSecs <= 0) return ''
  const nowSecs = Math.floor(Date.now() / 1000)
  const diff = nowSecs - unixSecs
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`
  if (diff < 86_400) return `${Math.floor(diff / 3600)}小时前`
  if (diff < 86_400 * 7) return `${Math.floor(diff / 86_400)}天前`

  const date = new Date(unixSecs * 1000)
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const nowYear = new Date().getFullYear()
  if (year === nowYear) {
    return `${month}-${day}`
  }
  return `${year}-${month}-${day}`
}
