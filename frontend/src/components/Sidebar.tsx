import {
  Bookmark,
  Clock,
  Compass,
  History,
  Home,
  Search,
  Server,
  Settings,
  Users,
  X,
} from 'lucide-react'
import type { ComponentType } from 'react'

import { BrandMark } from '@/components/BrandMark'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

export type NavItemId =
  | 'home'
  | 'search'
  | 'up'
  | 'watch-later'
  | 'favorites'
  | 'history'
  | 'status'
  | 'settings'

interface NavEntry {
  id: NavItemId
  label: string
  icon: ComponentType<{ className?: string }>
  stage?: string
}

const DISCOVER_ITEMS: NavEntry[] = [
  { id: 'home', label: '首页', icon: Home },
  { id: 'search', label: '搜索', icon: Search },
  { id: 'up', label: 'UP 主', icon: Users },
]

const LIBRARY_ITEMS: NavEntry[] = [
  { id: 'watch-later', label: '稍后观看', icon: Clock },
  { id: 'favorites', label: '本地收藏', icon: Bookmark },
  { id: 'history', label: '历史记录', icon: History },
]

const SYSTEM_ITEMS: NavEntry[] = [
  { id: 'status', label: '接口状态', icon: Server },
  { id: 'settings', label: '播放设置', icon: Settings },
]

interface SidebarProps {
  activeNav: NavItemId
  collapsed: boolean
  mobileOpen: boolean
  onCloseMobile: () => void
  onSelectNav: (id: NavItemId) => void
}

export function Sidebar({
  activeNav,
  collapsed,
  mobileOpen,
  onCloseMobile,
  onSelectNav,
}: SidebarProps) {
  const renderSection = (title: string, items: NavEntry[], isCompact: boolean) => (
    <div className="flex flex-col gap-1">
      {!isCompact && (
        <div className="px-3 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground">
          {title}
        </div>
      )}
      {items.map((item) => {
        const Icon = item.icon
        const isActive = item.id === activeNav
        return (
          <button
            key={item.id}
            id={`nav-item-${item.id}${isCompact ? '-compact' : ''}`}
            type="button"
            title={isCompact ? item.label : undefined}
            onClick={() => {
              onSelectNav(item.id)
              onCloseMobile()
            }}
            className={cn(
              'flex h-9 w-full cursor-pointer items-center rounded-lg px-3 text-sm transition-colors',
              isCompact ? 'justify-center px-0' : 'justify-between',
              isActive
                ? 'bg-accent font-medium text-accent-foreground'
                : 'text-foreground/85 hover:bg-muted hover:text-foreground',
            )}
          >
            <span className={cn('flex items-center gap-3', isCompact && 'gap-0')}>
              <Icon className="h-[18px] w-[18px] shrink-0" />
              {!isCompact && <span>{item.label}</span>}
            </span>
            {!isCompact && item.stage && (
              <span className="font-mono text-[10px] text-muted-foreground">
                {item.stage}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  return (
    <>
      {/* Desktop Rail */}
      <aside
        aria-label="主导航"
        className={cn(
          'sticky top-[60px] hidden h-[calc(100vh-60px)] shrink-0 flex-col border-r border-border bg-card/60 transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[68px] px-2.5 py-4' : 'w-[216px] px-3 py-4',
        )}
      >
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto no-scrollbar">
          {renderSection('发现', DISCOVER_ITEMS, collapsed)}
          <Separator />
          {renderSection('本地空间', LIBRARY_ITEMS, collapsed)}
          <Separator />
          {renderSection('系统', SYSTEM_ITEMS, collapsed)}
        </div>

        {!collapsed && (
          <div className="mt-4 rounded-xl border border-border bg-background/70 p-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5 font-medium text-foreground">
              <Compass className="h-3.5 w-3.5 text-primary" />
              <span>第六阶段 · 全部完成</span>
            </div>
            <p className="mt-1 leading-relaxed">
              已完整支持推荐流、搜索、UP 主主页、播放与弹幕评论、本地收藏夹、历史记录、稍后观看、主题与移动端适配。
            </p>
          </div>
        )}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="导航菜单">
          <button
            type="button"
            aria-label="关闭菜单遮罩"
            className="absolute inset-0 bg-black/45 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative flex h-full w-[256px] max-w-[82vw] flex-col border-r border-border bg-card px-3 py-3 shadow-lg">
            <div className="mb-3 flex items-center justify-between px-1">
              <BrandMark />
              <Button
                id="btn-close-mobile-menu"
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onCloseMobile}
                aria-label="关闭导航菜单"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-1 flex-col gap-5 overflow-y-auto">
              {renderSection('发现', DISCOVER_ITEMS, false)}
              <Separator />
              {renderSection('本地空间', LIBRARY_ITEMS, false)}
              <Separator />
              {renderSection('系统', SYSTEM_ITEMS, false)}
            </div>
          </aside>
        </div>
      )}
    </>
  )
}
