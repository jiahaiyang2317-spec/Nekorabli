export interface DanmakuSettings {
  enabled: boolean
  /** 0.2 to 1.0 */
  opacity: number
  /** 0.5 to 2.0 */
  speed: number
  density: 'low' | 'normal' | 'high'
}

export const DEFAULT_DANMAKU_SETTINGS: DanmakuSettings = {
  enabled: true,
  opacity: 0.85,
  speed: 1.0,
  density: 'normal',
}

const STORAGE_KEY = 'nekobili-danmaku-settings'

export function loadDanmakuSettings(): DanmakuSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_DANMAKU_SETTINGS
    const parsed = JSON.parse(raw) as Partial<DanmakuSettings>
    const opacity =
      typeof parsed.opacity === 'number' && Number.isFinite(parsed.opacity)
        ? Math.min(1, Math.max(0.2, parsed.opacity))
        : DEFAULT_DANMAKU_SETTINGS.opacity
    const speed =
      typeof parsed.speed === 'number' && Number.isFinite(parsed.speed)
        ? Math.min(2, Math.max(0.5, parsed.speed))
        : DEFAULT_DANMAKU_SETTINGS.speed
    const density =
      parsed.density === 'low' || parsed.density === 'normal' || parsed.density === 'high'
        ? parsed.density
        : DEFAULT_DANMAKU_SETTINGS.density
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      opacity,
      speed,
      density,
    }
  } catch {
    return DEFAULT_DANMAKU_SETTINGS
  }
}

export function saveDanmakuSettings(settings: DanmakuSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Ignore storage errors
  }
}
