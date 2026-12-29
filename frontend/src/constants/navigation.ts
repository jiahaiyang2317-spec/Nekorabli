import type { CategoryItem, SearchScope } from '@/types/bilibili'

export const CATEGORIES: CategoryItem[] = [
  { id: 'recommend', label: '推荐', description: 'Bilibili 官方推荐内容流' },
  { id: 'popular', label: '热门', description: '当前综合热门视频榜单' },
  { id: 'knowledge', label: '知识', description: '学习与科普分区榜单' },
  { id: 'tech', label: '科技', description: '技术与硬件分区榜单' },
  { id: 'anime', label: '动画', description: '动画分区榜单' },
  { id: 'music', label: '音乐', description: '音乐分区榜单' },
  { id: 'game', label: '游戏', description: '游戏分区榜单' },
  { id: 'cine', label: '影视', description: '影视分区榜单' },
  { id: 'life', label: '生活', description: '生活记录分区榜单' },
  { id: 'doc', label: '纪录片', description: '纪实内容分区榜单' },
  { id: 'food', label: '美食', description: '饮食与料理分区榜单' },
  { id: 'sports', label: '运动', description: '体育与健身分区榜单' },
  { id: 'fashion', label: '时尚', description: '设计与穿搭分区榜单' },
]

export const SEARCH_SCOPES: { id: SearchScope; label: string }[] = [
  { id: 'video', label: '视频' },
  { id: 'up', label: 'UP主' },
  { id: 'user', label: '用户' },
  { id: 'bangumi', label: '番剧' },
]

export interface PhaseMilestone {
  phase: number
  title: string
  detail: string
  status: 'completed' | 'upcoming'
}

export const ROADMAP_PHASES: PhaseMilestone[] = [
  { phase: 1, title: '架构与首页', detail: 'Rust 与 React 基础框架', status: 'completed' },
  { phase: 2, title: '推荐流接口', detail: '已接入真实推荐与榜单', status: 'completed' },
  { phase: 3, title: '搜索与主页', detail: '已接入搜索与创作者页', status: 'completed' },
  { phase: 4, title: '播放页面', detail: '已接入视频详情与播放', status: 'completed' },
  { phase: 5, title: '评论与弹幕', detail: '已接入评论与同步弹幕', status: 'completed' },
  { phase: 6, title: '本地偏好', detail: '已接入收藏、历史与适配', status: 'completed' },
]
