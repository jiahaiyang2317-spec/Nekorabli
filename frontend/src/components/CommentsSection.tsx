import { useState } from 'react'
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  Send,
  ThumbsUp,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ApiClientError, fetchSubReplies, postComment } from '@/lib/api'
import { formatCount, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CommentItem, CommentsResponse } from '@/types/bilibili'

interface CommentsSectionProps {
  bvid: string
  data: CommentsResponse | null
  sort: 'hot' | 'new'
  loading: boolean
  loadingMore: boolean
  error: string | null
  onChangeSort: (sort: 'hot' | 'new') => void
  onLoadMore: () => void
  onRetry: () => void
  onSelectAuthor: (mid: number) => void
  onCommentPosted: () => void
}

export function CommentsSection({
  bvid,
  data,
  sort,
  loading,
  loadingMore,
  error,
  onChangeSort,
  onLoadMore,
  onRetry,
  onSelectAuthor,
  onCommentPosted,
}: CommentsSectionProps) {
  const [draft, setDraft] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [postFeedback, setPostFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const canPost = data?.can_post ?? false
  const totalCount = data?.total_count ?? 0
  const allComments = [
    ...(data?.top_comments ?? []),
    ...(data?.items ?? []),
  ]

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed || !canPost || submitting) return
    setSubmitting(true)
    setPostFeedback(null)
    try {
      await postComment(bvid, trimmed)
      setDraft('')
      setPostFeedback({ kind: 'ok', text: '评论发布成功，正在刷新列表。' })
      onCommentPosted()
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : '发表评论失败'
      setPostFeedback({ kind: 'err', text: msg })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section id="watch-comments-section" aria-label="视频评论" className="mt-2">
      {/* Header + Sort */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-foreground">评论</h2>
          {data && (
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {formatCount(totalCount)}
            </span>
          )}
          {data?.cached && (
            <Badge variant="outline" className="text-[10px] font-normal">
              缓存
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            id="comments-sort-hot"
            type="button"
            onClick={() => onChangeSort('hot')}
            className={cn(
              'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
              sort === 'hot'
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            热门
          </button>
          <button
            id="comments-sort-new"
            type="button"
            onClick={() => onChangeSort('new')}
            className={cn(
              'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
              sort === 'new'
                ? 'bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            最新
          </button>
        </div>
      </div>

      {/* Composer */}
      <Card className="mb-5 p-3.5">
        <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
          <textarea
            id="comment-composer-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            maxLength={1000}
            disabled={!canPost || submitting}
            placeholder={
              canPost
                ? '写下你的评论...'
                : '当前为匿名浏览模式，后端未配置授权 Cookie（SESSDATA / bili_jct），暂不可发表评论。'
            }
            className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              {canPost ? (
                <span>{draft.length} / 1000</span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Lock className="h-3 w-3" />
                  仅在配置本人授权 Cookie 时启用发言
                </span>
              )}
            </div>
            <Button
              id="btn-comment-submit"
              type="submit"
              size="sm"
              disabled={!canPost || !draft.trim() || submitting}
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              发表评论
            </Button>
          </div>
          {postFeedback && (
            <p
              className={cn(
                'text-xs',
                postFeedback.kind === 'ok' ? 'text-primary' : 'text-destructive',
              )}
            >
              {postFeedback.text}
            </p>
          )}
        </form>
      </Card>

      {/* Error State */}
      {error && !loading && (
        <Card id="comments-error-card" className="mb-4 flex items-center justify-between gap-3 p-4">
          <div className="flex items-start gap-2.5 text-xs text-muted-foreground">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <span>评论加载失败：{error}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </Button>
        </Card>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-4">
          {Array.from({ length: 4 }, (_, idx) => (
            <div key={idx} className="flex animate-pulse gap-3">
              <div className="h-9 w-9 shrink-0 rounded-full bg-muted" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-28 rounded bg-muted" />
                <div className="h-3.5 w-full rounded bg-muted" />
                <div className="h-3 w-2/3 rounded bg-muted" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Comment List */}
      {!loading && allComments.length > 0 && (
        <div id="comments-list" className="divide-y divide-border">
          {allComments.map((comment) => (
            <CommentRow
              key={`${comment.is_pinned ? 'top' : 'item'}:${comment.rpid}`}
              bvid={bvid}
              comment={comment}
              onSelectAuthor={onSelectAuthor}
            />
          ))}
        </div>
      )}

      {!loading && !error && data && allComments.length === 0 && (
        <Card className="p-6 text-center text-xs text-muted-foreground">
          暂无可显示的评论。
        </Card>
      )}

      {/* Load More */}
      {!loading && data && !data.is_end && allComments.length > 0 && (
        <div className="mt-5 flex justify-center">
          <Button
            id="btn-comments-load-more"
            type="button"
            variant="outline"
            size="sm"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="min-w-36"
          >
            {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {loadingMore ? '加载中...' : '加载更多评论'}
          </Button>
        </div>
      )}
    </section>
  )
}

function CommentRow({
  bvid,
  comment,
  onSelectAuthor,
  isSub = false,
}: {
  bvid: string
  comment: CommentItem
  onSelectAuthor: (mid: number) => void
  isSub?: boolean
}) {
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [subItems, setSubItems] = useState<CommentItem[]>([])
  const [subPage, setSubPage] = useState(0)
  const [subTotal, setSubTotal] = useState(comment.rcount)
  const [loadingSub, setLoadingSub] = useState(false)
  const [subError, setSubError] = useState<string | null>(null)

  const displayTime = comment.time_desc || formatRelativeTime(comment.ctime)
  const initialChar = comment.uname.trim().slice(0, 1) || 'U'

  const loadSubPage = async (nextPage: number) => {
    setLoadingSub(true)
    setSubError(null)
    try {
      const res = await fetchSubReplies(bvid, comment.rpid, nextPage, 10)
      setSubItems((prev) => {
        if (nextPage === 1) return res.items
        const seen = new Set(prev.map((i) => i.rpid))
        return [...prev, ...res.items.filter((i) => !seen.has(i.rpid))]
      })
      setSubPage(nextPage)
      setSubTotal(res.total_count || comment.rcount)
      setExpanded(true)
    } catch (err) {
      setSubError(err instanceof Error ? err.message : '加载回复失败')
    } finally {
      setLoadingSub(false)
    }
  }

  return (
    <article className={cn('flex items-start gap-3', isSub ? 'py-2' : 'py-4')}>
      <button
        type="button"
        disabled={comment.mid <= 0}
        onClick={() => onSelectAuthor(comment.mid)}
        className={cn(
          'mt-0.5 shrink-0 self-start rounded-full',
          comment.mid > 0 && 'cursor-pointer',
        )}
      >
        {comment.avatar && !avatarFailed ? (
          <img
            key={comment.avatar}
            src={comment.avatar}
            alt={comment.uname}
            loading="eager"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className={cn(
              'rounded-full border border-border object-cover bg-muted',
              isSub ? 'h-6 w-6' : 'h-9 w-9',
            )}
          />
        ) : (
          <span
            className={cn(
              'inline-flex items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground',
              isSub ? 'h-6 w-6 text-[10px]' : 'h-9 w-9 text-xs',
            )}
          >
            {initialChar}
          </span>
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={comment.mid <= 0}
            onClick={() => onSelectAuthor(comment.mid)}
            className={cn(
              'text-xs font-semibold text-foreground',
              comment.mid > 0 && 'cursor-pointer hover:text-primary',
            )}
          >
            {comment.uname || '未知用户'}
          </button>
          {comment.level > 0 && (
            <Badge variant="outline" className="px-1.5 py-0 font-mono text-[9.5px]">
              LV{comment.level}
            </Badge>
          )}
          {comment.is_pinned && (
            <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
              置顶
            </Badge>
          )}
        </div>

        <p className="mt-1.5 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-foreground/92">
          {comment.message}
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-4 text-[11.5px] text-muted-foreground tabular-nums">
          {displayTime && <span>{displayTime}</span>}
          <span className="inline-flex items-center gap-1">
            <ThumbsUp className="h-3 w-3" />
            {formatCount(comment.like)}
          </span>
          {!isSub && comment.rcount > 0 && (
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="h-3 w-3" />
              {comment.rcount}
            </span>
          )}
        </div>

        {/* Sub-replies preview / expandable thread */}
        {!isSub && comment.rcount > 0 && (
          <div className="mt-2.5 rounded-xl bg-muted/55 px-3 py-2">
            {!expanded && comment.sub_replies.length > 0 && (
              <div className="divide-y divide-border/60">
                {comment.sub_replies.slice(0, 2).map((sub) => (
                  <CommentRow
                    key={sub.rpid}
                    bvid={bvid}
                    comment={sub}
                    onSelectAuthor={onSelectAuthor}
                    isSub
                  />
                ))}
              </div>
            )}

            {expanded && (
              <div className="divide-y divide-border/60">
                {subItems.map((sub) => (
                  <CommentRow
                    key={sub.rpid}
                    bvid={bvid}
                    comment={sub}
                    onSelectAuthor={onSelectAuthor}
                    isSub
                  />
                ))}
              </div>
            )}

            {subError && (
              <p className="mt-1 text-xs text-destructive">{subError}</p>
            )}

            <div className="mt-1.5 flex items-center gap-3 text-xs">
              {!expanded ? (
                <button
                  type="button"
                  onClick={() => void loadSubPage(1)}
                  disabled={loadingSub}
                  className="inline-flex cursor-pointer items-center gap-1 font-medium text-primary hover:underline"
                >
                  {loadingSub ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  展开全部 {subTotal} 条回复
                </button>
              ) : (
                <>
                  {subItems.length < subTotal && (
                    <button
                      type="button"
                      onClick={() => void loadSubPage(subPage + 1)}
                      disabled={loadingSub}
                      className="inline-flex cursor-pointer items-center gap-1 font-medium text-primary hover:underline"
                    >
                      {loadingSub && <Loader2 className="h-3 w-3 animate-spin" />}
                      加载更多回复
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground hover:text-foreground"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                    收起
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  )
}
