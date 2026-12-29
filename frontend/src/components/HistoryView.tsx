import { useState } from 'react'
import { Clock, Film, Trash2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatDuration, formatRelativeTime } from '@/lib/format'
import type { HistoryItem } from '@/lib/library'
import { loadVideoProgress } from '@/lib/progress'

interface HistoryViewProps {
  items: HistoryItem[]
  onOpenVideo: (bvid: string, page?: number) => void
  onSelectAuthor: (mid: number) => void
  onRemoveItem: (bvid: string) => void
  onClearAll: () => void
}

export function HistoryView({
  items,
  onOpenVideo,
  onSelectAuthor,
  onRemoveItem,
  onClearAll,
}: HistoryViewProps) {
  const [confirmClear, setConfirmClear] = useState(false)

  return (
    <main className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            历史记录
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            保存在当前浏览器本地 · 共 {items.length} 条记录
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <Button
                  id="btn-history-confirm-clear"
                  type="button"
                  size="sm"
                  variant="outline"
                  className="border-destructive/40 text-destructive hover:bg-destructive/10"
                  onClick={() => {
                    onClearAll()
                    setConfirmClear(false)
                  }}
                >
                  确认清空
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmClear(false)}
                >
                  取消
                </Button>
              </>
            ) : (
              <Button
                id="btn-history-clear"
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空历史
              </Button>
            )}
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 p-12 text-center">
          <Clock className="h-8 w-8 text-muted-foreground/45" />
          <div className="text-sm font-medium text-foreground">暂无浏览历史</div>
          <p className="text-xs text-muted-foreground">
            打开任意视频播放页后，将自动在这里记录观看进度与分 P。
          </p>
        </Card>
      ) : (
        <div id="history-list" className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {items.map((item) => {
            const saved = item.partCid > 0 ? loadVideoProgress(item.bvid, item.partCid) : null
            const progressPct =
              saved && saved.duration > 0
                ? Math.min(100, Math.max(0, (saved.time / saved.duration) * 100))
                : 0

            return (
              <Card
                key={item.bvid}
                className="group flex gap-3 p-2.5 transition-colors hover:border-primary/40"
              >
                <button
                  type="button"
                  onClick={() => onOpenVideo(item.bvid, item.partPage)}
                  className="relative aspect-video w-36 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-muted sm:w-44"
                >
                  {item.cover ? (
                    <img
                      src={item.cover}
                      alt={item.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
                      <Film className="h-5 w-5" />
                    </div>
                  )}
                  {item.duration_secs > 0 && (
                    <span className="absolute right-1.5 bottom-1.5 rounded bg-black/72 px-1.5 py-0.5 font-mono text-[10px] leading-none text-white tabular-nums">
                      {formatDuration(item.duration_secs)}
                    </span>
                  )}
                  {progressPct > 0 && (
                    <span className="absolute inset-x-0 bottom-0 h-1 bg-black/45">
                      <span
                        className="block h-full bg-teal-400"
                        style={{ width: `${progressPct}%` }}
                      />
                    </span>
                  )}
                </button>

                <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenVideo(item.bvid, item.partPage)}
                      className="line-clamp-2 cursor-pointer text-left text-sm leading-snug font-medium text-foreground transition-colors hover:text-primary"
                    >
                      {item.title}
                    </button>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <button
                        type="button"
                        disabled={item.author_mid <= 0}
                        onClick={() => onSelectAuthor(item.author_mid)}
                        className={item.author_mid > 0 ? 'cursor-pointer hover:text-primary truncate' : 'truncate'}
                      >
                        {item.author_name || '未知 UP 主'}
                      </button>
                      {item.partPage > 1 && (
                        <Badge variant="outline" className="px-1.5 py-0 font-mono text-[10px]">
                          P{item.partPage}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground tabular-nums">
                    <span className="truncate">
                      {formatRelativeTime(Math.floor(item.watchedAt / 1000))}观看
                      {saved ? ` · 看到 ${formatDuration(saved.time)}` : ''}
                    </span>
                    <button
                      type="button"
                      aria-label={`移除 ${item.title}`}
                      onClick={() => onRemoveItem(item.bvid)}
                      className="shrink-0 cursor-pointer rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </main>
  )
}
