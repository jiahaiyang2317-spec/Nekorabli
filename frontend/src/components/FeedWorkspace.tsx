import {
  AlertCircle,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react'

import { VideoCard } from '@/components/VideoCard'
import { VideoCardSlot } from '@/components/VideoCardSlot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ROADMAP_PHASES } from '@/constants/navigation'
import { cn } from '@/lib/utils'
import type { CategoryItem, FeedResponse, VideoSummary } from '@/types/bilibili'

export interface FeedErrorState {
  httpStatus?: number
  code: string
  message: string
}

interface FeedWorkspaceProps {
  category: CategoryItem
  videos: VideoSummary[]
  feedMeta: Omit<FeedResponse, 'items'> | null
  loading: boolean
  loadingMore: boolean
  refreshing: boolean
  error: FeedErrorState | null
  notice: string | null
  selectedVideo: VideoSummary | null
  favoriteIds: Set<string>
  watchLaterIds: Set<string>
  onDismissNotice: () => void
  onDismissSelectedVideo: () => void
  onSelectVideo: (video: VideoSummary) => void
  onSelectAuthor: (mid: number) => void
  onToggleFavorite: (video: VideoSummary) => void
  onToggleWatchLater: (video: VideoSummary) => void
  onRefresh: () => void
  onLoadMore: () => void
}

const SKELETON_COUNT = 12

const SOURCE_LABELS: Record<string, string> = {
  wbi_rcmd: '官方推荐流',
  popular: '官方热门榜',
  ranking_v2: '官方分区榜',
}

export function FeedWorkspace({
  category,
  videos,
  feedMeta,
  loading,
  loadingMore,
  refreshing,
  error,
  notice,
  selectedVideo,
  favoriteIds,
  watchLaterIds,
  onDismissNotice,
  onDismissSelectedVideo,
  onSelectVideo,
  onSelectAuthor,
  onToggleFavorite,
  onToggleWatchLater,
  onRefresh,
  onLoadMore,
}: FeedWorkspaceProps) {
  const sourceLabel = feedMeta ? SOURCE_LABELS[feedMeta.source] ?? feedMeta.source : null

  return (
    <main
      id="top"
      className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6"
    >
      {/* Dismissible contextual feedback */}
      {notice && (
        <div
          id="inline-notice-banner"
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-accent/70 px-4 py-2.5 text-sm text-foreground"
        >
          <span>{notice}</span>
          <button
            id="btn-dismiss-notice"
            type="button"
            onClick={onDismissNotice}
            aria-label="关闭提示"
            className="shrink-0 cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-background/60 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Selected video Phase 4 notice */}
      {selectedVideo && (
        <div
          id="selected-video-banner"
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-card px-4 py-3 text-sm"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent" className="font-mono text-[11px]">
                {selectedVideo.bvid}
              </Badge>
              <span className="truncate font-medium text-foreground">
                {selectedVideo.title}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              站内视频详情与播放器将在第四阶段实现，当前可直接跳转原站观看。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <a
                href={`https://www.bilibili.com/video/${encodeURIComponent(selectedVideo.bvid)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                在 Bilibili 打开
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
            <button
              id="btn-dismiss-selected-video"
              type="button"
              onClick={onDismissSelectedVideo}
              aria-label="关闭视频提示"
              className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Single semantic H1 + compact live toolbar */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            {category.id === 'recommend' ? '首页推荐' : category.label}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{category.description}</span>
            {sourceLabel && (
              <Badge variant="outline" className="text-[11px] font-normal">
                {sourceLabel}
                {feedMeta?.cached ? ' · 缓存' : ' · 实时'}
              </Badge>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {videos.length > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums">
              共 {videos.length} 条
            </span>
          )}
          <Button
            id="btn-refresh-feed"
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={loading || refreshing}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', (loading || refreshing) && 'animate-spin')} />
            {category.id === 'recommend' ? '换一批' : '刷新'}
          </Button>
        </div>
      </div>

      {/* Explicit error state — never falls back to fake videos */}
      {error && !loading && videos.length === 0 && (
        <Card id="feed-error-card" className="mb-6 flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <AlertCircle className="h-4.5 w-4.5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                <span>加载真实数据失败</span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {error.httpStatus ? `HTTP ${error.httpStatus}` : error.code}
                </Badge>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {error.message}
              </p>
            </div>
          </div>
          <Button id="btn-retry-feed" type="button" size="sm" variant="outline" onClick={onRefresh}>
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </Button>
        </Card>
      )}

      {/* Non-blocking error when load-more fails after initial list succeeded */}
      {error && !loading && videos.length > 0 && (
        <div
          id="feed-loadmore-error"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-xs text-destructive"
        >
          <span>
            刷新或加载更多失败（{error.code}）：{error.message}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="cursor-pointer font-medium underline underline-offset-2"
          >
            重试
          </button>
        </div>
      )}

      {/* Main Content Grid */}
      <section aria-label="视频列表">
        {loading ? (
          <div className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: SKELETON_COUNT }, (_, idx) => (
              <VideoCardSlot key={idx} index={idx} />
            ))}
          </div>
        ) : videos.length > 0 ? (
          <div
            id="video-feed-grid"
            className={cn(
              'grid grid-cols-1 gap-x-3 gap-y-5 transition-opacity sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
              refreshing && 'opacity-65',
            )}
          >
            {videos.map((video) => (
              <VideoCard
                key={video.bvid}
                video={video}
                onSelect={onSelectVideo}
                onSelectAuthor={onSelectAuthor}
                isFavorited={favoriteIds.has(video.bvid)}
                isWatchLater={watchLaterIds.has(video.bvid)}
                onToggleFavorite={onToggleFavorite}
                onToggleWatchLater={onToggleWatchLater}
              />
            ))}
          </div>
        ) : !error ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">
            上游接口暂未返回视频数据，请稍后点击右上角刷新重试。
          </Card>
        ) : null}
      </section>

      {/* Load More Pagination */}
      {!loading && videos.length > 0 && (
        <div className="mt-8 flex justify-center">
          {feedMeta?.has_more ? (
            <Button
              id="btn-load-more"
              type="button"
              variant="outline"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="min-w-40"
            >
              {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
              {loadingMore ? '加载中...' : '加载更多'}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">已显示当前榜单全部视频</span>
          )}
        </div>
      )}

      {/* Minimal 6-Phase Roadmap Strip */}
      <section aria-label="开发阶段进度" className="mt-10 border-t border-border pt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            开发阶段
          </h2>
          <span className="text-xs text-muted-foreground">已完成全部 6 个阶段</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {ROADMAP_PHASES.map((item) => {
            const done = item.status === 'completed'
            return (
              <div
                key={item.phase}
                className={cn(
                  'rounded-xl border p-3 transition-colors',
                  done
                    ? 'border-primary/40 bg-accent/55'
                    : 'border-border bg-card/60',
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  {done ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                  ) : (
                    <CircleDashed className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span>阶段 {item.phase}</span>
                </div>
                <div className="mt-1.5 text-xs font-medium text-foreground">
                  {item.title}
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                  {item.detail}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-8 border-t border-border py-5 text-center text-xs text-muted-foreground">
        Nekorabli 是独立的第三方学习项目，不托管或分发视频内容，与 Bilibili 官方无隶属关系。
      </footer>
    </main>
  )
}
