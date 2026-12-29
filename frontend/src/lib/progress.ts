export interface SavedProgress {
  time: number
  duration: number
  updatedAt: number
}

function storageKey(bvid: string, cid: number): string {
  return `nekobili-progress:${bvid}:${cid}`
}

export function loadVideoProgress(bvid: string, cid: number): SavedProgress | null {
  try {
    const raw = window.localStorage.getItem(storageKey(bvid, cid))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedProgress>
    if (
      typeof parsed.time === 'number' &&
      typeof parsed.duration === 'number' &&
      Number.isFinite(parsed.time) &&
      parsed.time >= 0
    ) {
      return {
        time: parsed.time,
        duration: parsed.duration,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      }
    }
    return null
  } catch {
    return null
  }
}

export function saveVideoProgress(bvid: string, cid: number, time: number, duration: number): void {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return
  try {
    if (time < 5 || time >= duration - 5) {
      window.localStorage.removeItem(storageKey(bvid, cid))
      return
    }
    const payload: SavedProgress = {
      time: Math.floor(time),
      duration: Math.floor(duration),
      updatedAt: Date.now(),
    }
    window.localStorage.setItem(storageKey(bvid, cid), JSON.stringify(payload))
  } catch {
    // Ignore storage quota or restricted mode failures
  }
}

export function clearVideoProgress(bvid: string, cid: number): void {
  try {
    window.localStorage.removeItem(storageKey(bvid, cid))
  } catch {
    // Ignore
  }
}
