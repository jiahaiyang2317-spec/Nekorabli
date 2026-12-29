import { useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  Heart,
  Info,
  MessageSquareText,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Star,
} from 'lucide-react'

import { CommentsSection } from '@/components/CommentsSection'
import { VideoPlayer } from '@/components/VideoPlayer'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { DanmakuSettings } from '@/lib/danmaku'
import { formatCount, formatDuration, formatRelativeTime } from '@/lib/format'
import {
  DEFAULT_FOLDER_ID,
  type FavoriteFolder,
  type PlaybackSettings,
} from '@/lib/library'
import { cn } from '@/lib/utils'
import type {
  CommentsResponse,
  DanmakuItem,
  PlayurlResponse,
  VideoDetailResponse,
  VideoSummary,
} from '@/types/bilibili'

interface VideoWatchViewProps {
  bvid: string
  activePageNumber: number
  detail: VideoDetailResponse | null
  playurl: PlayurlResponse | null
  related: VideoSummary[]
  danmakuItems: DanmakuItem[]
  danmakuLoading: boolean
  danmakuError: string | null
  danmakuSettings: DanmakuSettings
  playbackSettings: PlaybackSettings
  commentsData: CommentsResponse | null
  commentsSort: 'hot' | 'new'
  commentsLoading: boolean
  commentsLoadingMore: boolean
  commentsError: string | null
  loadingDetail: boolean
  loadingPlayurl: boolean
  detailError: string | null
  playurlError: string | null
  isFavorited: boolean
  isWatchLater: boolean
  favoriteFolderId: string
  folders: FavoriteFolder[]
  onToggleFavorite: (video: VideoSummary, folderId?: string) => void
  onMoveFavoriteFolder: (bvid: string, folderId: string) => void
  onToggleWatchLater: (video: VideoSummary) => void
  onBack: () => void
  onSelectPart: (pageNumber: number) => void
  onChangeQuality: (qn: number) => void
  onChangeProtocol: (mode: 'auto' | 'dash' | 'mp4') => void
  onUpdateDanmakuSettings: (next: DanmakuSettings) => void
  onChangeCommentsSort: (sort: 'hot' | 'new') => void
  onLoadMoreComments: () => void
  onRetryComments: () => void
  onCommentPosted: () => void
  onSelectRelated: (bvid: string) => void
  onSelectAuthor: (mid: number) => void
  onRetryDetail: () => void
  onRetryPlayurl: () => void
}

const DENSITY_OPTIONS: { id: DanmakuSettings['density']; label: string }[] = [
  { id: 'low', label: '稀疏' },
  { id: 'normal', label: '适中' },
  { id: 'high', label: '密集' },
]

function detailToSummary(detail: VideoDetailResponse): VideoSummary {
  return {
    bvid: detail.bvid,
    title: detail.title,
    cover: detail.cover,
    duration_secs: detail.duration_secs,
    author_mid: detail.author.mid,
    author_name: detail.author.name,
    author_face: detail.author.face,
    view_count: detail.stat.view,
    danmaku_count: detail.stat.danmaku,
    published_at: detail.published_at,
  }
}

export function VideoWatchView({
  bvid,
  activePageNumber,
  detail,
  playurl,
  related,
  danmakuItems,
  danmakuLoading,
  danmakuError,
  danmakuSettings,
  playbackSettings,
  commentsData,
  commentsSort,
  commentsLoading,
  commentsLoadingMore,
  commentsError,
  loadingDetail,
  loadingPlayurl,
  detailError,
  playurlError,
  isFavorited,
  isWatchLater,
  favoriteFolderId,
  folders,
  onToggleFavorite,
  onMoveFavoriteFolder,
  onToggleWatchLater,
  onBack,
  onSelectPart,
  onChangeQuality,
  onChangeProtocol,
  onUpdateDanmakuSettings,
  onChangeCommentsSort,
  onLoadMoreComments,
  onRetryComments,
  onCommentPosted,
  onSelectRelated,
  onSelectAuthor,
  onRetryDetail,
  onRetryPlayurl,
}: VideoWatchViewProps) {
  const [descExpanded, setDescExpanded] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [showDanmakuPanel, setShowDanmakuPanel] = useState(false)
  const [selectedFolderId, setSelectedFolderId] = useState(DEFAULT_FOLDER_ID)

  const currentPage =
    detail?.pages.find((p) => p.page === activePageNumber) ?? detail?.pages[0] ?? null
  const activeCid = currentPage?.cid ?? detail?.cid ?? 0
  const effectiveFolderId = isFavorited ? favoriteFolderId : selectedFolderId

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col overflow-x-hidden px-4 py-4 sm:px-6 sm:py-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Button id="btn-watch-back" type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          返回
        </Button>

        <Button asChild variant="outline" size="sm">
          <a
            href={`https://www.bilibili.com/video/${encodeURIComponent(bvid)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            在 Bilibili 打开
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      </div>

      {detailError && !detail && !loadingDetail && (
        <Card id="watch-error-card" className="mb-6 flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
            <div>
              <div className="text-sm font-medium text-foreground">加载视频详情失败</div>
              <p className="mt-1 text-xs text-muted-foreground">{detailError}</p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRetryDetail}>
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </Button>
        </Card>
      )}

      {/* Left/Right Split Watch Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_390px]">
        {/* Left Column: Player + Danmaku Bar + Info + UP + Desc + Comments */}
        <section className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-2">
            <VideoPlayer
              key={`${bvid}:${activeCid}`}
              bvid={bvid}
              cid={activeCid}
              poster={currentPage?.first_frame || detail?.cover}
              playurl={playurl}
              danmakuItems={danmakuItems}
              danmakuSettings={danmakuSettings}
              defaultSpeed={playbackSettings.defaultSpeed}
              autoResume={playbackSettings.autoResume}
              autoPlay={playbackSettings.autoPlay}
              onToggleDanmaku={() =>
                onUpdateDanmakuSettings({
                  ...danmakuSettings,
                  enabled: !danmakuSettings.enabled,
                })
              }
              loading={loadingDetail || loadingPlayurl}
              error={playurlError}
              onChangeQuality={onChangeQuality}
              onRetry={onRetryPlayurl}
            />

            {/* Compact Danmaku & Protocol Control Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-muted-foreground tabular-nums">
                <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                {danmakuLoading ? (
                  <span>弹幕加载中...</span>
                ) : danmakuError ? (
                  <span className="text-destructive">弹幕加载失败</span>
                ) : (
                  <span id="danmaku-count-label">已装填 {danmakuItems.length} 条弹幕</span>
                )}
                {playurl && (
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {playurl.format === 'dash' ? 'DASH · dash.js' : 'MP4'}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="select-playback-protocol"
                  aria-label="播放协议"
                  value={playbackSettings.playbackProtocol}
                  onChange={(e) =>
                    onChangeProtocol(e.target.value as 'auto' | 'dash' | 'mp4')
                  }
                  className="h-7 cursor-pointer rounded-full border border-border bg-background px-2.5 text-[11px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="auto">协议：智能</option>
                  <option value="dash">协议：DASH</option>
                  <option value="mp4">协议：MP4</option>
                </select>
                <button
                  id="btn-danmaku-switch"
                  type="button"
                  aria-pressed={danmakuSettings.enabled}
                  onClick={() =>
                    onUpdateDanmakuSettings({
                      ...danmakuSettings,
                      enabled: !danmakuSettings.enabled,
                    })
                  }
                  className={cn(
                    'cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors',
                    danmakuSettings.enabled
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-secondary text-muted-foreground hover:text-foreground',
                  )}
                >
                  {danmakuSettings.enabled ? '弹幕已开启' : '弹幕已关闭'}
                </button>

                <button
                  id="btn-danmaku-settings"
                  type="button"
                  onClick={() => setShowDanmakuPanel((v) => !v)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-muted',
                    showDanmakuPanel && 'bg-muted',
                  )}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  弹幕设置
                </button>
              </div>
            </div>

            {playurl?.note && (
              <div
                id="player-protocol-note"
                className="flex items-start gap-2 rounded-xl border border-border bg-accent/45 px-3.5 py-2 text-[11.5px] leading-relaxed text-muted-foreground"
              >
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>
                  {playurl.note}
                  {playurl.codecs ? `（编码：${playurl.codecs}）` : ''}
                </span>
              </div>
            )}

            {/* Expandable Danmaku Settings Panel */}
            {showDanmakuPanel && (
              <Card id="danmaku-settings-panel" className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-3 text-xs">
                <label className="flex flex-col gap-2">
                  <span className="flex items-center justify-between text-muted-foreground">
                    <span>透明度</span>
                    <span className="font-mono text-foreground tabular-nums">
                      {Math.round(danmakuSettings.opacity * 100)}%
                    </span>
                  </span>
                  <input
                    id="danmaku-opacity-range"
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={danmakuSettings.opacity}
                    onChange={(e) =>
                      onUpdateDanmakuSettings({
                        ...danmakuSettings,
                        opacity: Number(e.target.value),
                      })
                    }
                    className="h-1.5 cursor-pointer accent-primary"
                  />
                </label>

                <label className="flex flex-col gap-2">
                  <span className="flex items-center justify-between text-muted-foreground">
                    <span>滚动速度</span>
                    <span className="font-mono text-foreground tabular-nums">
                      {danmakuSettings.speed.toFixed(1)}x
                    </span>
                  </span>
                  <input
                    id="danmaku-speed-range"
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.1}
                    value={danmakuSettings.speed}
                    onChange={(e) =>
                      onUpdateDanmakuSettings({
                        ...danmakuSettings,
                        speed: Number(e.target.value),
                      })
                    }
                    className="h-1.5 cursor-pointer accent-primary"
                  />
                </label>

                <div className="flex flex-col gap-2">
                  <span className="text-muted-foreground">弹幕密度</span>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-0.5">
                    {DENSITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        id={`danmaku-density-${opt.id}`}
                        type="button"
                        onClick={() =>
                          onUpdateDanmakuSettings({
                            ...danmakuSettings,
                            density: opt.id,
                          })
                        }
                        className={cn(
                          'cursor-pointer rounded-md py-1 text-center text-xs font-medium transition-colors',
                          danmakuSettings.density === opt.id
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </Card>
            )}
          </div>

          {loadingDetail && !detail && (
            <div className="space-y-3 animate-pulse">
              <div className="h-6 w-3/4 rounded bg-muted" />
              <div className="h-4 w-1/2 rounded bg-muted" />
              <div className="h-20 w-full rounded-xl bg-muted" />
            </div>
          )}

          {detail && (
            <>
              <div>
                <h1
                  id="watch-video-title"
                  className="break-words text-lg font-semibold leading-snug tracking-tight text-foreground sm:text-xl"
                >
                  {detail.title}
                </h1>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Play className="h-3.5 w-3.5" />
                      {formatCount(detail.stat.view)} 播放
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquareText className="h-3.5 w-3.5" />
                      {formatCount(detail.stat.danmaku)} 弹幕
                    </span>
                    {detail.stat.like !== undefined && (
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3.5 w-3.5" />
                        {formatCount(detail.stat.like)} 点赞
                      </span>
                    )}
                    {detail.stat.favorite !== undefined && (
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-3.5 w-3.5" />
                        {formatCount(detail.stat.favorite)} 收藏
                      </span>
                    )}
                    {detail.published_at > 0 && (
                      <span>{formatRelativeTime(detail.published_at)}</span>
                    )}
                    {detail.category_name && (
                      <Badge variant="outline" className="text-[11px] font-normal">
                        {detail.category_name}
                      </Badge>
                    )}
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {detail.bvid}
                    </Badge>
                  </div>

                  {/* Local Library Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      id="btn-watch-later-toggle"
                      type="button"
                      size="sm"
                      variant={isWatchLater ? 'default' : 'outline'}
                      onClick={() => onToggleWatchLater(detailToSummary(detail))}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {isWatchLater ? '已加入稍后观看' : '稍后观看'}
                    </Button>

                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        id="btn-watch-favorite-toggle"
                        type="button"
                        size="sm"
                        variant={isFavorited ? 'default' : 'outline'}
                        onClick={() =>
                          onToggleFavorite(detailToSummary(detail), effectiveFolderId)
                        }
                      >
                        <Bookmark className={cn('h-3.5 w-3.5', isFavorited && 'fill-current')} />
                        {isFavorited ? '已收藏' : '收藏'}
                      </Button>

                      {folders.length > 1 && (
                        <select
                          id="select-watch-favorite-folder"
                          aria-label="选择收藏夹"
                          value={effectiveFolderId}
                          onChange={(e) => {
                            const nextId = e.target.value
                            setSelectedFolderId(nextId)
                            if (isFavorited) {
                              onMoveFavoriteFolder(detail.bvid, nextId)
                            }
                          }}
                          className="h-8 max-w-[140px] cursor-pointer rounded-lg border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        >
                          {folders.map((folder) => (
                            <option key={folder.id} value={folder.id}>
                              {folder.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <Card className="p-3.5">
                <button
                  type="button"
                  disabled={detail.author.mid <= 0}
                  onClick={() => onSelectAuthor(detail.author.mid)}
                  className={cn(
                    'flex w-full items-center gap-3 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    detail.author.mid > 0 && 'cursor-pointer group',
                  )}
                >
                  {detail.author.face && !avatarFailed ? (
                    <img
                      src={detail.author.face}
                      alt={detail.author.name}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-11 w-11 shrink-0 rounded-full border border-border object-cover bg-muted"
                    />
                  ) : (
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground">
                      {detail.author.name.slice(0, 1) || 'U'}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                        {detail.author.name || '未知 UP 主'}
                      </span>
                      {detail.author.level !== undefined && detail.author.level > 0 && (
                        <Badge variant="outline" className="font-mono text-[10px]">
                          LV{detail.author.level}
                        </Badge>
                      )}
                      {detail.author.follower !== undefined && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {formatCount(detail.author.follower)} 粉丝
                        </span>
                      )}
                    </div>
                    {detail.author.official_title ? (
                      <div className="mt-0.5 flex items-center gap-1 truncate text-xs text-primary">
                        <Award className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{detail.author.official_title}</span>
                      </div>
                    ) : detail.author.sign ? (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {detail.author.sign}
                      </p>
                    ) : null}
                  </div>
                </button>
              </Card>

              {detail.desc && (
                <Card className="p-4">
                  <div
                    className={cn(
                      'whitespace-pre-wrap text-xs leading-relaxed text-foreground/90 sm:text-[13px]',
                      !descExpanded && 'line-clamp-3',
                    )}
                  >
                    {detail.desc}
                  </div>
                  {detail.desc.length > 100 && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded((v) => !v)}
                      className="mt-2 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      {descExpanded ? (
                        <>
                          收起简介 <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          展开简介 <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  )}
                </Card>
              )}

              {detail.notice && (
                <div className="flex items-start gap-2 rounded-xl border border-border bg-accent/55 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>{detail.notice}</span>
                </div>
              )}

              {/* Phase 5 Comments Section */}
              <CommentsSection
                bvid={bvid}
                data={commentsData}
                sort={commentsSort}
                loading={commentsLoading}
                loadingMore={commentsLoadingMore}
                error={commentsError}
                onChangeSort={onChangeCommentsSort}
                onLoadMore={onLoadMoreComments}
                onRetry={onRetryComments}
                onSelectAuthor={onSelectAuthor}
                onCommentPosted={onCommentPosted}
              />
            </>
          )}
        </section>

        {/* Right Column: Multi-P Selector + Related Recommendations */}
        <aside className="flex min-w-0 flex-col gap-5">
          {detail && detail.pages.length > 1 && (
            <Card id="watch-parts-panel" className="p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">选集</h2>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {activePageNumber} / {detail.pages.length}
                </span>
              </div>
              <div className="flex max-h-72 flex-col gap-1 overflow-y-auto pr-1">
                {detail.pages.map((part) => {
                  const active = part.page === activePageNumber
                  return (
                    <button
                      key={part.cid}
                      id={`watch-part-${part.page}`}
                      type="button"
                      onClick={() => onSelectPart(part.page)}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                        active
                          ? 'bg-accent font-medium text-accent-foreground'
                          : 'text-foreground/85 hover:bg-muted',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 font-mono text-[11px] opacity-75">
                          P{part.page}
                        </span>
                        <span className="truncate">{part.part || `第 ${part.page} 集`}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatDuration(part.duration_secs)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Card>
          )}

          <section aria-label="相关推荐">
            <h2 className="mb-3 text-sm font-semibold text-foreground">相关推荐</h2>
            {related.length > 0 ? (
              <div id="watch-related-list" className="flex flex-col gap-2.5">
                {related.map((item) => (
                  <RelatedVideoRow
                    key={item.bvid}
                    item={item}
                    onSelect={() => onSelectRelated(item.bvid)}
                  />
                ))}
              </div>
            ) : (
              <Card className="p-4 text-xs text-muted-foreground">
                暂无相关推荐视频。
              </Card>
            )}
          </section>
        </aside>
      </div>
    </main>
  )
}

function RelatedVideoRow({
  item,
  onSelect,
}: {
  item: VideoSummary
  onSelect: () => void
}) {
  const [imgErr, setImgErr] = useState(false)

  return (
    <button
      type="button"
      onClick={onSelect}
      className="group flex w-full cursor-pointer items-start gap-2.5 rounded-xl p-1 text-left transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-lg bg-muted">
        {item.cover && !imgErr ? (
          <img
            src={item.cover}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground/35">
            <Film className="h-5 w-5" />
          </div>
        )}
        {item.duration_secs > 0 && (
          <span className="absolute right-1 bottom-1 rounded bg-black/72 px-1 py-0.5 font-mono text-[10px] leading-none text-white tabular-nums">
            {formatDuration(item.duration_secs)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1 py-0.5">
        <div className="line-clamp-2 text-xs leading-[1.35] font-medium text-foreground transition-colors group-hover:text-primary">
          {item.title}
        </div>
        <div className="mt-1 truncate text-[11px] text-muted-foreground">
          {item.author_name || '未知 UP 主'}
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
          <span>{formatCount(item.view_count)} 播放</span>
          <span>{formatCount(item.danmaku_count)} 弹幕</span>
        </div>
      </div>
    </button>
  )
}
