import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { CategoryBar } from '@/components/CategoryBar'
import { FavoritesView } from '@/components/FavoritesView'
import { FeedWorkspace, type FeedErrorState } from '@/components/FeedWorkspace'
import { Header } from '@/components/Header'
import { HistoryView } from '@/components/HistoryView'
import { SearchView } from '@/components/SearchView'
import { SettingsView } from '@/components/SettingsView'
import { Sidebar, type NavItemId } from '@/components/Sidebar'
import { StatusModal, type FeedProbeResult } from '@/components/StatusModal'
import { UpProfileView } from '@/components/UpProfileView'
import { VideoWatchView } from '@/components/VideoWatchView'
import { WatchLaterView } from '@/components/WatchLaterView'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CATEGORIES } from '@/constants/navigation'
import {
  ApiClientError,
  fetchComments,
  fetchDanmaku,
  fetchFeed,
  fetchHealth,
  fetchPlayurl,
  fetchRelatedVideos,
  fetchSearch,
  fetchUpProfile,
  fetchUpVideos,
  fetchVideoDetail,
} from '@/lib/api'
import {
  DEFAULT_DANMAKU_SETTINGS,
  loadDanmakuSettings,
  saveDanmakuSettings,
  type DanmakuSettings,
} from '@/lib/danmaku'
import {
  DEFAULT_FOLDER_ID,
  DEFAULT_PLAYBACK_SETTINGS,
  loadFavoriteFolders,
  loadFavorites,
  loadHistory,
  loadPlaybackSettings,
  loadWatchLater,
  saveFavoriteFolders,
  saveFavorites,
  saveHistory,
  savePlaybackSettings,
  saveWatchLater,
  upsertHistory,
  type FavoriteFolder,
  type FavoriteItem,
  type HistoryItem,
  type LocalLibraryBackup,
  type PlaybackSettings,
  type WatchLaterItem,
} from '@/lib/library'
import {
  applyThemePreference,
  getStoredThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from '@/lib/theme'
import type {
  CommentsResponse,
  DanmakuItem,
  FeedResponse,
  HealthResponse,
  PlayurlResponse,
  SearchResponse,
  SearchScope,
  UpProfileResponse,
  UpVideosResponse,
  VideoDetailResponse,
  VideoSummary,
} from '@/types/bilibili'

const PAGE_SIZE = 20

type AppRoute =
  | { view: 'home' }
  | { view: 'search'; keyword: string; type: SearchScope; order: string; page: number }
  | { view: 'up'; mid: number; order: 'pubdate' | 'click' | 'stow'; page: number }
  | { view: 'video'; bvid: string; page: number }
  | { view: 'history' }
  | { view: 'favorites' }
  | { view: 'watch-later' }
  | { view: 'settings' }

function defaultOrderForType(type: SearchScope): string {
  if (type === 'video') return 'totalrank'
  if (type === 'up' || type === 'user') return '0'
  return 'default'
}

function parseHashRoute(hash: string): AppRoute {
  const cleaned = hash.replace(/^#/, '') || '/'
  const [pathPart, queryPart = ''] = cleaned.split('?')
  const params = new URLSearchParams(queryPart)

  if (pathPart === '/history') return { view: 'history' }
  if (pathPart === '/favorites') return { view: 'favorites' }
  if (pathPart === '/watch-later') return { view: 'watch-later' }
  if (pathPart === '/settings') return { view: 'settings' }

  if (pathPart === '/search') {
    const rawType = params.get('type')
    const type: SearchScope =
      rawType === 'up' || rawType === 'user' || rawType === 'bangumi' ? rawType : 'video'
    const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
    const order = params.get('order') || defaultOrderForType(type)
    const keyword = (params.get('q') ?? '').trim()
    return { view: 'search', keyword, type, order, page }
  }

  const upMatch = /^\/up\/(\d+)$/.exec(pathPart)
  if (upMatch) {
    const mid = Number.parseInt(upMatch[1], 10)
    if (mid > 0) {
      const rawOrder = params.get('order')
      const order: 'pubdate' | 'click' | 'stow' =
        rawOrder === 'click' || rawOrder === 'stow' ? rawOrder : 'pubdate'
      const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
      return { view: 'up', mid, order, page }
    }
  }

  const videoMatch = /^\/video\/(BV[0-9A-Za-z]{10})$/.exec(pathPart)
  if (videoMatch) {
    const page = Math.max(1, Number.parseInt(params.get('p') ?? '1', 10) || 1)
    return { view: 'video', bvid: videoMatch[1], page }
  }

  return { view: 'home' }
}

function buildHash(route: AppRoute): string {
  if (route.view === 'home') return '#/'
  if (route.view === 'history') return '#/history'
  if (route.view === 'favorites') return '#/favorites'
  if (route.view === 'watch-later') return '#/watch-later'
  if (route.view === 'settings') return '#/settings'
  if (route.view === 'search') {
    const params = new URLSearchParams()
    params.set('type', route.type)
    if (route.keyword) params.set('q', route.keyword)
    if (route.order) params.set('order', route.order)
    if (route.page > 1) params.set('page', String(route.page))
    return `#/search?${params.toString()}`
  }
  if (route.view === 'up') {
    const params = new URLSearchParams()
    if (route.order !== 'pubdate') params.set('order', route.order)
    if (route.page > 1) params.set('page', String(route.page))
    const qs = params.toString()
    return qs ? `#/up/${route.mid}?${qs}` : `#/up/${route.mid}`
  }
  return route.page > 1 ? `#/video/${route.bvid}?p=${route.page}` : `#/video/${route.bvid}`
}

function buildHistoryEntry(detail: VideoDetailResponse, pageNumber: number): HistoryItem {
  const part = detail.pages.find((p) => p.page === pageNumber) ?? detail.pages[0]
  return {
    bvid: detail.bvid,
    title: detail.title,
    cover: detail.cover,
    duration_secs: detail.duration_secs,
    author_mid: detail.author.mid,
    author_name: detail.author.name,
    author_face: detail.author.face,
    view_count: detail.stat.view,
    danmaku_count: detail.stat.danmaku,
    published_at: detail.published_at,
    watchedAt: Date.now(),
    partPage: part?.page ?? 1,
    partCid: part?.cid ?? detail.cid,
    partTitle: part?.part,
  }
}

function toFeedError(err: unknown): FeedErrorState {
  if (err instanceof ApiClientError) {
    return {
      httpStatus: err.status,
      code: err.code,
      message: err.message,
    }
  }
  return {
    code: 'NETWORK_ERROR',
    message: err instanceof Error ? err.message : '无法连接后端服务',
  }
}

function mergeUniqueVideos(existing: VideoSummary[], incoming: VideoSummary[]): VideoSummary[] {
  const seen = new Set(existing.map((item) => item.bvid))
  const merged = [...existing]
  for (const video of incoming) {
    if (!seen.has(video.bvid)) {
      seen.add(video.bvid)
      merged.push(video)
    }
  }
  return merged
}

export function App() {
  const [themePref, setThemePref] = useState<ThemePreference>(() => getStoredThemePreference())
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
    } catch {
      return false
    }
  })
  const resolvedTheme: ResolvedTheme =
    themePref === 'system' ? (systemDark ? 'dark' : 'light') : themePref

  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute(window.location.hash))
  const [activeCategoryId, setActiveCategoryId] = useState('recommend')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [statusModalOpen, setStatusModalOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 2400)
  }, [])

  // Phase 6 Local Library & Playback Preferences
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory())
  const [watchLater, setWatchLater] = useState<WatchLaterItem[]>(() => loadWatchLater())
  const [folders, setFolders] = useState<FavoriteFolder[]>(() => loadFavoriteFolders())
  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => loadFavorites())
  const [playbackSettings, setPlaybackSettings] = useState<PlaybackSettings>(() =>
    loadPlaybackSettings(),
  )

  const favoriteIds = useMemo(() => new Set(favorites.map((i) => i.bvid)), [favorites])
  const watchLaterIds = useMemo(() => new Set(watchLater.map((i) => i.bvid)), [watchLater])

  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthState, setHealthState] = useState<'loading' | 'online' | 'offline'>('loading')
  const [healthError, setHealthError] = useState<string | null>(null)

  // Home feed state
  const [videos, setVideos] = useState<VideoSummary[]>([])
  const [feedMeta, setFeedMeta] = useState<Omit<FeedResponse, 'items'> | null>(null)
  const [feedLoading, setFeedLoading] = useState(true)
  const [feedLoadingMore, setFeedLoadingMore] = useState(false)
  const [feedRefreshing, setFeedRefreshing] = useState(false)
  const [feedError, setFeedError] = useState<FeedErrorState | null>(null)
  const [recommendBatch, setRecommendBatch] = useState(1)

  // Search state
  const [searchData, setSearchData] = useState<SearchResponse | null>(null)
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState<FeedErrorState | null>(null)
  const [searchRetryTick, setSearchRetryTick] = useState(0)

  // UP profile state
  const [upProfile, setUpProfile] = useState<UpProfileResponse | null>(null)
  const [upVideos, setUpVideos] = useState<UpVideosResponse | null>(null)
  const [upLoadingProfile, setUpLoadingProfile] = useState(false)
  const [upLoadingVideos, setUpLoadingVideos] = useState(false)
  const [upError, setUpError] = useState<FeedErrorState | null>(null)
  const [upRetryTick, setUpRetryTick] = useState(0)

  // Video Watch state
  const [videoDetail, setVideoDetail] = useState<VideoDetailResponse | null>(null)
  const [videoRelated, setVideoRelated] = useState<VideoSummary[]>([])
  const [videoPlayurl, setVideoPlayurl] = useState<PlayurlResponse | null>(null)
  const [videoQuality, setVideoQuality] = useState<number>(
    () => loadPlaybackSettings().defaultQuality,
  )
  const [videoLoadingDetail, setVideoLoadingDetail] = useState(false)
  const [videoLoadingPlayurl, setVideoLoadingPlayurl] = useState(false)
  const [videoDetailError, setVideoDetailError] = useState<string | null>(null)
  const [videoPlayurlError, setVideoPlayurlError] = useState<string | null>(null)
  const [videoRetryTick, setVideoRetryTick] = useState(0)
  const [playurlRetryTick, setPlayurlRetryTick] = useState(0)

  // Phase 5 Danmaku & Comments state
  const [danmakuItems, setDanmakuItems] = useState<DanmakuItem[]>([])
  const [danmakuLoading, setDanmakuLoading] = useState(false)
  const [danmakuError, setDanmakuError] = useState<string | null>(null)
  const [danmakuSettings, setDanmakuSettings] = useState<DanmakuSettings>(() =>
    loadDanmakuSettings(),
  )

  const [commentsData, setCommentsData] = useState<CommentsResponse | null>(null)
  const [commentsSort, setCommentsSort] = useState<'hot' | 'new'>('hot')
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentsLoadingMore, setCommentsLoadingMore] = useState(false)
  const [commentsError, setCommentsError] = useState<string | null>(null)
  const [commentsRetryTick, setCommentsRetryTick] = useState(0)

  const [feedProbe, setFeedProbe] = useState<FeedProbeResult>({ status: 'idle' })

  const navigate = useCallback(
    (next: AppRoute) => {
      setNotice(null)
      if (next.view === 'search' && next.keyword) {
        setSearchLoading(true)
        setSearchError(null)
      } else if (next.view === 'up') {
        setUpLoadingVideos(true)
        setUpError(null)
        if (route.view !== 'up' || route.mid !== next.mid) {
          setUpLoadingProfile(true)
          setUpProfile(null)
        }
      } else if (next.view === 'video') {
        if (route.view !== 'video' || route.bvid !== next.bvid) {
          setVideoLoadingDetail(true)
          setVideoDetail(null)
          setVideoRelated([])
          setVideoDetailError(null)
          setCommentsData(null)
          setCommentsError(null)
          setCommentsLoading(true)
          setCommentsSort('hot')
          setVideoQuality(playbackSettings.defaultQuality)
        }
        setVideoPlayurl(null)
        setVideoLoadingPlayurl(true)
        setVideoPlayurlError(null)
        setDanmakuItems([])
        setDanmakuError(null)
        setDanmakuLoading(true)
      }
      const targetHash = buildHash(next)
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash
      }
      setRoute(next)
      window.scrollTo({ top: 0 })
    },
    [route, playbackSettings.defaultQuality],
  )

  const routeRef = useRef<AppRoute>(route)
  useEffect(() => {
    routeRef.current = route
  }, [route])

  const defaultQualityRef = useRef<number>(playbackSettings.defaultQuality)
  useEffect(() => {
    defaultQualityRef.current = playbackSettings.defaultQuality
  }, [playbackSettings.defaultQuality])

  useEffect(() => {
    const onHashChange = () => {
      const prev = routeRef.current
      const next = parseHashRoute(window.location.hash)
      if (next.view === 'video') {
        if (prev.view !== 'video' || prev.bvid !== next.bvid) {
          setVideoDetail(null)
          setVideoRelated([])
          setVideoDetailError(null)
          setVideoLoadingDetail(true)
          setCommentsData(null)
          setCommentsError(null)
          setCommentsLoading(true)
          setCommentsSort('hot')
          setVideoQuality(defaultQualityRef.current)
        }
        setVideoPlayurl(null)
        setVideoPlayurlError(null)
        setVideoLoadingPlayurl(true)
        setDanmakuItems([])
        setDanmakuError(null)
        setDanmakuLoading(true)
      }
      setRoute(next)
      setNotice(null)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    applyThemePreference(themePref)
  }, [themePref, systemDark])

  useEffect(() => {
    let media: MediaQueryList | null = null
    try {
      media = window.matchMedia('(prefers-color-scheme: dark)')
    } catch {
      return
    }
    const listener = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', listener)
    return () => media?.removeEventListener('change', listener)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
  }, [])

  const loadHealth = useCallback(async () => {
    setHealthState('loading')
    setHealthError(null)
    try {
      const data = await fetchHealth()
      setHealth(data)
      setHealthState('online')
    } catch (err) {
      setHealth(null)
      setHealthState('offline')
      setHealthError(err instanceof Error ? err.message : '未知错误')
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetchHealth(controller.signal)
      .then((data) => {
        setHealth(data)
        setHealthState('online')
        setHealthError(null)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setHealth(null)
        setHealthState('offline')
        setHealthError(err instanceof Error ? err.message : '未知错误')
      })
    return () => controller.abort()
  }, [])

  // Fetch home feed whenever activeCategoryId changes.
  useEffect(() => {
    const controller = new AbortController()
    fetchFeed({
      category: activeCategoryId,
      page: 1,
      pageSize: PAGE_SIZE,
      signal: controller.signal,
    })
      .then((data) => {
        const { items, ...meta } = data
        setVideos(items)
        setFeedMeta(meta)
        setFeedError(null)
        setFeedLoading(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setVideos([])
        setFeedMeta(null)
        setFeedError(toFeedError(err))
        setFeedLoading(false)
      })
    return () => controller.abort()
  }, [activeCategoryId])

  // Fetch search results.
  const searchKeyword = route.view === 'search' ? route.keyword : ''
  const searchType: SearchScope = route.view === 'search' ? route.type : 'video'
  const searchOrder = route.view === 'search' ? route.order : 'totalrank'
  const searchPage = route.view === 'search' ? route.page : 1

  useEffect(() => {
    if (route.view !== 'search' || !searchKeyword) return
    const controller = new AbortController()
    fetchSearch({
      keyword: searchKeyword,
      type: searchType,
      order: searchOrder,
      page: searchPage,
      signal: controller.signal,
    })
      .then((data) => {
        setSearchData(data)
        setSearchError(null)
        setSearchLoading(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setSearchData(null)
        setSearchError(toFeedError(err))
        setSearchLoading(false)
      })
    return () => controller.abort()
  }, [route.view, searchKeyword, searchType, searchOrder, searchPage, searchRetryTick])

  // Fetch UP profile and videos.
  const upMid = route.view === 'up' ? route.mid : 0
  const upOrder = route.view === 'up' ? route.order : 'pubdate'
  const upPage = route.view === 'up' ? route.page : 1

  useEffect(() => {
    if (route.view !== 'up' || upMid <= 0) return
    const controller = new AbortController()
    fetchUpProfile(upMid, controller.signal)
      .then((data) => {
        setUpProfile(data)
        setUpError(null)
        setUpLoadingProfile(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setUpProfile(null)
        setUpError(toFeedError(err))
        setUpLoadingProfile(false)
      })
    return () => controller.abort()
  }, [route.view, upMid, upRetryTick])

  useEffect(() => {
    if (route.view !== 'up' || upMid <= 0) return
    const controller = new AbortController()
    fetchUpVideos({
      mid: upMid,
      order: upOrder,
      page: upPage,
      pageSize: PAGE_SIZE,
      signal: controller.signal,
    })
      .then((data) => {
        setUpVideos(data)
        setUpLoadingVideos(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setUpVideos(null)
        setUpError(toFeedError(err))
        setUpLoadingVideos(false)
      })
    return () => controller.abort()
  }, [route.view, upMid, upOrder, upPage, upRetryTick])

  // Fetch video detail and related recommendations.
  const watchBvid = route.view === 'video' ? route.bvid : ''
  const watchPage = route.view === 'video' ? route.page : 1

  useEffect(() => {
    if (route.view !== 'video' || !watchBvid) return
    const controller = new AbortController()
    fetchVideoDetail(watchBvid, controller.signal)
      .then((data) => {
        setVideoDetail(data)
        setVideoDetailError(null)
        setVideoLoadingDetail(false)
        const currentRoute = routeRef.current
        const pageNum = currentRoute.view === 'video' ? currentRoute.page : 1
        const entry = buildHistoryEntry(data, pageNum)
        setHistory((prev) => upsertHistory(prev, entry))
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setVideoDetail(null)
        setVideoDetailError(err instanceof Error ? err.message : '加载视频详情失败')
        setVideoLoadingDetail(false)
      })

    fetchRelatedVideos(watchBvid, controller.signal)
      .then((items) => setVideoRelated(items))
      .catch(() => {})

    return () => controller.abort()
  }, [route.view, watchBvid, videoRetryTick])

  // Fetch comments whenever watch BV or sort changes.
  useEffect(() => {
    if (route.view !== 'video' || !watchBvid) return
    const controller = new AbortController()
    fetchComments({
      bvid: watchBvid,
      sort: commentsSort,
      next: 0,
      ps: 20,
      signal: controller.signal,
    })
      .then((data) => {
        setCommentsData(data)
        setCommentsError(null)
        setCommentsLoading(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setCommentsData(null)
        setCommentsError(err instanceof Error ? err.message : '加载评论失败')
        setCommentsLoading(false)
      })
    return () => controller.abort()
  }, [route.view, watchBvid, commentsSort, commentsRetryTick])

  // Resolve playable stream and danmaku per active part (cid).
  const activePart =
    videoDetail && videoDetail.bvid === watchBvid
      ? videoDetail.pages.find((p) => p.page === watchPage) ?? videoDetail.pages[0]
      : null
  const activeCid = activePart?.cid ?? (videoDetail?.bvid === watchBvid ? videoDetail.cid : 0)

  useEffect(() => {
    if (route.view !== 'video' || !watchBvid || activeCid <= 0) return
    const controller = new AbortController()
    fetchPlayurl(
      watchBvid,
      activeCid,
      videoQuality,
      playbackSettings.playbackProtocol,
      controller.signal,
    )
      .then((data) => {
        setVideoPlayurl(data)
        setVideoPlayurlError(null)
        setVideoLoadingPlayurl(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setVideoPlayurl(null)
        setVideoPlayurlError(err instanceof Error ? err.message : '无法获取视频播放地址')
        setVideoLoadingPlayurl(false)
      })
    return () => controller.abort()
  }, [
    route.view,
    watchBvid,
    activeCid,
    videoQuality,
    playbackSettings.playbackProtocol,
    playurlRetryTick,
  ])

  useEffect(() => {
    if (route.view !== 'video' || !watchBvid || activeCid <= 0) return
    const controller = new AbortController()
    fetchDanmaku(watchBvid, activeCid, controller.signal)
      .then((data) => {
        setDanmakuItems(data.items)
        setDanmakuError(null)
        setDanmakuLoading(false)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setDanmakuItems([])
        setDanmakuError(err instanceof Error ? err.message : '加载弹幕失败')
        setDanmakuLoading(false)
      })
    return () => controller.abort()
  }, [route.view, watchBvid, activeCid])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false)
        setStatusModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleSelectCategory = (id: string) => {
    if (route.view !== 'home') navigate({ view: 'home' })
    setNotice(null)
    if (id === activeCategoryId) return
    setActiveCategoryId(id)
    setRecommendBatch(1)
    setFeedLoading(true)
    setFeedError(null)
  }

  const handleRefreshFeed = useCallback(async () => {
    const isRecommend = activeCategoryId === 'recommend'
    const nextPage = isRecommend ? (recommendBatch % 10) + 1 : 1
    if (isRecommend) setRecommendBatch(nextPage)

    setFeedRefreshing(true)
    setFeedError(null)
    try {
      const data = await fetchFeed({
        category: activeCategoryId,
        page: nextPage,
        pageSize: PAGE_SIZE,
        refresh: true,
      })
      const { items, ...meta } = data
      setVideos(items)
      setFeedMeta(meta)
    } catch (err) {
      setFeedError(toFeedError(err))
    } finally {
      setFeedRefreshing(false)
      setFeedLoading(false)
    }
  }, [activeCategoryId, recommendBatch])

  const handleLoadMore = useCallback(async () => {
    if (!feedMeta || !feedMeta.has_more || feedLoadingMore) return
    const nextPage = feedMeta.page + 1
    setFeedLoadingMore(true)
    setFeedError(null)
    try {
      const data = await fetchFeed({
        category: activeCategoryId,
        page: nextPage,
        pageSize: PAGE_SIZE,
      })
      const { items, ...meta } = data
      setVideos((prev) => mergeUniqueVideos(prev, items))
      setFeedMeta(meta)
    } catch (err) {
      setFeedError(toFeedError(err))
    } finally {
      setFeedLoadingMore(false)
    }
  }, [activeCategoryId, feedLoadingMore, feedMeta])

  const handleLoadMoreComments = useCallback(async () => {
    if (!commentsData || commentsData.is_end || commentsLoadingMore || !watchBvid) return
    setCommentsLoadingMore(true)
    setCommentsError(null)
    try {
      const nextPage = await fetchComments({
        bvid: watchBvid,
        sort: commentsSort,
        next: commentsData.next_cursor,
        ps: 20,
      })
      setCommentsData((prev) => {
        if (!prev) return nextPage
        const seen = new Set([
          ...prev.top_comments.map((c) => c.rpid),
          ...prev.items.map((c) => c.rpid),
        ])
        const appended = nextPage.items.filter((c) => !seen.has(c.rpid))
        return {
          ...nextPage,
          top_comments: prev.top_comments,
          items: [...prev.items, ...appended],
        }
      })
    } catch (err) {
      setCommentsError(err instanceof Error ? err.message : '加载更多评论失败')
    } finally {
      setCommentsLoadingMore(false)
    }
  }, [commentsData, commentsLoadingMore, commentsSort, watchBvid])

  const handleUpdateDanmakuSettings = (next: DanmakuSettings) => {
    setDanmakuSettings(next)
    saveDanmakuSettings(next)
  }

  const handleProbeFeed = useCallback(async () => {
    setFeedProbe({ status: 'loading' })
    try {
      const data = await fetchFeed({
        category: activeCategoryId,
        page: 1,
        pageSize: 4,
      })
      setFeedProbe({
        status: 'ok',
        httpStatus: 200,
        itemCount: data.items.length,
        source: data.source_endpoint,
        cached: data.cached,
      })
    } catch (err) {
      const parsed = toFeedError(err)
      setFeedProbe({
        status: 'error',
        httpStatus: parsed.httpStatus,
        code: parsed.code,
        message: parsed.message,
      })
    }
  }, [activeCategoryId])

  const handleSearchSubmit = (query: string, scope: SearchScope) => {
    if (!query) {
      setNotice('请输入搜索关键词。')
      return
    }
    const bvidMatch = /^(BV[0-9A-Za-z]{10})$/.exec(query)
    if (bvidMatch) {
      navigate({ view: 'video', bvid: bvidMatch[1], page: 1 })
      return
    }
    navigate({
      view: 'search',
      keyword: query,
      type: scope,
      order: defaultOrderForType(scope),
      page: 1,
    })
  }

  const handleToggleFavorite = useCallback(
    (video: VideoSummary, folderId?: string) => {
      const targetFolder = folderId ?? DEFAULT_FOLDER_ID
      setFavorites((prev) => {
        const exists = prev.some((i) => i.bvid === video.bvid)
        const next = exists
          ? prev.filter((i) => i.bvid !== video.bvid)
          : [{ ...video, folderId: targetFolder, savedAt: Date.now() }, ...prev]
        saveFavorites(next)
        showToast(exists ? '已取消收藏' : '已加入本地收藏')
        return next
      })
    },
    [showToast],
  )

  const handleMoveFavoriteFolder = useCallback(
    (bvid: string, folderId: string) => {
      setFavorites((prev) => {
        const next = prev.map((item) =>
          item.bvid === bvid ? { ...item, folderId } : item,
        )
        saveFavorites(next)
        return next
      })
      const folderName = folders.find((f) => f.id === folderId)?.name ?? '默认收藏夹'
      showToast(`已移至「${folderName}」`)
    },
    [folders, showToast],
  )

  const handleRemoveFavorite = useCallback(
    (bvid: string) => {
      setFavorites((prev) => {
        const next = prev.filter((i) => i.bvid !== bvid)
        saveFavorites(next)
        return next
      })
      showToast('已从收藏夹移除')
    },
    [showToast],
  )

  const handleCreateFolder = useCallback(
    (name: string) => {
      const id = `folder-${Date.now().toString(36)}`
      setFolders((prev) => {
        const next = [...prev, { id, name, createdAt: Date.now() }]
        saveFavoriteFolders(next)
        return next
      })
      showToast(`已创建收藏夹「${name}」`)
    },
    [showToast],
  )

  const handleDeleteFolder = useCallback(
    (folderId: string) => {
      if (folderId === DEFAULT_FOLDER_ID) return
      setFolders((prev) => {
        const next = prev.filter((f) => f.id !== folderId)
        saveFavoriteFolders(next)
        return next
      })
      setFavorites((prev) => {
        const next = prev.map((item) =>
          item.folderId === folderId ? { ...item, folderId: DEFAULT_FOLDER_ID } : item,
        )
        saveFavorites(next)
        return next
      })
      showToast('已删除收藏夹，内容已移至默认收藏夹')
    },
    [showToast],
  )

  const handleToggleWatchLater = useCallback(
    (video: VideoSummary) => {
      setWatchLater((prev) => {
        const exists = prev.some((i) => i.bvid === video.bvid)
        const next = exists
          ? prev.filter((i) => i.bvid !== video.bvid)
          : [{ ...video, addedAt: Date.now() }, ...prev]
        saveWatchLater(next)
        showToast(exists ? '已移出稍后观看' : '已加入稍后观看')
        return next
      })
    },
    [showToast],
  )

  const handleRemoveWatchLater = useCallback(
    (bvid: string) => {
      setWatchLater((prev) => {
        const next = prev.filter((i) => i.bvid !== bvid)
        saveWatchLater(next)
        return next
      })
      showToast('已移出稍后观看')
    },
    [showToast],
  )

  const handleClearWatchLater = useCallback(() => {
    setWatchLater([])
    saveWatchLater([])
    showToast('已清空稍后观看列表')
  }, [showToast])

  const handleRemoveHistory = useCallback((bvid: string) => {
    setHistory((prev) => {
      const next = prev.filter((i) => i.bvid !== bvid)
      saveHistory(next)
      return next
    })
  }, [])

  const handleClearHistory = useCallback(() => {
    setHistory([])
    saveHistory([])
    showToast('已清空本地浏览历史')
  }, [showToast])

  const handleUpdatePlaybackSettings = useCallback((next: PlaybackSettings) => {
    setPlaybackSettings(next)
    savePlaybackSettings(next)
    setVideoQuality(next.defaultQuality)
  }, [])

  const handleImportBackup = useCallback(
    (backup: LocalLibraryBackup) => {
      setHistory(backup.history)
      saveHistory(backup.history)
      setWatchLater(backup.watchLater)
      saveWatchLater(backup.watchLater)
      setFolders(backup.folders)
      saveFavoriteFolders(backup.folders)
      setFavorites(backup.favorites)
      saveFavorites(backup.favorites)
      setPlaybackSettings(backup.playbackSettings)
      savePlaybackSettings(backup.playbackSettings)
      setVideoQuality(backup.playbackSettings.defaultQuality)
      showToast('已导入本地数据备份')
    },
    [showToast],
  )

  const handleResetPreferences = useCallback(() => {
    setThemePref('system')
    setPlaybackSettings(DEFAULT_PLAYBACK_SETTINGS)
    savePlaybackSettings(DEFAULT_PLAYBACK_SETTINGS)
    setVideoQuality(DEFAULT_PLAYBACK_SETTINGS.defaultQuality)
    setDanmakuSettings(DEFAULT_DANMAKU_SETTINGS)
    saveDanmakuSettings(DEFAULT_DANMAKU_SETTINGS)
  }, [])

  const handleSelectNav = (id: NavItemId) => {
    if (id === 'status') {
      setStatusModalOpen(true)
      return
    }
    if (id === 'home') {
      navigate({ view: 'home' })
      return
    }
    if (id === 'history') {
      navigate({ view: 'history' })
      return
    }
    if (id === 'favorites') {
      navigate({ view: 'favorites' })
      return
    }
    if (id === 'watch-later') {
      navigate({ view: 'watch-later' })
      return
    }
    if (id === 'settings') {
      navigate({ view: 'settings' })
      return
    }
    if (id === 'search') {
      navigate({
        view: 'search',
        keyword: route.view === 'search' ? route.keyword : '',
        type: 'video',
        order: 'totalrank',
        page: 1,
      })
      return
    }
    if (id === 'up') {
      navigate({
        view: 'search',
        keyword: route.view === 'search' ? route.keyword : '',
        type: 'up',
        order: 'fans',
        page: 1,
      })
    }
  }

  const handleSelectAuthor = (mid: number) => {
    if (mid > 0) {
      navigate({ view: 'up', mid, order: 'pubdate', page: 1 })
    }
  }

  const handleSelectVideo = (video: VideoSummary) => {
    if (video.bvid) {
      navigate({ view: 'video', bvid: video.bvid, page: 1 })
    }
  }

  const activeNav: NavItemId =
    route.view === 'home'
      ? 'home'
      : route.view === 'history'
        ? 'history'
        : route.view === 'favorites'
          ? 'favorites'
          : route.view === 'watch-later'
            ? 'watch-later'
            : route.view === 'settings'
              ? 'settings'
              : route.view === 'up'
                ? 'up'
                : route.view === 'search' && (route.type === 'up' || route.type === 'user')
                  ? 'up'
                  : route.view === 'search'
                    ? 'search'
                    : 'home'

  const activeCategory =
    CATEGORIES.find((item) => item.id === activeCategoryId) ?? CATEGORIES[0]

  const currentWatchFavorite =
    route.view === 'video' ? favorites.find((i) => i.bvid === route.bvid) : undefined

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex min-h-screen flex-col bg-background text-foreground">
        <Header
          theme={resolvedTheme}
          onToggleTheme={() => setThemePref(resolvedTheme === 'dark' ? 'light' : 'dark')}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
          onOpenStatus={() => setStatusModalOpen(true)}
          onGoHome={() => navigate({ view: 'home' })}
          onSearchSubmit={handleSearchSubmit}
          health={health}
          healthState={healthState}
        />

        <div className="flex flex-1">
          <Sidebar
            activeNav={activeNav}
            collapsed={route.view === 'video' ? true : sidebarCollapsed}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
            onSelectNav={handleSelectNav}
          />

          <div className="flex min-w-0 flex-1 flex-col">
            {route.view === 'home' && (
              <CategoryBar
                activeCategory={activeCategoryId}
                onSelectCategory={handleSelectCategory}
              />
            )}

            {route.view === 'home' ? (
              <FeedWorkspace
                category={activeCategory}
                videos={videos}
                feedMeta={feedMeta}
                loading={feedLoading}
                loadingMore={feedLoadingMore}
                refreshing={feedRefreshing}
                error={feedError}
                notice={notice}
                selectedVideo={null}
                favoriteIds={favoriteIds}
                watchLaterIds={watchLaterIds}
                onDismissNotice={() => setNotice(null)}
                onDismissSelectedVideo={() => {}}
                onSelectVideo={handleSelectVideo}
                onSelectAuthor={handleSelectAuthor}
                onToggleFavorite={handleToggleFavorite}
                onToggleWatchLater={handleToggleWatchLater}
                onRefresh={() => void handleRefreshFeed()}
                onLoadMore={() => void handleLoadMore()}
              />
            ) : route.view === 'search' ? (
              <SearchView
                keyword={route.keyword}
                searchType={route.type}
                order={route.order}
                page={route.page}
                data={searchData}
                loading={searchLoading}
                error={searchError}
                favoriteIds={favoriteIds}
                watchLaterIds={watchLaterIds}
                onChangeKeywordAndSearch={(kw, type, ord) =>
                  navigate({
                    view: 'search',
                    keyword: kw,
                    type,
                    order: ord ?? defaultOrderForType(type),
                    page: 1,
                  })
                }
                onChangeType={(type) =>
                  navigate({
                    view: 'search',
                    keyword: route.keyword,
                    type,
                    order: defaultOrderForType(type),
                    page: 1,
                  })
                }
                onChangeOrder={(order) =>
                  navigate({
                    view: 'search',
                    keyword: route.keyword,
                    type: route.type,
                    order,
                    page: 1,
                  })
                }
                onChangePage={(page) =>
                  navigate({
                    view: 'search',
                    keyword: route.keyword,
                    type: route.type,
                    order: route.order,
                    page,
                  })
                }
                onSelectVideo={handleSelectVideo}
                onSelectAuthor={handleSelectAuthor}
                onToggleFavorite={handleToggleFavorite}
                onToggleWatchLater={handleToggleWatchLater}
                onRetry={() => {
                  setSearchLoading(true)
                  setSearchError(null)
                  setSearchRetryTick((t) => t + 1)
                }}
              />
            ) : route.view === 'up' ? (
              <UpProfileView
                mid={route.mid}
                profile={upProfile}
                videosData={upVideos}
                order={route.order}
                loadingProfile={upLoadingProfile}
                loadingVideos={upLoadingVideos}
                error={upError}
                favoriteIds={favoriteIds}
                watchLaterIds={watchLaterIds}
                onBack={() => {
                  if (window.history.length > 1) window.history.back()
                  else navigate({ view: 'home' })
                }}
                onChangeOrder={(order) =>
                  navigate({ view: 'up', mid: route.mid, order, page: 1 })
                }
                onChangePage={(page) =>
                  navigate({ view: 'up', mid: route.mid, order: route.order, page })
                }
                onSelectVideo={handleSelectVideo}
                onToggleFavorite={handleToggleFavorite}
                onToggleWatchLater={handleToggleWatchLater}
                onRetry={() => {
                  setUpLoadingProfile(true)
                  setUpLoadingVideos(true)
                  setUpError(null)
                  setUpRetryTick((t) => t + 1)
                }}
              />
            ) : route.view === 'history' ? (
              <HistoryView
                items={history}
                onOpenVideo={(bvid, page) =>
                  navigate({ view: 'video', bvid, page: page ?? 1 })
                }
                onSelectAuthor={handleSelectAuthor}
                onRemoveItem={handleRemoveHistory}
                onClearAll={handleClearHistory}
              />
            ) : route.view === 'watch-later' ? (
              <WatchLaterView
                items={watchLater}
                favoriteIds={favoriteIds}
                onOpenVideo={handleSelectVideo}
                onSelectAuthor={handleSelectAuthor}
                onToggleFavorite={handleToggleFavorite}
                onRemoveItem={handleRemoveWatchLater}
                onClearAll={handleClearWatchLater}
              />
            ) : route.view === 'favorites' ? (
              <FavoritesView
                folders={folders}
                items={favorites}
                watchLaterIds={watchLaterIds}
                onOpenVideo={handleSelectVideo}
                onSelectAuthor={handleSelectAuthor}
                onToggleWatchLater={handleToggleWatchLater}
                onRemoveFavorite={handleRemoveFavorite}
                onCreateFolder={handleCreateFolder}
                onDeleteFolder={handleDeleteFolder}
              />
            ) : route.view === 'settings' ? (
              <SettingsView
                themePref={themePref}
                playbackSettings={playbackSettings}
                danmakuSettings={danmakuSettings}
                health={health}
                historyCount={history.length}
                favoritesCount={favorites.length}
                watchLaterCount={watchLater.length}
                onChangeThemePref={setThemePref}
                onChangePlaybackSettings={handleUpdatePlaybackSettings}
                onChangeDanmakuSettings={handleUpdateDanmakuSettings}
                onImportBackup={handleImportBackup}
                onResetPreferences={handleResetPreferences}
              />
            ) : (
              <VideoWatchView
                bvid={route.bvid}
                activePageNumber={route.page}
                detail={videoDetail}
                playurl={videoPlayurl}
                related={videoRelated}
                danmakuItems={danmakuItems}
                danmakuLoading={danmakuLoading}
                danmakuError={danmakuError}
                danmakuSettings={danmakuSettings}
                playbackSettings={playbackSettings}
                commentsData={commentsData}
                commentsSort={commentsSort}
                commentsLoading={commentsLoading}
                commentsLoadingMore={commentsLoadingMore}
                commentsError={commentsError}
                loadingDetail={videoLoadingDetail}
                loadingPlayurl={videoLoadingPlayurl}
                detailError={videoDetailError}
                playurlError={videoPlayurlError}
                isFavorited={Boolean(currentWatchFavorite)}
                isWatchLater={watchLaterIds.has(route.bvid)}
                favoriteFolderId={currentWatchFavorite?.folderId ?? DEFAULT_FOLDER_ID}
                folders={folders}
                onToggleFavorite={handleToggleFavorite}
                onMoveFavoriteFolder={handleMoveFavoriteFolder}
                onToggleWatchLater={handleToggleWatchLater}
                onBack={() => {
                  if (window.history.length > 1) window.history.back()
                  else navigate({ view: 'home' })
                }}
                onSelectPart={(pageNumber) => {
                  if (videoDetail && videoDetail.bvid === route.bvid) {
                    const entry = buildHistoryEntry(videoDetail, pageNumber)
                    setHistory((prev) => upsertHistory(prev, entry))
                  }
                  navigate({ view: 'video', bvid: route.bvid, page: pageNumber })
                }}
                onChangeQuality={(qn) => {
                  setVideoLoadingPlayurl(true)
                  setVideoPlayurlError(null)
                  setVideoQuality(qn)
                }}
                onChangeProtocol={(mode) => {
                  setVideoLoadingPlayurl(true)
                  setVideoPlayurlError(null)
                  const next = { ...playbackSettings, playbackProtocol: mode }
                  setPlaybackSettings(next)
                  savePlaybackSettings(next)
                  showToast(
                    mode === 'dash'
                      ? '已切换至 DASH (dash.js) 播放'
                      : mode === 'mp4'
                        ? '已切换至 HTML5 MP4 播放'
                        : '已切换至智能协议选择',
                  )
                }}
                onUpdateDanmakuSettings={handleUpdateDanmakuSettings}
                onChangeCommentsSort={(nextSort) => {
                  if (nextSort === commentsSort) return
                  setCommentsSort(nextSort)
                  setCommentsLoading(true)
                  setCommentsError(null)
                }}
                onLoadMoreComments={() => void handleLoadMoreComments()}
                onRetryComments={() => {
                  setCommentsLoading(true)
                  setCommentsError(null)
                  setCommentsRetryTick((t) => t + 1)
                }}
                onCommentPosted={() => {
                  setCommentsSort('new')
                  setCommentsLoading(true)
                  setCommentsError(null)
                  setCommentsRetryTick((t) => t + 1)
                }}
                onSelectRelated={(bvid) =>
                  navigate({ view: 'video', bvid, page: 1 })
                }
                onSelectAuthor={handleSelectAuthor}
                onRetryDetail={() => {
                  setVideoLoadingDetail(true)
                  setVideoDetailError(null)
                  setVideoRetryTick((t) => t + 1)
                }}
                onRetryPlayurl={() => {
                  setVideoLoadingPlayurl(true)
                  setVideoPlayurlError(null)
                  setPlayurlRetryTick((t) => t + 1)
                }}
              />
            )}
          </div>
        </div>

        {toast && (
          <div
            id="app-toast"
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-border bg-foreground px-4 py-2 text-xs font-medium text-background shadow-lg"
          >
            {toast}
          </div>
        )}

        <StatusModal
          open={statusModalOpen}
          onClose={() => setStatusModalOpen(false)}
          health={health}
          healthState={healthState}
          healthError={healthError}
          feedProbe={feedProbe}
          onRefreshHealth={() => void loadHealth()}
          onProbeFeed={() => void handleProbeFeed()}
        />
      </div>
    </TooltipProvider>
  )
}

export default App
