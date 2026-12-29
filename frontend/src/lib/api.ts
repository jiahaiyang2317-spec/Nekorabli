import type {
  ApiErrorEnvelope,
  CommentsResponse,
  DanmakuResponse,
  FeedResponse,
  HealthResponse,
  PlayurlResponse,
  PostCommentResponse,
  SearchResponse,
  SearchScope,
  SubRepliesResponse,
  UpProfileResponse,
  UpVideosResponse,
  VideoDetailResponse,
  VideoSummary,
} from '@/types/bilibili'

export class ApiClientError extends Error {
  readonly status: number
  readonly code: string
  readonly stage?: number
  readonly endpoint?: string
  readonly upstreamStatus?: number

  constructor(status: number, body: ApiErrorEnvelope['error']) {
    super(body.message)
    this.name = 'ApiClientError'
    this.status = status
    this.code = body.code
    this.stage = body.stage
    this.endpoint = body.endpoint
    this.upstreamStatus = body.upstream_status
  }
}

async function requestJson<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  })

  if (!response.ok) {
    let errorBody: ApiErrorEnvelope['error'] = {
      code: `HTTP_${response.status}`,
      message: `请求失败（HTTP ${response.status}）`,
    }
    try {
      const parsed = (await response.json()) as Partial<ApiErrorEnvelope>
      if (parsed.error && typeof parsed.error.message === 'string') {
        errorBody = parsed.error
      }
    } catch {
      // Keep fallback message when body is not JSON
    }
    throw new ApiClientError(response.status, errorBody)
  }

  return (await response.json()) as T
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health', { signal })
}

export interface FetchFeedOptions {
  category: string
  page?: number
  pageSize?: number
  refresh?: boolean
  signal?: AbortSignal
}

export async function fetchFeed({
  category,
  page = 1,
  pageSize = 20,
  refresh = false,
  signal,
}: FetchFeedOptions): Promise<FeedResponse> {
  const params = new URLSearchParams({
    category,
    page: String(page),
    page_size: String(pageSize),
  })
  if (refresh) {
    params.set('refresh', 'true')
  }
  return requestJson<FeedResponse>(`/api/feed?${params.toString()}`, { signal })
}

export interface SearchOptions {
  keyword: string
  type: SearchScope
  order?: string
  page?: number
  signal?: AbortSignal
}

export async function fetchSearch({
  keyword,
  type,
  order,
  page = 1,
  signal,
}: SearchOptions): Promise<SearchResponse> {
  const params = new URLSearchParams({
    keyword,
    type,
    page: String(page),
  })
  if (order) {
    params.set('order', order)
  }
  return requestJson<SearchResponse>(`/api/search?${params.toString()}`, { signal })
}

export async function fetchUpProfile(
  mid: number,
  signal?: AbortSignal,
): Promise<UpProfileResponse> {
  return requestJson<UpProfileResponse>(`/api/up/${mid}`, { signal })
}

export interface UpVideosOptions {
  mid: number
  order?: 'pubdate' | 'click' | 'stow'
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

export async function fetchUpVideos({
  mid,
  order = 'pubdate',
  page = 1,
  pageSize = 20,
  signal,
}: UpVideosOptions): Promise<UpVideosResponse> {
  const params = new URLSearchParams({
    order,
    page: String(page),
    page_size: String(pageSize),
  })
  return requestJson<UpVideosResponse>(`/api/up/${mid}/videos?${params.toString()}`, { signal })
}

export async function fetchVideoDetail(
  bvid: string,
  signal?: AbortSignal,
): Promise<VideoDetailResponse> {
  return requestJson<VideoDetailResponse>(`/api/video/${encodeURIComponent(bvid)}`, { signal })
}

export async function fetchRelatedVideos(
  bvid: string,
  signal?: AbortSignal,
): Promise<VideoSummary[]> {
  return requestJson<VideoSummary[]>(
    `/api/video/${encodeURIComponent(bvid)}/related`,
    { signal },
  )
}

export async function fetchPlayurl(
  bvid: string,
  cid: number,
  qn = 80,
  mode: 'auto' | 'dash' | 'mp4' = 'auto',
  signal?: AbortSignal,
): Promise<PlayurlResponse> {
  const params = new URLSearchParams({
    cid: String(cid),
    qn: String(qn),
    mode,
  })
  return requestJson<PlayurlResponse>(
    `/api/video/${encodeURIComponent(bvid)}/playurl?${params.toString()}`,
    { signal },
  )
}

export interface FetchCommentsOptions {
  bvid: string
  sort?: 'hot' | 'new'
  next?: number
  ps?: number
  signal?: AbortSignal
}

export async function fetchComments({
  bvid,
  sort = 'hot',
  next = 0,
  ps = 20,
  signal,
}: FetchCommentsOptions): Promise<CommentsResponse> {
  const params = new URLSearchParams({
    sort,
    next: String(next),
    ps: String(ps),
  })
  return requestJson<CommentsResponse>(
    `/api/video/${encodeURIComponent(bvid)}/comments?${params.toString()}`,
    { signal },
  )
}

export async function fetchSubReplies(
  bvid: string,
  root: string,
  page = 1,
  pageSize = 10,
  signal?: AbortSignal,
): Promise<SubRepliesResponse> {
  const params = new URLSearchParams({
    page: String(page),
    page_size: String(pageSize),
  })
  return requestJson<SubRepliesResponse>(
    `/api/video/${encodeURIComponent(bvid)}/comments/${encodeURIComponent(root)}/replies?${params.toString()}`,
    { signal },
  )
}

export async function postComment(
  bvid: string,
  message: string,
  root?: string,
  parent?: string,
): Promise<PostCommentResponse> {
  return requestJson<PostCommentResponse>(
    `/api/video/${encodeURIComponent(bvid)}/comments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, root, parent }),
    },
  )
}

export async function fetchDanmaku(
  bvid: string,
  cid: number,
  signal?: AbortSignal,
): Promise<DanmakuResponse> {
  const params = new URLSearchParams({ cid: String(cid) })
  return requestJson<DanmakuResponse>(
    `/api/video/${encodeURIComponent(bvid)}/danmaku?${params.toString()}`,
    { signal },
  )
}
