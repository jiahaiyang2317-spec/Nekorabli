import { useRef, useState } from 'react'
import {
  Download,
  Monitor,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import {
  DEFAULT_DANMAKU_SETTINGS,
  type DanmakuSettings,
} from '@/lib/danmaku'
import {
  buildLibraryBackup,
  DEFAULT_PLAYBACK_SETTINGS,
  parseLibraryBackup,
  type LocalLibraryBackup,
  type PlaybackSettings,
} from '@/lib/library'
import type { ThemePreference } from '@/lib/theme'
import { cn } from '@/lib/utils'
import type { HealthResponse } from '@/types/bilibili'

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2]

interface SettingsViewProps {
  themePref: ThemePreference
  playbackSettings: PlaybackSettings
  danmakuSettings: DanmakuSettings
  health: HealthResponse | null
  historyCount: number
  favoritesCount: number
  watchLaterCount: number
  onChangeThemePref: (pref: ThemePreference) => void
  onChangePlaybackSettings: (next: PlaybackSettings) => void
  onChangeDanmakuSettings: (next: DanmakuSettings) => void
  onImportBackup: (backup: LocalLibraryBackup) => void
  onResetPreferences: () => void
}

export function SettingsView({
  themePref,
  playbackSettings,
  danmakuSettings,
  health,
  historyCount,
  favoritesCount,
  watchLaterCount,
  onChangeThemePref,
  onChangePlaybackSettings,
  onChangeDanmakuSettings,
  onImportBackup,
  onResetPreferences,
}: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const handleExport = () => {
    const backup = buildLibraryBackup()
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nekorabli-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setFeedback('已导出本地收藏、历史、稍后观看与播放设置备份。')
  }

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const parsed = parseLibraryBackup(text)
      if (!parsed) {
        setFeedback('导入失败：备份文件格式无效。')
        return
      }
      onImportBackup(parsed)
      setFeedback(
        `已成功导入 ${parsed.favorites.length} 条收藏、${parsed.history.length} 条历史、${parsed.watchLater.length} 条稍后观看。`,
      )
    } catch {
      setFeedback('导入失败：无法读取所选文件。')
    } finally {
      e.target.value = ''
    }
  }

  const themeOptions: { id: ThemePreference; label: string; icon: typeof Sun }[] = [
    { id: 'system', label: '跟随系统', icon: Monitor },
    { id: 'light', label: '浅色', icon: Sun },
    { id: 'dark', label: '深色', icon: Moon },
  ]

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
          播放与偏好设置
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          所有偏好均保存在当前浏览器本地，无需注册或登录。
        </p>
      </div>

      {/* Appearance */}
      <Card className="p-5">
        <h2 className="text-sm font-semibold text-foreground">外观主题</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          可手动锁定浅色或深色模式，或自动跟随系统配色。
        </p>
        <div className="mt-3.5 grid grid-cols-3 gap-2 sm:max-w-md">
          {themeOptions.map((opt) => {
            const Icon = opt.icon
            const active = themePref === opt.id
            return (
              <button
                key={opt.id}
                id={`settings-theme-${opt.id}`}
                type="button"
                onClick={() => onChangeThemePref(opt.id)}
                className={cn(
                  'flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors',
                  active
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{opt.label}</span>
              </button>
            )
          })}
        </div>
      </Card>

      {/* Playback Defaults */}
      <Card className="flex flex-col gap-4 p-5">
        <div>
          <h2 className="text-sm font-semibold text-foreground">默认播放设置</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            打开视频时自动应用以下默认清晰度、倍速与续播行为。
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-foreground">默认清晰度</div>
            <div className="text-xs text-muted-foreground">
              授权账号后自动解锁 1080P+ DASH；匿名状态自动回落至官方允许的最高画质
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { qn: 80 as const, label: '1080P 高清' },
              { qn: 64 as const, label: '720P 高清' },
              { qn: 16 as const, label: '360P 流畅' },
            ].map((item) => (
              <button
                key={item.qn}
                id={`settings-quality-${item.qn}`}
                type="button"
                onClick={() =>
                  onChangePlaybackSettings({
                    ...playbackSettings,
                    defaultQuality: item.qn,
                  })
                }
                className={cn(
                  'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                  playbackSettings.defaultQuality === item.qn
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <Separator />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-foreground">播放协议（dash.js）</div>
            <div className="text-xs text-muted-foreground">
              智能模式会在授权或画质不降级时优先使用 DASH (dash.js) 音视频分离流
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'auto' as const, label: '智能推荐' },
              { id: 'dash' as const, label: 'DASH (dash.js)' },
              { id: 'mp4' as const, label: 'HTML5 MP4' },
            ].map((item) => (
              <button
                key={item.id}
                id={`settings-protocol-${item.id}`}
                type="button"
                onClick={() =>
                  onChangePlaybackSettings({
                    ...playbackSettings,
                    playbackProtocol: item.id,
                  })
                }
                className={cn(
                  'cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                  playbackSettings.playbackProtocol === item.id
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <Separator />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-foreground">默认倍速</div>
            <div className="text-xs text-muted-foreground">新打开视频时的初始播放速度</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                id={`settings-speed-${rate}`}
                type="button"
                onClick={() =>
                  onChangePlaybackSettings({
                    ...playbackSettings,
                    defaultSpeed: rate,
                  })
                }
                className={cn(
                  'cursor-pointer rounded-lg border px-2.5 py-1.5 font-mono text-xs font-medium transition-colors',
                  playbackSettings.defaultSpeed === rate
                    ? 'border-primary bg-accent text-accent-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>

        <Separator />

        <ToggleRow
          id="settings-toggle-autoresume"
          label="自动恢复播放进度"
          description="重新打开未看完的视频或分 P 时，自动跳转到上次停留位置"
          checked={playbackSettings.autoResume}
          onChange={(checked) =>
            onChangePlaybackSettings({ ...playbackSettings, autoResume: checked })
          }
        />

        <ToggleRow
          id="settings-toggle-autoplay"
          label="打开视频后自动播放"
          description="部分浏览器可能限制有声视频自动播放，此时可手动点击播放"
          checked={playbackSettings.autoPlay}
          onChange={(checked) =>
            onChangePlaybackSettings({ ...playbackSettings, autoPlay: checked })
          }
        />
      </Card>

      {/* Danmaku Defaults */}
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-foreground">弹幕默认偏好</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              与视频播放页下方的弹幕控制面板实时同步。
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onChangeDanmakuSettings(DEFAULT_DANMAKU_SETTINGS)
              onChangePlaybackSettings(DEFAULT_PLAYBACK_SETTINGS)
              setFeedback('已恢复默认播放与弹幕参数。')
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            恢复默认
          </Button>
        </div>

        <ToggleRow
          id="settings-toggle-danmaku"
          label="默认开启弹幕"
          description="关闭后视频播放器不再滚动显示弹幕"
          checked={danmakuSettings.enabled}
          onChange={(checked) =>
            onChangeDanmakuSettings({ ...danmakuSettings, enabled: checked })
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
          <label className="flex flex-col gap-2">
            <span className="flex justify-between text-muted-foreground">
              <span>透明度</span>
              <span className="font-mono text-foreground">{Math.round(danmakuSettings.opacity * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={danmakuSettings.opacity}
              onChange={(e) =>
                onChangeDanmakuSettings({ ...danmakuSettings, opacity: Number(e.target.value) })
              }
              className="h-1.5 cursor-pointer accent-primary"
            />
          </label>
          <label className="flex flex-col gap-2">
            <span className="flex justify-between text-muted-foreground">
              <span>滚动速度</span>
              <span className="font-mono text-foreground">{danmakuSettings.speed.toFixed(1)}x</span>
            </span>
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.1}
              value={danmakuSettings.speed}
              onChange={(e) =>
                onChangeDanmakuSettings({ ...danmakuSettings, speed: Number(e.target.value) })
              }
              className="h-1.5 cursor-pointer accent-primary"
            />
          </label>
          <div className="flex flex-col gap-2">
            <span className="text-muted-foreground">密度</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-0.5">
              {(
                [
                  { id: 'low', label: '稀疏' },
                  { id: 'normal', label: '适中' },
                  { id: 'high', label: '密集' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeDanmakuSettings({ ...danmakuSettings, density: opt.id })}
                  className={cn(
                    'cursor-pointer rounded-md py-1 text-center font-medium transition-colors',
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
        </div>
      </Card>

      {/* Account Auth Read-only Info */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-primary" />
            <h2 className="text-sm font-semibold text-foreground">Bilibili 授权状态（只读）</h2>
          </div>
          <Badge variant={health?.proxy.cookie_configured ? 'accent' : 'outline'}>
            {health?.proxy.cookie_configured ? '服务端已配置 Cookie' : '当前匿名模式'}
          </Badge>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          为确保账号安全，前端不收集也不保存任何敏感 Cookie。若需完整投稿列表、发表评论或更高画质，请仅在本地自托管后端的环境变量 <code className="font-mono">BILIBILI_COOKIE</code> 中自行配置（参见 <code className="font-mono">backend/.env.example</code>）。
        </p>
      </Card>

      {/* Local Data Backup */}
      <Card className="p-5">
        <h2 className="text-sm font-semibold text-foreground">本地数据与备份</h2>
        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
          当前已存储：收藏 {favoritesCount} 条 · 历史 {historyCount} 条 · 稍后观看 {watchLaterCount} 条
        </p>
        <div className="mt-3.5 flex flex-wrap gap-2">
          <Button id="btn-export-backup" type="button" size="sm" variant="outline" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            导出 JSON 备份
          </Button>
          <Button
            id="btn-import-backup"
            type="button"
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            导入备份
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => void handleImportFile(e)}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              onResetPreferences()
              setFeedback('已重置全部默认播放与主题设置（不影响收藏和历史）。')
            }}
          >
            重置偏好设置
          </Button>
        </div>
        {feedback && <p className="mt-2.5 text-xs text-primary">{feedback}</p>}
      </Card>
    </main>
  )
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="text-sm font-medium text-foreground">{label}</div>
        <div className="text-xs text-muted-foreground">{description}</div>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors',
          checked ? 'bg-primary' : 'bg-input',
        )}
      >
        <span
          className={cn(
            'inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform',
            checked ? 'translate-x-5.5' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  )
}
