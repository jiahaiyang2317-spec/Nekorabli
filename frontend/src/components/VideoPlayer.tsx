import { useEffect, useRef, useState } from 'react'
import * as dashjs from 'dashjs'
import {
  AlertCircle,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react'

import { DanmakuLayer } from '@/components/DanmakuLayer'
import { Button } from '@/components/ui/button'
import type { DanmakuSettings } from '@/lib/danmaku'
import { formatDuration } from '@/lib/format'
import {
  clearVideoProgress,
  loadVideoProgress,
  saveVideoProgress,
} from '@/lib/progress'
import { cn } from '@/lib/utils'
import type { DanmakuItem, PlayurlResponse } from '@/types/bilibili'

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2]

interface VideoPlayerProps {
  bvid: string
  cid: number
  poster?: string
  playurl: PlayurlResponse | null
  danmakuItems: DanmakuItem[]
  danmakuSettings: DanmakuSettings
  defaultSpeed?: number
  autoResume?: boolean
  autoPlay?: boolean
  onToggleDanmaku: () => void
  loading: boolean
  error: string | null
  onChangeQuality: (qn: number) => void
  onRetry: () => void
}

export function VideoPlayer({
  bvid,
  cid,
  poster,
  playurl,
  danmakuItems,
  danmakuSettings,
  defaultSpeed = 1,
  autoResume = true,
  autoPlay = false,
  onToggleDanmaku,
  loading,
  error,
  onChangeQuality,
  onRetry,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const dashPlayerRef = useRef<dashjs.MediaPlayerClass | null>(null)
  const pendingRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null)
  const lastSavedAtRef = useRef(0)
  const prevTimeRef = useRef(0)

  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [seekEpoch, setSeekEpoch] = useState(0)
  const [duration, setDuration] = useState(0)
  const [bufferedEnd, setBufferedEnd] = useState(0)
  const [volume, setVolume] = useState(0.85)
  const [muted, setMuted] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(defaultSpeed)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [showSpeedMenu, setShowSpeedMenu] = useState(false)
  const [showQualityMenu, setShowQualityMenu] = useState(false)
  const [resumeHintSecs, setResumeHintSecs] = useState<number | null>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const isDash = playurl?.format === 'dash' && Boolean(playurl.mpd_url)
  const currentSrc = playurl?.stream_url ?? ''

  // Initialize / tear down dash.js for DASH MPD streams.
  useEffect(() => {
    const video = videoRef.current
    if (!video || !isDash || !playurl?.mpd_url || loading || error) {
      if (dashPlayerRef.current) {
        dashPlayerRef.current.destroy()
        dashPlayerRef.current = null
      }
      return
    }

    const player = dashjs.MediaPlayer().create()
    player.updateSettings({
      streaming: {
        buffer: {
          fastSwitchEnabled: true,
        },
        abr: {
          autoSwitchBitrate: {
            video: false,
            audio: true,
          },
        },
      },
    })
    player.on(dashjs.MediaPlayer.events.ERROR, () => {
      setMediaError('DASH 流解析或解码失败（可尝试切换为 MP4 兼容模式）')
      setBuffering(false)
      setPlaying(false)
    })
    player.initialize(video, playurl.mpd_url, false)
    dashPlayerRef.current = player

    return () => {
      player.destroy()
      if (dashPlayerRef.current === player) {
        dashPlayerRef.current = null
      }
    }
  }, [isDash, playurl?.mpd_url, loading, error])

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current)
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const video = videoRef.current
      if (!video) return

      if (event.key === ' ') {
        event.preventDefault()
        if (video.paused) void video.play()
        else video.pause()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        const target = Math.min(video.duration || Infinity, video.currentTime + 5)
        video.currentTime = target
        prevTimeRef.current = target
        setCurrentTime(target)
        setSeekEpoch((e) => e + 1)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        const target = Math.max(0, video.currentTime - 5)
        video.currentTime = target
        prevTimeRef.current = target
        setCurrentTime(target)
        setSeekEpoch((e) => e + 1)
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault()
        if (document.fullscreenElement === containerRef.current) {
          void document.exitFullscreen()
        } else {
          void containerRef.current?.requestFullscreen()
        }
      } else if (event.key.toLowerCase() === 'm') {
        video.muted = !video.muted
        setMuted(video.muted)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    const handleUnload = () => {
      const video = videoRef.current
      if (video && video.duration > 0) {
        saveVideoProgress(bvid, cid, video.currentTime, video.duration)
      }
    }
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      handleUnload()
      window.removeEventListener('beforeunload', handleUnload)
    }
  }, [bvid, cid])

  const handleLoadedMetadata = () => {
    const video = videoRef.current
    if (!video) return
    setDuration(video.duration || 0)
    video.volume = volume
    video.muted = muted
    video.playbackRate = playbackRate
    setMediaError(null)

    if (pendingRestoreRef.current) {
      const { time, shouldPlay } = pendingRestoreRef.current
      pendingRestoreRef.current = null
      const restored = Math.min(time, Math.max(0, video.duration - 1))
      video.currentTime = restored
      prevTimeRef.current = restored
      setCurrentTime(restored)
      setSeekEpoch((e) => e + 1)
      if (shouldPlay) void video.play().catch(() => {})
      return
    }

    if (autoResume) {
      const saved = loadVideoProgress(bvid, cid)
      if (saved && saved.time >= 5 && saved.time < (video.duration || Infinity) - 5) {
        video.currentTime = saved.time
        prevTimeRef.current = saved.time
        setCurrentTime(saved.time)
        setSeekEpoch((e) => e + 1)
        setResumeHintSecs(saved.time)
      } else {
        setResumeHintSecs(null)
      }
    } else {
      setResumeHintSecs(null)
    }

    if (autoPlay) {
      void video.play().catch(() => {})
    }
  }

  const handleTimeUpdate = () => {
    const video = videoRef.current
    if (!video) return
    const nextTime = video.currentTime
    if (Math.abs(nextTime - prevTimeRef.current) > 1.5) {
      setSeekEpoch((e) => e + 1)
    }
    prevTimeRef.current = nextTime
    setCurrentTime(nextTime)
    if (video.buffered.length > 0) {
      setBufferedEnd(video.buffered.end(video.buffered.length - 1))
    }

    const now = Date.now()
    if (now - lastSavedAtRef.current >= 3000 && video.duration > 0) {
      lastSavedAtRef.current = now
      saveVideoProgress(bvid, cid, nextTime, video.duration)
    }
  }

  const handleTogglePlay = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      void video.play().catch((err) => {
        setMediaError(err instanceof Error ? err.message : '浏览器阻止了播放')
      })
    } else {
      video.pause()
      saveVideoProgress(bvid, cid, video.currentTime, video.duration)
    }
  }

  const handleSeek = (value: number) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = value
    prevTimeRef.current = value
    setCurrentTime(value)
    setSeekEpoch((e) => e + 1)
    saveVideoProgress(bvid, cid, value, video.duration)
  }

  const handleSwitchQuality = (qn: number) => {
    setShowQualityMenu(false)
    if (!playurl || qn === playurl.current_qn) return
    const video = videoRef.current
    if (video) {
      pendingRestoreRef.current = {
        time: video.currentTime,
        shouldPlay: !video.paused,
      }
    }
    onChangeQuality(qn)
  }

  const handleSelectSpeed = (rate: number) => {
    setPlaybackRate(rate)
    setShowSpeedMenu(false)
    setSeekEpoch((e) => e + 1)
    if (videoRef.current) {
      videoRef.current.playbackRate = rate
    }
  }

  const handleToggleMute = () => {
    const video = videoRef.current
    if (!video) return
    const nextMuted = !muted
    video.muted = nextMuted
    setMuted(nextMuted)
  }

  const handleVolumeChange = (nextVolume: number) => {
    const video = videoRef.current
    setVolume(nextVolume)
    if (video) {
      video.volume = nextVolume
      const nextMuted = nextVolume === 0
      video.muted = nextMuted
      setMuted(nextMuted)
    }
  }

  const handleToggleFullscreen = () => {
    if (document.fullscreenElement === containerRef.current) {
      void document.exitFullscreen()
    } else {
      void containerRef.current?.requestFullscreen()
    }
  }

  const handlePip = () => {
    const video = videoRef.current
    if (!video || !document.pictureInPictureEnabled) return
    if (document.pictureInPictureElement === video) {
      void document.exitPictureInPicture()
    } else {
      void video.requestPictureInPicture().catch(() => {})
    }
  }

  const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0
  const bufferedPct = duration > 0 ? (bufferedEnd / duration) * 100 : 0
  const currentQualityLabel =
    playurl?.qualities.find((q) => q.qn === playurl.current_qn)?.label ??
    `${playurl?.current_qn ?? 64}`

  return (
    <div
      ref={containerRef}
      id="video-player-container"
      className="group relative aspect-video w-full overflow-hidden rounded-xl bg-black text-white shadow-sm select-none"
      onClick={() => {
        setShowSpeedMenu(false)
        setShowQualityMenu(false)
      }}
    >
      {poster && !playing && currentTime < 0.5 && (
        <img
          src={poster}
          alt=""
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
      )}

      {currentSrc && !loading && !error && (
        <video
          key={`${isDash ? 'dash' : 'mp4'}:${currentSrc}`}
          ref={videoRef}
          id="nekorabli-video-element"
          src={isDash ? undefined : currentSrc}
          playsInline
          preload="metadata"
          onClick={(e) => {
            e.stopPropagation()
            setShowSpeedMenu(false)
            setShowQualityMenu(false)
            handleTogglePlay()
          }}
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onSeeked={() => setSeekEpoch((e) => e + 1)}
          onPlay={() => {
            setPlaying(true)
            setBuffering(false)
          }}
          onPause={() => {
            setPlaying(false)
            if (videoRef.current) {
              saveVideoProgress(bvid, cid, videoRef.current.currentTime, videoRef.current.duration)
            }
          }}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => setBuffering(false)}
          onCanPlay={() => setBuffering(false)}
          onEnded={() => {
            setPlaying(false)
            clearVideoProgress(bvid, cid)
          }}
          onError={() => {
            setMediaError('视频流加载失败或编码不受当前浏览器支持')
            setBuffering(false)
            setPlaying(false)
          }}
          className="h-full w-full cursor-pointer object-contain bg-black"
        />
      )}

      {/* Time-Synced Danmaku Overlay */}
      <DanmakuLayer
        items={danmakuItems}
        currentTime={currentTime}
        playing={playing}
        playbackRate={playbackRate}
        seekEpoch={seekEpoch}
        settings={danmakuSettings}
      />

      {(loading || buffering) && !error && !mediaError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
          <Loader2 className="h-9 w-9 animate-spin text-white/90" />
        </div>
      )}

      {(error || mediaError) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 p-6 text-center">
          <AlertCircle className="h-8 w-8 text-red-400" />
          <p className="max-w-md text-sm text-white/90">{error ?? mediaError}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="border-white/25 bg-white/10 text-white hover:bg-white/20"
            onClick={(e) => {
              e.stopPropagation()
              setMediaError(null)
              onRetry()
            }}
          >
            重新加载
          </Button>
        </div>
      )}

      {!playing && !loading && !buffering && !error && !mediaError && currentSrc && (
        <button
          type="button"
          aria-label="播放视频"
          onClick={(e) => {
            e.stopPropagation()
            handleTogglePlay()
          }}
          className="absolute inset-0 m-auto flex h-16 w-16 cursor-pointer items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-transform hover:scale-105 hover:bg-black/70"
        >
          <Play className="ml-0.5 h-7 w-7 fill-current" />
        </button>
      )}

      {resumeHintSecs !== null && (
        <div
          id="player-resume-hint"
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-16 left-3 flex items-center gap-2 rounded-lg bg-black/78 px-3 py-1.5 text-xs text-white backdrop-blur-sm"
        >
          <span>已从 {formatDuration(resumeHintSecs)} 继续播放</span>
          <button
            type="button"
            onClick={() => {
              clearVideoProgress(bvid, cid)
              setResumeHintSecs(null)
              handleSeek(0)
            }}
            className="inline-flex cursor-pointer items-center gap-1 font-medium text-teal-300 hover:underline"
          >
            <RotateCcw className="h-3 w-3" />
            从头播放
          </button>
        </div>
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 bg-gradient-to-t from-black/88 via-black/55 to-transparent px-3 pt-8 pb-2.5"
      >
        <div className="relative flex h-4 items-center">
          <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/25">
            <div
              className="absolute inset-y-0 left-0 bg-white/35"
              style={{ width: `${bufferedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-teal-400"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            id="player-seek-range"
            type="range"
            min={0}
            max={duration || 1}
            step={0.5}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="播放进度"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        <div className="flex items-center justify-between gap-1.5 text-xs sm:gap-2">
          <div className="flex min-w-0 items-center gap-1 sm:gap-2.5">
            <button
              id="btn-player-toggle-play"
              type="button"
              onClick={handleTogglePlay}
              aria-label={playing ? '暂停' : '播放'}
              className="shrink-0 cursor-pointer rounded p-1 text-white/95 hover:bg-white/15"
            >
              {playing ? (
                <Pause className="h-4.5 w-4.5 fill-current" />
              ) : (
                <Play className="h-4.5 w-4.5 fill-current" />
              )}
            </button>

            <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] text-white/90 tabular-nums sm:text-[11.5px]">
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </span>

            <div className="hidden items-center gap-1.5 sm:flex">
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? '取消静音' : '静音'}
                className="cursor-pointer rounded p-1 text-white/90 hover:bg-white/15"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="音量"
                className="h-1 w-16 cursor-pointer accent-teal-400"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
            {/* Quick Danmaku Toggle */}
            <button
              id="btn-player-danmaku-toggle"
              type="button"
              onClick={onToggleDanmaku}
              aria-label={danmakuSettings.enabled ? '关闭弹幕' : '开启弹幕'}
              className={cn(
                'shrink-0 whitespace-nowrap cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors sm:px-2',
                danmakuSettings.enabled
                  ? 'bg-teal-500/30 text-teal-200 hover:bg-teal-500/40'
                  : 'text-white/60 hover:bg-white/15 hover:text-white',
              )}
            >
              弹
            </button>

            {playurl && playurl.qualities.length > 0 && (
              <div className="relative shrink-0">
                <button
                  id="btn-player-quality"
                  type="button"
                  onClick={() => {
                    setShowQualityMenu((v) => !v)
                    setShowSpeedMenu(false)
                  }}
                  className="whitespace-nowrap cursor-pointer rounded px-1.5 py-1 text-[10.5px] font-medium text-white/95 hover:bg-white/15 sm:px-2 sm:text-[11.5px]"
                >
                  {currentQualityLabel}
                </button>
                {showQualityMenu && (
                  <div className="absolute right-0 bottom-9 z-20 min-w-[108px] rounded-lg border border-white/15 bg-zinc-900/95 p-1 shadow-xl backdrop-blur-md">
                    {playurl.qualities.map((q) => (
                      <button
                        key={q.qn}
                        type="button"
                        onClick={() => handleSwitchQuality(q.qn)}
                        className={cn(
                          'flex w-full cursor-pointer items-center justify-between rounded px-2.5 py-1.5 text-left text-xs transition-colors',
                          q.qn === playurl.current_qn
                            ? 'bg-teal-500/20 font-medium text-teal-300'
                            : 'text-white/85 hover:bg-white/10',
                        )}
                      >
                        <span>{q.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="relative shrink-0">
              <button
                id="btn-player-speed"
                type="button"
                onClick={() => {
                  setShowSpeedMenu((v) => !v)
                  setShowQualityMenu(false)
                }}
                className="whitespace-nowrap cursor-pointer rounded px-1.5 py-1 font-mono text-[10.5px] font-medium text-white/95 hover:bg-white/15 sm:px-2 sm:text-[11.5px]"
              >
                {playbackRate === 1 ? '倍速' : `${playbackRate}x`}
              </button>
              {showSpeedMenu && (
                <div className="absolute right-0 bottom-9 z-20 min-w-[76px] rounded-lg border border-white/15 bg-zinc-900/95 p-1 shadow-xl backdrop-blur-md">
                  {SPEED_OPTIONS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => handleSelectSpeed(rate)}
                      className={cn(
                        'block w-full cursor-pointer rounded px-2.5 py-1.5 text-center font-mono text-xs transition-colors',
                        rate === playbackRate
                          ? 'bg-teal-500/20 font-medium text-teal-300'
                          : 'text-white/85 hover:bg-white/10',
                      )}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              )}
            </div>

            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                onClick={handlePip}
                aria-label="画中画"
                className="hidden shrink-0 cursor-pointer rounded p-1 text-white/90 hover:bg-white/15 sm:inline-flex"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            )}

            <button
              id="btn-player-fullscreen"
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? '退出全屏' : '全屏'}
              className="shrink-0 cursor-pointer rounded p-1 text-white/95 hover:bg-white/15"
            >
              {isFullscreen ? (
                <Minimize className="h-4.5 w-4.5" />
              ) : (
                <Maximize className="h-4.5 w-4.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
