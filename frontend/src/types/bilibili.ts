export interface ApiErrorBody {
  code: string
  message: string
  stage?: number
  endpoint?: string
  upstream_status?: number
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody
}

export interface FeatureFlags {
  recommendation_feed: boolean
  search: boolean
  up_profile: boolean
  video_playback: boolean
  dash_playback?: boolean
  comments: boolean
  comment_post?: boolean
  danmaku: boolean
}

export interface ProxySummary {
  timeout_secs: number
  cache_ttl_secs: number
  rate_limit_per_sec: number
  rate_limit_burst: number
  cookie_configured: boolean
}

export interface HealthResponse {
  service: string
  version: string
  status: string
  phase: number
  phase_label: string
  uptime_secs: number
  features: FeatureFlags
  proxy: ProxySummary
}

export interface CategoryItem {
  id: string
  label: string
  description: string
}

export type SearchScope = 'video' | 'up' | 'user' | 'bangumi'

export interface VideoSummary {
  bvid: string
  title: string
  cover: string
  duration_secs: number
  author_mid: number
  author_name: string
  author_face?: string
  view_count: number
  danmaku_count: number
  like_count?: number
  published_at: number
  reason?: string
  category_name?: string
}

export interface FeedResponse {
  items: VideoSummary[]
  category: string
  source: string
  source_endpoint: string
  page: number
  page_size: number
  has_more: boolean
  cached: boolean
  fetched_at: number
}

export interface UserSummary {
  mid: number
  name: string
  face: string
  sign: string
  fans: number
  videos: number
  level: number
  official_title?: string
  is_up: boolean
}

export interface BangumiSummary {
  media_id: number
  season_id: number
  title: string
  cover: string
  url: string
  areas: string
  styles: string
  index_show: string
  pubtime: number
  score?: number
  score_count?: number
}

export interface SearchResponse {
  search_type: SearchScope
  keyword: string
  order: string
  page: number
  page_size: number
  total_results: number
  total_pages: number
  source_endpoint: string
  cached: boolean
  videos: VideoSummary[]
  users: UserSummary[]
  bangumi: BangumiSummary[]
}

export interface UpProfileResponse {
  mid: number
  name: string
  face: string
  sign: string
  follower: number
  following: number
  archive_count: number
  article_count: number
  like_count: number
  level: number
  official_title?: string
  source_endpoint: string
  cached: boolean
}

export interface UpVideosResponse {
  mid: number
  items: VideoSummary[]
  order: string
  page: number
  page_size: number
  has_more: boolean
  total?: number
  source: string
  source_endpoint: string
  is_partial: boolean
  notice?: string
  cached: boolean
}

export interface VideoPage {
  cid: number
  page: number
  part: string
  duration_secs: number
  first_frame?: string
}

export interface VideoAuthor {
  mid: number
  name: string
  face: string
  sign?: string
  follower?: number
  level?: number
  official_title?: string
}

export interface VideoStats {
  view: number
  danmaku: number
  reply?: number
  favorite?: number
  coin?: number
  share?: number
  like?: number
}

export interface VideoDetailResponse {
  bvid: string
  aid?: number
  cid: number
  title: string
  cover: string
  desc: string
  category_name?: string
  published_at: number
  duration_secs: number
  author: VideoAuthor
  stat: VideoStats
  pages: VideoPage[]
  metadata_source: string
  notice?: string
  cached: boolean
}

export interface QualityOption {
  qn: number
  label: string
}

export interface PlayurlResponse {
  bvid: string
  cid: number
  format: string
  current_qn: number
  qualities: QualityOption[]
  stream_url: string
  mpd_url?: string
  dash_available?: boolean
  codecs?: string
  note?: string
  duration_ms: number
  size_bytes: number
  source_endpoint: string
  cached: boolean
}

export interface CommentItem {
  rpid: string
  mid: number
  uname: string
  avatar: string
  level: number
  message: string
  like: number
  rcount: number
  ctime: number
  time_desc?: string
  is_pinned: boolean
  sub_replies: CommentItem[]
}

export interface CommentsResponse {
  bvid: string
  aid: number
  sort: 'hot' | 'new'
  next_cursor: number
  is_end: boolean
  total_count: number
  can_post: boolean
  top_comments: CommentItem[]
  items: CommentItem[]
  source_endpoint: string
  cached: boolean
}

export interface SubRepliesResponse {
  bvid: string
  aid: number
  root: string
  page: number
  page_size: number
  total_count: number
  items: CommentItem[]
  source_endpoint: string
  cached: boolean
}

export interface PostCommentResponse {
  rpid: string
  message: string
}

export interface DanmakuItem {
  id: string
  time: number
  mode: number
  font_size: number
  color: string
  text: string
  ctime: number
}

export interface DanmakuResponse {
  bvid: string
  cid: number
  total_count: number
  items: DanmakuItem[]
  source_endpoint: string
  cached: boolean
}
