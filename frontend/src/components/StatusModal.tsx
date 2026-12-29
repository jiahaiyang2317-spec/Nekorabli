import { CheckCircle2, RefreshCw, Server, ShieldCheck, X } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import type { HealthResponse } from '@/types/bilibili'

export interface FeedProbeResult {
  status: 'idle' | 'loading' | 'error' | 'ok'
  httpStatus?: number
  code?: string
  message?: string
  itemCount?: number
  source?: string
  cached?: boolean
}

interface StatusModalProps {
  open: boolean
  onClose: () => void
  health: HealthResponse | null
  healthState: 'loading' | 'online' | 'offline'
  healthError: string | null
  feedProbe: FeedProbeResult
  onRefreshHealth: () => void
  onProbeFeed: () => void
}

export function StatusModal({
  open,
  onClose,
  health,
  healthState,
  healthError,
  feedProbe,
  onRefreshHealth,
  onProbeFeed,
}: StatusModalProps) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-modal-title"
    >
      <button
        type="button"
        aria-label="关闭状态面板"
        className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <Server className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 id="status-modal-title" className="text-base font-semibold text-foreground">
                Rust 后端代理状态
              </h2>
              <p className="text-xs text-muted-foreground">
                实时读取 <code className="font-mono">/api/health</code> 与{' '}
                <code className="font-mono">/api/feed</code>
              </p>
            </div>
          </div>

          <Button
            id="btn-close-status-modal"
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <Separator className="my-4" />

        {healthState === 'online' && health ? (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <InfoCell label="服务名称" value={health.service} mono />
            <InfoCell label="当前阶段" value={`第 ${health.phase} 阶段 · v${health.version}`} />
            <InfoCell label="运行时长" value={`${health.uptime_secs}s`} mono />
            <InfoCell label="请求超时" value={`${health.proxy.timeout_secs}s`} mono />
            <InfoCell
              label="限流阈值"
              value={`${health.proxy.rate_limit_per_sec}/s（突发 ${health.proxy.rate_limit_burst}）`}
              mono
            />
            <InfoCell label="缓存 TTL" value={`${health.proxy.cache_ttl_secs}s`} mono />

            <div className="col-span-2 grid grid-cols-3 gap-2">
              <FeatureChip label="推荐流" enabled={health.features.recommendation_feed} />
              <FeatureChip label="搜索" enabled={health.features.search} />
              <FeatureChip label="UP 主" enabled={health.features.up_profile} />
              <FeatureChip label="视频播放" enabled={health.features.video_playback} />
              <FeatureChip label="评论" enabled={health.features.comments} />
              <FeatureChip label="弹幕" enabled={health.features.danmaku} />
            </div>

            <div className="col-span-2 flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2.5">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Cookie 托管状态（仅服务端持有）
              </span>
              <Badge variant={health.proxy.cookie_configured ? 'accent' : 'outline'}>
                {health.proxy.cookie_configured ? '已配置' : '未配置'}
              </Badge>
            </div>
          </div>
        ) : healthState === 'loading' ? (
          <p className="py-4 text-sm text-muted-foreground">正在连接 Rust 后端...</p>
        ) : (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            无法连接后端服务：{healthError ?? '请确认 Rust 后端已在 3001 端口启动'}
          </div>
        )}

        <div className="mt-4 rounded-xl border border-border bg-background p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-medium text-foreground">
              GET /api/feed
            </span>
            <Button
              id="btn-modal-probe-feed"
              type="button"
              variant="outline"
              size="sm"
              onClick={onProbeFeed}
              disabled={feedProbe.status === 'loading'}
            >
              {feedProbe.status === 'loading' ? '探测中...' : '发送探测'}
            </Button>
          </div>
          {feedProbe.status === 'ok' && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs leading-relaxed text-muted-foreground">
              <Badge variant="accent" className="font-mono text-[10px]">
                HTTP {feedProbe.httpStatus}
              </Badge>
              <span>
                返回 {feedProbe.itemCount} 条真实视频（{feedProbe.source} ·{' '}
                {feedProbe.cached ? '缓存命中' : '实时请求'}）
              </span>
            </div>
          )}
          {feedProbe.status === 'error' && (
            <div className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
              <Badge variant="outline" className="mr-2 font-mono text-[10px]">
                HTTP {feedProbe.httpStatus ?? 'ERR'} · {feedProbe.code}
              </Badge>
              <span>{feedProbe.message}</span>
            </div>
          )}
          {feedProbe.status === 'idle' && (
            <p className="mt-2 text-xs text-muted-foreground">
              点击“发送探测”可实时验证 `/api/feed` 的响应状态与缓存命中情况。
            </p>
          )}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <Button
            id="btn-refresh-health"
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefreshHealth}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新状态
          </Button>
          <Button type="button" size="sm" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </div>
  )
}

function InfoCell({
  label,
  value,
  mono = false,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="rounded-xl border border-border bg-background px-3 py-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={mono ? 'mt-0.5 font-mono text-xs font-medium text-foreground' : 'mt-0.5 text-xs font-medium text-foreground'}>
        {value}
      </div>
    </div>
  )
}

function FeatureChip({ label, enabled }: { label: string; enabled: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-border bg-background px-2.5 py-2 text-xs">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <CheckCircle2 className={enabled ? 'h-3.5 w-3.5 text-primary' : 'h-3.5 w-3.5 text-muted-foreground/40'} />
        {label}
      </span>
      <span className={enabled ? 'font-medium text-primary' : 'text-muted-foreground'}>
        {enabled ? '就绪' : '待定'}
      </span>
    </div>
  )
}
