import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  Menu,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react'

import { BrandMark } from '@/components/BrandMark'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SEARCH_SCOPES } from '@/constants/navigation'
import type { ResolvedTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import type { HealthResponse, SearchScope } from '@/types/bilibili'

interface HeaderProps {
  theme: ResolvedTheme
  onToggleTheme: () => void
  onOpenMobileMenu: () => void
  onToggleSidebar: () => void
  onOpenStatus: () => void
  onGoHome: () => void
  onSearchSubmit: (query: string, scope: SearchScope) => void
  health: HealthResponse | null
  healthState: 'loading' | 'online' | 'offline'
}

export function Header({
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  onToggleSidebar,
  onOpenStatus,
  onGoHome,
  onSearchSubmit,
  health,
  healthState,
}: HeaderProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('video')
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const mobileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        event.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileInputRef.current?.focus()
    }
  }, [mobileSearchOpen])

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    onSearchSubmit(query.trim(), scope)
  }

  const statusDotClass =
    healthState === 'online'
      ? 'bg-emerald-500'
      : healthState === 'loading'
        ? 'bg-amber-400'
        : 'bg-red-500'

  const statusLabel =
    healthState === 'online'
      ? `后端在线 · P${health?.phase ?? 1}`
      : healthState === 'loading'
        ? '检测中'
        : '后端离线'

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/85 backdrop-blur-md">
      <div className="flex h-[60px] items-center justify-between gap-3 px-3 sm:px-5">
        {/* Left: Menu + Brand */}
        <div className="flex shrink-0 items-center gap-2">
          <Button
            id="btn-mobile-menu"
            type="button"
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            onClick={onOpenMobileMenu}
            aria-label="打开导航菜单"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <Button
            id="btn-desktop-sidebar"
            type="button"
            variant="ghost"
            size="icon-sm"
            className="hidden lg:inline-flex"
            onClick={onToggleSidebar}
            aria-label="切换侧边栏"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <a
            id="brand-home-link"
            href="#/"
            onClick={(e) => {
              e.preventDefault()
              onGoHome()
            }}
            className="flex items-center rounded-lg py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandMark />
          </a>
        </div>

        {/* Center: Desktop Search Bar */}
        <form
          id="desktop-search-form"
          onSubmit={handleSubmit}
          className="hidden max-w-xl flex-1 items-center md:flex"
          role="search"
        >
          <div className="flex h-10 w-full items-center rounded-full border border-border bg-background/90 px-1.5 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/20">
            <label htmlFor="search-scope-select" className="sr-only">
              搜索范围
            </label>
            <select
              id="search-scope-select"
              value={scope}
              onChange={(e) => setScope(e.target.value as SearchScope)}
              className="h-7 cursor-pointer rounded-full bg-secondary px-2.5 text-xs font-medium text-secondary-foreground focus:outline-none"
            >
              {SEARCH_SCOPES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>

            <input
              ref={inputRef}
              id="desktop-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索视频、UP主或 BV 号（按 / 聚焦）"
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />

            {query && (
              <button
                type="button"
                id="btn-clear-search"
                onClick={() => setQuery('')}
                aria-label="清空搜索词"
                className="mr-1 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            <Button
              id="btn-search-submit"
              type="submit"
              variant="ghost"
              size="icon-sm"
              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
              aria-label="搜索"
            >
              <Search className="h-4 w-4" />
            </Button>
          </div>
        </form>

        {/* Right: Actions */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            id="btn-mobile-search-toggle"
            type="button"
            variant="ghost"
            size="icon-sm"
            className="md:hidden"
            onClick={() => setMobileSearchOpen((prev) => !prev)}
            aria-label={mobileSearchOpen ? '收起搜索框' : '展开搜索框'}
          >
            {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </Button>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                id="btn-backend-status"
                type="button"
                onClick={onOpenStatus}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:px-3',
                )}
                aria-label="查看 Rust 后端状态"
              >
                <span className={cn('h-2 w-2 rounded-full', statusDotClass)} />
                <span className="hidden sm:inline">{statusLabel}</span>
                <Activity className="h-3.5 w-3.5 sm:hidden" />
              </button>
            </TooltipTrigger>
            <TooltipContent>查看 Rust 代理后端运行状态与接口探测</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                id="btn-theme-toggle"
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? '切换为浅色模式' : '切换为深色模式'}
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {theme === 'dark' ? '切换为浅色模式' : '切换为深色模式'}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Expandable Mobile Search Row */}
      {mobileSearchOpen && (
        <form
          id="mobile-search-form"
          onSubmit={handleSubmit}
          className="border-t border-border bg-card px-3 py-2.5 md:hidden"
          role="search"
        >
          <div className="flex h-9 items-center gap-1 rounded-full border border-border bg-background px-1.5">
            <select
              id="mobile-search-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as SearchScope)}
              aria-label="搜索范围"
              className="h-7 rounded-full bg-secondary px-2 text-xs font-medium text-secondary-foreground focus:outline-none"
            >
              {SEARCH_SCOPES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <input
              ref={mobileInputRef}
              id="mobile-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索视频、UP主或 BV 号"
              className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            <Button
              type="submit"
              variant="ghost"
              size="icon-sm"
              className="h-7 w-7 rounded-full"
              aria-label="提交搜索"
            >
              <Search className="h-4 w-4" />
            </Button>
          </div>
        </form>
      )}
    </header>
  )
}
