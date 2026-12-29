import type { VideoSummary } from '@/types/bilibili'

export interface HistoryItem extends VideoSummary {
  watchedAt: number
  partPage: number
  partCid: number
  partTitle?: string
}

export interface FavoriteFolder {
  id: string
  name: string
  createdAt: number
}

export interface FavoriteItem extends VideoSummary {
  folderId: string
  savedAt: number
}

export interface WatchLaterItem extends VideoSummary {
  addedAt: number
}

export type PlaybackProtocol = 'auto' | 'dash' | 'mp4'

export interface PlaybackSettings {
  defaultQuality: 80 | 64 | 16
  playbackProtocol: PlaybackProtocol
  defaultSpeed: number
  autoResume: boolean
  autoPlay: boolean
}

export interface LocalLibraryBackup {
  version: 1
  exportedAt: number
  history: HistoryItem[]
  watchLater: WatchLaterItem[]
  folders: FavoriteFolder[]
  favorites: FavoriteItem[]
  playbackSettings: PlaybackSettings
}

const HISTORY_KEY = 'nekobili-history'
const WATCH_LATER_KEY = 'nekobili-watch-later'
const FOLDERS_KEY = 'nekobili-favorite-folders'
const FAVORITES_KEY = 'nekobili-favorites'
const PLAYBACK_KEY = 'nekobili-playback-settings'

const MAX_HISTORY_ITEMS = 200
export const DEFAULT_FOLDER_ID = 'default'

export const DEFAULT_PLAYBACK_SETTINGS: PlaybackSettings = {
  defaultQuality: 64,
  playbackProtocol: 'auto',
  defaultSpeed: 1,
  autoResume: true,
  autoPlay: false,
}

function defaultFolder(): FavoriteFolder {
  return {
    id: DEFAULT_FOLDER_ID,
    name: '默认收藏夹',
    createdAt: 0,
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Ignore quota or privacy errors
  }
}

export function loadHistory(): HistoryItem[] {
  const list = readJson<unknown>(HISTORY_KEY, [])
  if (!Array.isArray(list)) return []
  return list.filter((i): i is HistoryItem => Boolean(i && typeof i === 'object' && 'bvid' in i))
}

export function saveHistory(items: HistoryItem[]): void {
  writeJson(HISTORY_KEY, items.slice(0, MAX_HISTORY_ITEMS))
}

export function upsertHistory(existing: HistoryItem[], entry: HistoryItem): HistoryItem[] {
  const filtered = existing.filter((i) => i.bvid !== entry.bvid)
  const next = [entry, ...filtered].slice(0, MAX_HISTORY_ITEMS)
  saveHistory(next)
  return next
}

export function loadWatchLater(): WatchLaterItem[] {
  const list = readJson<unknown>(WATCH_LATER_KEY, [])
  if (!Array.isArray(list)) return []
  return list.filter((i): i is WatchLaterItem => Boolean(i && typeof i === 'object' && 'bvid' in i))
}

export function saveWatchLater(items: WatchLaterItem[]): void {
  writeJson(WATCH_LATER_KEY, items)
}

export function loadFavoriteFolders(): FavoriteFolder[] {
  const list = readJson<unknown>(FOLDERS_KEY, [])
  const valid = Array.isArray(list)
    ? list.filter(
        (f): f is FavoriteFolder =>
          Boolean(f && typeof f === 'object' && 'id' in f && 'name' in f),
      )
    : []
  if (!valid.some((f) => f.id === DEFAULT_FOLDER_ID)) {
    return [defaultFolder(), ...valid]
  }
  return valid
}

export function saveFavoriteFolders(folders: FavoriteFolder[]): void {
  const normalized = folders.some((f) => f.id === DEFAULT_FOLDER_ID)
    ? folders
    : [defaultFolder(), ...folders]
  writeJson(FOLDERS_KEY, normalized)
}

export function loadFavorites(): FavoriteItem[] {
  const list = readJson<unknown>(FAVORITES_KEY, [])
  if (!Array.isArray(list)) return []
  return list.filter((i): i is FavoriteItem => Boolean(i && typeof i === 'object' && 'bvid' in i))
}

export function saveFavorites(items: FavoriteItem[]): void {
  writeJson(FAVORITES_KEY, items)
}

export function loadPlaybackSettings(): PlaybackSettings {
  const parsed = readJson<Partial<PlaybackSettings>>(PLAYBACK_KEY, {})
  const defaultQuality: 80 | 64 | 16 =
    parsed.defaultQuality === 80 ? 80 : parsed.defaultQuality === 16 ? 16 : 64
  const playbackProtocol: PlaybackProtocol =
    parsed.playbackProtocol === 'dash' || parsed.playbackProtocol === 'mp4'
      ? parsed.playbackProtocol
      : 'auto'
  const allowedSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 2]
  const defaultSpeed =
    typeof parsed.defaultSpeed === 'number' && allowedSpeeds.includes(parsed.defaultSpeed)
      ? parsed.defaultSpeed
      : 1
  return {
    defaultQuality,
    playbackProtocol,
    defaultSpeed,
    autoResume: typeof parsed.autoResume === 'boolean' ? parsed.autoResume : true,
    autoPlay: typeof parsed.autoPlay === 'boolean' ? parsed.autoPlay : false,
  }
}

export function savePlaybackSettings(settings: PlaybackSettings): void {
  writeJson(PLAYBACK_KEY, settings)
}

export function buildLibraryBackup(): LocalLibraryBackup {
  return {
    version: 1,
    exportedAt: Date.now(),
    history: loadHistory(),
    watchLater: loadWatchLater(),
    folders: loadFavoriteFolders(),
    favorites: loadFavorites(),
    playbackSettings: loadPlaybackSettings(),
  }
}

export function parseLibraryBackup(raw: string): LocalLibraryBackup | null {
  try {
    const parsed = JSON.parse(raw) as Partial<LocalLibraryBackup>
    if (!parsed || parsed.version !== 1) return null
    if (
      !Array.isArray(parsed.history) ||
      !Array.isArray(parsed.watchLater) ||
      !Array.isArray(parsed.favorites)
    ) {
      return null
    }
    const folders =
      Array.isArray(parsed.folders) && parsed.folders.length > 0
        ? parsed.folders
        : [defaultFolder()]
    return {
      version: 1,
      exportedAt: typeof parsed.exportedAt === 'number' ? parsed.exportedAt : Date.now(),
      history: parsed.history.slice(0, MAX_HISTORY_ITEMS),
      watchLater: parsed.watchLater,
      folders: folders.some((f) => f.id === DEFAULT_FOLDER_ID)
        ? folders
        : [defaultFolder(), ...folders],
      favorites: parsed.favorites,
      playbackSettings: {
        ...DEFAULT_PLAYBACK_SETTINGS,
        ...(parsed.playbackSettings ?? {}),
      },
    }
  } catch {
    return null
  }
}
