import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
} from 'lucide-react'

import { BangumiCard } from '@/components/BangumiCard'
import { UserCard } from '@/components/UserCard'
import { VideoCard } from '@/components/VideoCard'
import { VideoCardSlot } from '@/components/VideoCardSlot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SEARCH_SCOPES } from '@/constants/navigation'
import { cn } from '@/lib/utils'
import type { SearchResponse, SearchScope, VideoSummary } from '@/types/bilibili'
import { useState } from 'react'

const VIDEO_ORDERS = [
  { id: 'totalrank', label: '综合排序' },
  { id: 'click', label: '最多播放' },
  { id: 'pubdate', label: '最新发布' },
  { id: 'dm', label: '最多弹幕' },
  { id: 'stow', label: '最多收藏' },
]

const USER_ORDERS = [
  { id: '0', label: '默认排序' },
  { id: 'fans', label: '粉丝最多' },
  { id: 'level', label: '等级最高' },
]

interface SearchViewProps {
  keyword: string
  searchType: SearchScope
  order: string
  page: number
  data: SearchResponse | null
  loading: boolean
  error: { httpStatus?: number; code: string; message: string } | null
  favoriteIds: Set<string>
  watchLaterIds: Set<string>
  onChangeKeywordAndSearch: (kw: string, type: SearchScope, order?: string) => void
  onChangeType: (type: SearchScope) => void
  onChangeOrder: (order: string) => void
  onChangePage: (page: number) => void
  onSelectVideo: (video: VideoSummary) => void
  onSelectAuthor: (mid: number) => void
  onToggleFavorite: (video: VideoSummary) => void
  onToggleWatchLater: (video: VideoSummary) => void
  onRetry: () => void
}

export function SearchView({
  keyword,
  searchType,
  order,
  page,
  data,
  loading,
  error,
  favoriteIds,
  watchLaterIds,
  onChangeKeywordAndSearch,
  onChangeType,
  onChangeOrder,
  onChangePage,
  onSelectVideo,
  onSelectAuthor,
  onToggleFavorite,
  onToggleWatchLater,
  onRetry,
}: SearchViewProps) {
  const [localInput, setLocalInput] = useState(keyword)
  const sortOptions =
    searchType === 'video'
      ? VIDEO_ORDERS
      : searchType === 'up' || searchType === 'user'
        ? USER_ORDERS
        : []

  const totalResults = data?.total_results ?? 0
  const totalPages = Math.max(1, data?.total_pages ?? 1)
  const resultCount =
    searchType === 'video'
      ? data?.videos.length ?? 0
      : searchType === 'bangumi'
        ? data?.bangumi.length ?? 0
        : data?.users.length ?? 0

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            {keyword ? `搜索：${keyword}` : '搜索'}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>对接 Bilibili 官方搜索接口</span>
            {data && (
              <Badge variant="outline" className="text-[11px] font-normal tabular-nums">
                约 {totalResults} 条结果{data.cached ? ' · 缓存' : ' · 实时'}
              </Badge>
            )}
          </p>
        </div>
      </div>

      {/* Inline quick search when opened directly via sidebar */}
      {!keyword && (
        <Card className="mb-6 p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = localInput.trim()
              if (trimmed) onChangeKeywordAndSearch(trimmed, searchType, order)
            }}
            className="flex flex-col gap-3 sm:flex-row"
          >
            <Input
              id="inline-search-input"
              value={localInput}
              onChange={(e) => setLocalInput(e.target.value)}
              placeholder="输入关键词搜索视频、UP 主、用户或番剧..."
              className="flex-1"
            />
            <Button id="btn-inline-search-submit" type="submit">
              <Search className="h-4 w-4" />
              搜索
            </Button>
          </form>
        </Card>
      )}

      {/* Search Type Tabs + Sort Controls */}
      <div className="mb-5 flex flex-col gap-3 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="搜索类型">
          {SEARCH_SCOPES.map((tab) => {
            const active = tab.id === searchType
            return (
              <button
                key={tab.id}
                id={`search-type-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeType(tab.id)}
                className={cn(
                  'cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors',
                  active
                    ? 'bg-foreground text-background'
                    : 'bg-secondary/80 text-secondary-foreground hover:bg-muted',
                )}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {sortOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {sortOptions.map((opt) => {
              const active = order === opt.id
              return (
                <button
                  key={opt.id}
                  id={`search-order-${opt.id}`}
                  type="button"
                  onClick={() => onChangeOrder(opt.id)}
                  className={cn(
                    'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Error State */}
      {error && !loading && (
        <Card id="search-error-card" className="mb-6 flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <AlertCircle className="h-4.5 w-4.5" />
            </span>
            <div>
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <span>搜索请求失败</span>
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

      {/* Results Area */}
      {keyword && loading && (
        <div className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, idx) => (
            <VideoCardSlot key={idx} index={idx} />
          ))}
        </div>
      )}

      {keyword && !loading && !error && data && resultCount === 0 && (
        <Card className="p-8 text-center text-sm text-muted-foreground">
          {searchType === 'bangumi'
            ? '当前接口未返回匹配的番剧结果（部分番剧受地区或版权权限限制）。'
            : '没有找到与关键词匹配的结果，可以尝试更换关键词或排序方式。'}
        </Card>
      )}

      {keyword && !loading && !error && data && resultCount > 0 && (
        <>
          {searchType === 'video' && (
            <div id="search-video-grid" className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {data.videos.map((video) => (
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
          )}

          {(searchType === 'up' || searchType === 'user') && (
            <div id="search-user-grid" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.users.map((user) => (
                <UserCard key={user.mid} user={user} onSelect={onSelectAuthor} />
              ))}
            </div>
          )}

          {searchType === 'bangumi' && (
            <div id="search-bangumi-grid" className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {data.bangumi.map((item) => (
                <BangumiCard key={item.season_id || item.media_id} item={item} />
              ))}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-3">
              <Button
                id="btn-search-prev"
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => onChangePage(page - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
                上一页
              </Button>
              <span className="text-xs text-muted-foreground tabular-nums">
                第 {page} / {totalPages} 页
              </span>
              <Button
                id="btn-search-next"
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => onChangePage(page + 1)}
              >
                下一页
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </>
      )}
    </main>
  )
}
