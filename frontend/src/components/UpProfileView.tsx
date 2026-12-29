import { useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Award,
  ExternalLink,
  Info,
  RefreshCw,
} from 'lucide-react'

import { VideoCard } from '@/components/VideoCard'
import { VideoCardSlot } from '@/components/VideoCardSlot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { UpProfileResponse, UpVideosResponse, VideoSummary } from '@/types/bilibili'

const UP_ORDERS: { id: 'pubdate' | 'click' | 'stow'; label: string }[] = [
  { id: 'pubdate', label: '最新发布' },
  { id: 'click', label: '最多播放' },
  { id: 'stow', label: '最多收藏' },
]

interface UpProfileViewProps {
  mid: number
  profile: UpProfileResponse | null
  videosData: UpVideosResponse | null
  order: 'pubdate' | 'click' | 'stow'
  loadingProfile: boolean
  loadingVideos: boolean
  error: { httpStatus?: number; code: string; message: string } | null
  favoriteIds: Set<string>
  watchLaterIds: Set<string>
  onBack: () => void
  onChangeOrder: (order: 'pubdate' | 'click' | 'stow') => void
  onChangePage: (page: number) => void
  onSelectVideo: (video: VideoSummary) => void
  onToggleFavorite: (video: VideoSummary) => void
  onToggleWatchLater: (video: VideoSummary) => void
  onRetry: () => void
}

export function UpProfileView({
  mid,
  profile,
  videosData,
  order,
  loadingProfile,
  loadingVideos,
  error,
  favoriteIds,
  watchLaterIds,
  onBack,
  onChangeOrder,
  onChangePage,
  onSelectVideo,
  onToggleFavorite,
  onToggleWatchLater,
  onRetry,
}: UpProfileViewProps) {
  const [avatarFailed, setAvatarFailed] = useState(false)
  const initialChar = profile?.name.trim().slice(0, 1) || 'U'

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
      <div className="mb-4">
        <Button id="btn-up-back" type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          返回
        </Button>
      </div>

      {/* Error State */}
      {error && !loadingProfile && !profile && (
        <Card id="up-error-card" className="mb-6 flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <AlertCircle className="h-4.5 w-4.5" />
            </span>
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <span>加载 UP 主主页失败</span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {error.httpStatus ? `HTTP ${error.httpStatus}` : error.code}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{error.message}</p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </Button>
        </Card>
      )}

      {/* Profile Header Card */}
      {loadingProfile ? (
        <Card className="mb-6 p-5">
          <div className="flex animate-pulse items-center gap-4">
            <div className="h-20 w-20 rounded-full bg-muted" />
            <div className="flex-1 space-y-2.5">
              <div className="h-5 w-40 rounded bg-muted" />
              <div className="h-3.5 w-72 max-w-full rounded bg-muted" />
              <div className="h-3.5 w-52 max-w-full rounded bg-muted" />
            </div>
          </div>
        </Card>
      ) : profile ? (
        <Card id="up-profile-card" className="mb-6 p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="flex items-start gap-4">
              {profile.face && !avatarFailed ? (
                <img
                  src={profile.face}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-18 w-18 shrink-0 rounded-full border border-border object-cover bg-muted sm:h-20 sm:w-20"
                />
              ) : (
                <span className="inline-flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-secondary text-2xl font-semibold text-secondary-foreground">
                  {initialChar}
                </span>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    {profile.name}
                  </h1>
                  {profile.level > 0 && (
                    <Badge variant="outline" className="font-mono text-[11px]">
                      LV{profile.level}
                    </Badge>
                  )}
                  <span className="font-mono text-xs text-muted-foreground">
                    UID {profile.mid}
                  </span>
                </div>

                {profile.official_title && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-primary">
                    <Award className="h-3.5 w-3.5 shrink-0" />
                    <span>{profile.official_title}</span>
                  </div>
                )}

                {profile.sign && (
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                    {profile.sign}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm tabular-nums">
                  <span>
                    <strong className="font-semibold text-foreground">
                      {formatCount(profile.follower)}
                    </strong>{' '}
                    <span className="text-xs text-muted-foreground">粉丝</span>
                  </span>
                  <span>
                    <strong className="font-semibold text-foreground">
                      {formatCount(profile.following)}
                    </strong>{' '}
                    <span className="text-xs text-muted-foreground">关注</span>
                  </span>
                  <span>
                    <strong className="font-semibold text-foreground">
                      {formatCount(profile.archive_count)}
                    </strong>{' '}
                    <span className="text-xs text-muted-foreground">投稿</span>
                  </span>
                  {profile.like_count > 0 && (
                    <span>
                      <strong className="font-semibold text-foreground">
                        {formatCount(profile.like_count)}
                      </strong>{' '}
                      <span className="text-xs text-muted-foreground">获赞</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <Button asChild variant="outline" size="sm" className="shrink-0">
              <a
                href={`https://space.bilibili.com/${mid}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                在 Bilibili 打开
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Videos Section Header + Sort */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-foreground">投稿视频</h2>
          {videosData?.total !== undefined && (
            <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
              {videosData.is_partial ? `公开合集 ${videosData.total} 条` : `共 ${videosData.total} 条`}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {UP_ORDERS.map((opt) => (
            <button
              key={opt.id}
              id={`up-order-${opt.id}`}
              type="button"
              onClick={() => onChangeOrder(opt.id)}
              className={cn(
                'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                order === opt.id
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Honest Partial-Data Notice when full uploads API returns -403 */}
      {videosData?.notice && (
        <div
          id="up-partial-notice"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-border bg-accent/60 px-4 py-3 text-xs leading-relaxed text-foreground"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>{videosData.notice}</span>
        </div>
      )}

      {/* Video Grid */}
      {loadingVideos ? (
        <div className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, idx) => (
            <VideoCardSlot key={idx} index={idx} />
          ))}
        </div>
      ) : videosData && videosData.items.length > 0 ? (
        <>
          <div id="up-video-grid" className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {videosData.items.map((video) => (
              <VideoCard
                key={video.bvid}
                video={video}
                onSelect={onSelectVideo}
                isFavorited={favoriteIds.has(video.bvid)}
                isWatchLater={watchLaterIds.has(video.bvid)}
                onToggleFavorite={onToggleFavorite}
                onToggleWatchLater={onToggleWatchLater}
              />
            ))}
          </div>

          <div className="mt-8 flex items-center justify-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={videosData.page <= 1}
              onClick={() => onChangePage(videosData.page - 1)}
            >
              上一页
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums">
              第 {videosData.page} 页
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!videosData.has_more}
              onClick={() => onChangePage(videosData.page + 1)}
            >
              下一页
            </Button>
          </div>
        </>
      ) : !error ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          暂无可匿名读取的视频投稿。
        </Card>
      ) : null}
    </main>
  )
}
