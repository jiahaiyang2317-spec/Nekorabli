import { useState } from 'react'
import { Bookmark, Clock, Film, MessageSquareText, Play } from 'lucide-react'

import { formatCount, formatDuration, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { VideoSummary } from '@/types/bilibili'

interface VideoCardProps {
  video: VideoSummary
  onSelect: (video: VideoSummary) => void
  onSelectAuthor?: (mid: number) => void
  isFavorited?: boolean
  isWatchLater?: boolean
  onToggleFavorite?: (video: VideoSummary) => void
  onToggleWatchLater?: (video: VideoSummary) => void
}

export function VideoCard({
  video,
  onSelect,
  onSelectAuthor,
  isFavorited = false,
  isWatchLater = false,
  onToggleFavorite,
  onToggleWatchLater,
}: VideoCardProps) {
  const [coverFailed, setCoverFailed] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)

  const initialChar = video.author_name.trim().slice(0, 1) || 'U'
  const relativeTime = formatRelativeTime(video.published_at)
  const canOpenAuthor = Boolean(onSelectAuthor && video.author_mid > 0)
  const hasQuickActions = Boolean(onToggleFavorite || onToggleWatchLater)

  return (
    <article className="group flex flex-col gap-2.5 rounded-xl border border-transparent p-1.5 transition-colors hover:border-border hover:bg-card">
      {/* Uniform 16:9 Cover trigger with sibling quick-action buttons */}
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-muted">
        <button
          type="button"
          onClick={() => onSelect(video)}
          className="block h-full w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset rounded-xl"
        >
          {video.cover && !coverFailed ? (
            <img
              src={video.cover}
              alt={video.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setCoverFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground/45">
              <Film className="h-7 w-7" />
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />

          {video.reason && (
            <span className="absolute bottom-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-[2px]">
              {video.reason}
            </span>
          )}

          {video.duration_secs > 0 && (
            <span className="absolute right-2 bottom-2 rounded-md bg-black/68 px-1.5 py-0.5 font-mono text-[11px] leading-none font-medium text-white tabular-nums backdrop-blur-[2px]">
              {formatDuration(video.duration_secs)}
            </span>
          )}
        </button>

        {hasQuickActions && (
          <div className="absolute top-2 right-2 z-10 flex items-center gap-1.5">
            {onToggleWatchLater && (
              <button
                type="button"
                aria-label={isWatchLater ? '移出稍后观看' : '加入稍后观看'}
                aria-pressed={isWatchLater}
                title={isWatchLater ? '移出稍后观看' : '稍后观看'}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleWatchLater(video)
                }}
                className={cn(
                  'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg backdrop-blur-sm transition-all focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isWatchLater
                    ? 'bg-teal-600/92 text-white opacity-100 shadow-sm'
                    : 'bg-black/60 text-white/90 hover:bg-black/80 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
                )}
              >
                <Clock className="h-3.5 w-3.5" />
              </button>
            )}
            {onToggleFavorite && (
              <button
                type="button"
                aria-label={isFavorited ? '取消收藏' : '收藏'}
                aria-pressed={isFavorited}
                title={isFavorited ? '取消收藏' : '收藏'}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleFavorite(video)
                }}
                className={cn(
                  'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg backdrop-blur-sm transition-all focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isFavorited
                    ? 'bg-teal-600/92 text-white opacity-100 shadow-sm'
                    : 'bg-black/60 text-white/90 hover:bg-black/80 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100',
                )}
              >
                <Bookmark className={cn('h-3.5 w-3.5', isFavorited && 'fill-current')} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Metadata Row */}
      <div className="flex items-start gap-2.5 px-0.5">
        {canOpenAuthor ? (
          <button
            type="button"
            onClick={() => onSelectAuthor?.(video.author_mid)}
            aria-label={`查看 ${video.author_name || 'UP主'} 主页`}
            className="mt-0.5 shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {video.author_face && !avatarFailed ? (
              <img
                src={video.author_face}
                alt={video.author_name}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-8 w-8 rounded-full border border-border object-cover bg-muted"
              />
            ) : (
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground"
              >
                {initialChar}
              </span>
            )}
          </button>
        ) : video.author_face && !avatarFailed ? (
          <img
            src={video.author_face}
            alt={video.author_name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="mt-0.5 h-8 w-8 shrink-0 rounded-full border border-border object-cover bg-muted"
          />
        ) : (
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground"
          >
            {initialChar}
          </span>
        )}

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onSelect(video)}
            title={video.title}
            className="line-clamp-2 min-h-[2.5rem] w-full cursor-pointer text-left text-[13.5px] leading-[1.38] font-medium text-foreground transition-colors group-hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            {video.title}
          </button>

          {canOpenAuthor ? (
            <button
              type="button"
              onClick={() => onSelectAuthor?.(video.author_mid)}
              className="mt-1 block max-w-full cursor-pointer truncate text-left text-xs text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none"
            >
              {video.author_name || `UID ${video.author_mid}`}
            </button>
          ) : (
            <div className="mt-1 truncate text-xs text-muted-foreground">
              {video.author_name || '未知 UP 主'}
            </div>
          )}

          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Play className="h-3 w-3 shrink-0" />
              {formatCount(video.view_count)}
            </span>
            <span className="inline-flex items-center gap-1">
              <MessageSquareText className="h-3 w-3 shrink-0" />
              {formatCount(video.danmaku_count)}
            </span>
            {relativeTime && <span>{relativeTime}</span>}
          </div>
        </div>
      </div>
    </article>
  )
}
