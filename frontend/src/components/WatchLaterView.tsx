import { useState } from 'react'
import { Clock, Trash2 } from 'lucide-react'

import { VideoCard } from '@/components/VideoCard'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { WatchLaterItem } from '@/lib/library'
import type { VideoSummary } from '@/types/bilibili'

interface WatchLaterViewProps {
  items: WatchLaterItem[]
  favoriteIds: Set<string>
  onOpenVideo: (video: VideoSummary) => void
  onSelectAuthor: (mid: number) => void
  onToggleFavorite: (video: VideoSummary) => void
  onRemoveItem: (bvid: string) => void
  onClearAll: () => void
}

export function WatchLaterView({
  items,
  favoriteIds,
  onOpenVideo,
  onSelectAuthor,
  onToggleFavorite,
  onRemoveItem,
  onClearAll,
}: WatchLaterViewProps) {
  const [confirmClear, setConfirmClear] = useState(false)

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            稍后观看
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            保存在当前浏览器本地 · 共 {items.length} 条待看视频
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <Button
                  id="btn-watchlater-confirm-clear"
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
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>
                  取消
                </Button>
              </>
            ) : (
              <Button
                id="btn-watchlater-clear"
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空列表
              </Button>
            )}
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 p-12 text-center">
          <Clock className="h-8 w-8 text-muted-foreground/45" />
          <div className="text-sm font-medium text-foreground">稍后观看列表为空</div>
          <p className="text-xs text-muted-foreground">
            在视频卡片右上角或播放页点击「稍后观看」即可快速加入队列。
          </p>
        </Card>
      ) : (
        <div
          id="watch-later-grid"
          className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {items.map((video) => (
            <VideoCard
              key={video.bvid}
              video={video}
              onSelect={onOpenVideo}
              onSelectAuthor={onSelectAuthor}
              isWatchLater
              isFavorited={favoriteIds.has(video.bvid)}
              onToggleWatchLater={() => onRemoveItem(video.bvid)}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
        </div>
      )}
    </main>
  )
}
