import { useMemo } from 'react'

import type { DanmakuSettings } from '@/lib/danmaku'
import type { DanmakuItem } from '@/types/bilibili'

interface DanmakuLayerProps {
  items: DanmakuItem[]
  currentTime: number
  playing: boolean
  playbackRate: number
  seekEpoch: number
  settings: DanmakuSettings
}

interface AssignedDanmaku extends DanmakuItem {
  lane: number
  kind: 'scroll' | 'top' | 'bottom'
}

const LANE_COUNT_MAP = {
  low: 4,
  normal: 8,
  high: 12,
} as const

const TOP_BOTTOM_LANE_CAP = 3
const STATIC_DURATION_SECS = 4

export function DanmakuLayer({
  items,
  currentTime,
  playing,
  playbackRate,
  seekEpoch,
  settings,
}: DanmakuLayerProps) {
  const effectiveSpeed = Math.max(0.25, settings.speed * Math.max(0.5, playbackRate))
  const scrollDurationSecs = 10 / Math.max(0.5, settings.speed)
  const effectiveScrollWindow = 10 / effectiveSpeed
  const maxLanes = LANE_COUNT_MAP[settings.density]

  // Assign lanes deterministically when danmaku list or density/speed changes so scrolling items never jump vertically.
  const assigned = useMemo<AssignedDanmaku[]>(() => {
    const scrollLaneReady = new Array<number>(maxLanes).fill(-Infinity)
    const topLaneReady = new Array<number>(TOP_BOTTOM_LANE_CAP).fill(-Infinity)
    const bottomLaneReady = new Array<number>(TOP_BOTTOM_LANE_CAP).fill(-Infinity)
    const out: AssignedDanmaku[] = []

    // Minimum time gap scaled by text length to avoid crowding.
    const minScrollGap = settings.density === 'low' ? 3.2 : settings.density === 'normal' ? 2.1 : 1.3

    for (const dm of items) {
      if (dm.mode === 5) {
        const lane = topLaneReady.findIndex((t) => t <= dm.time)
        if (lane >= 0) {
          topLaneReady[lane] = dm.time + STATIC_DURATION_SECS
          out.push({ ...dm, lane, kind: 'top' })
        }
        continue
      }
      if (dm.mode === 4) {
        const lane = bottomLaneReady.findIndex((t) => t <= dm.time)
        if (lane >= 0) {
          bottomLaneReady[lane] = dm.time + STATIC_DURATION_SECS
          out.push({ ...dm, lane, kind: 'bottom' })
        }
        continue
      }

      const lane = scrollLaneReady.findIndex((t) => t <= dm.time)
      if (lane >= 0) {
        const textFactor = Math.min(2.4, Math.max(0.9, dm.text.length / 8))
        scrollLaneReady[lane] = dm.time + (minScrollGap * textFactor) / Math.max(0.5, settings.speed)
        out.push({ ...dm, lane, kind: 'scroll' })
      }
    }
    return out
  }, [items, maxLanes, settings.density, settings.speed])

  const visible = useMemo(() => {
    if (!settings.enabled || assigned.length === 0) return []
    const active: AssignedDanmaku[] = []
    for (const dm of assigned) {
      const elapsed = currentTime - dm.time
      const windowSecs = dm.kind === 'scroll' ? effectiveScrollWindow : STATIC_DURATION_SECS
      if (elapsed >= 0 && elapsed < windowSecs) {
        active.push(dm)
      }
      if (dm.time > currentTime) break
    }
    return active
  }, [assigned, currentTime, effectiveScrollWindow, settings.enabled])

  if (!settings.enabled || visible.length === 0) {
    return null
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        opacity: settings.opacity,
        containerType: 'inline-size',
      }}
    >
      {visible.map((dm) => {
        const elapsed = Math.max(0, currentTime - dm.time)
        const fontSizePx = dm.font_size >= 28 ? 20 : dm.font_size <= 18 ? 14 : 17
        const lineHeightPct = settings.density === 'low' ? 9 : settings.density === 'normal' ? 8.2 : 7.5

        if (dm.kind === 'top') {
          return (
            <span
              key={`${seekEpoch}:${dm.id}`}
              className="dm-static-item absolute font-semibold tracking-tight"
              style={{
                top: `${5 + dm.lane * 8.5}%`,
                color: dm.color,
                fontSize: `${fontSizePx}px`,
              }}
            >
              {dm.text}
            </span>
          )
        }

        if (dm.kind === 'bottom') {
          return (
            <span
              key={`${seekEpoch}:${dm.id}`}
              className="dm-static-item absolute font-semibold tracking-tight"
              style={{
                bottom: `${16 + dm.lane * 8.5}%`,
                color: dm.color,
                fontSize: `${fontSizePx}px`,
              }}
            >
              {dm.text}
            </span>
          )
        }

        return (
          <span
            key={`${seekEpoch}:${dm.id}`}
            className="dm-scroll-item absolute font-semibold tracking-tight"
            style={{
              top: `${4 + dm.lane * lineHeightPct}%`,
              color: dm.color,
              fontSize: `${fontSizePx}px`,
              animationDuration: `${scrollDurationSecs / Math.max(0.5, playbackRate)}s`,
              animationDelay: `-${elapsed}s`,
              animationPlayState: playing ? 'running' : 'paused',
            }}
          >
            {dm.text}
          </span>
        )
      })}
    </div>
  )
}
