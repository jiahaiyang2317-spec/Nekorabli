import { CATEGORIES } from '@/constants/navigation'
import { cn } from '@/lib/utils'

interface CategoryBarProps {
  activeCategory: string
  onSelectCategory: (categoryId: string) => void
}

export function CategoryBar({
  activeCategory,
  onSelectCategory,
}: CategoryBarProps) {
  return (
    <nav
      aria-label="视频分类"
      className="sticky top-[60px] z-30 border-b border-border bg-background/92 backdrop-blur-md"
    >
      <div className="flex items-center gap-2 overflow-x-auto px-4 py-2.5 no-scrollbar sm:px-6">
        {CATEGORIES.map((category) => {
          const isActive = category.id === activeCategory
          return (
            <button
              key={category.id}
              id={`category-tab-${category.id}`}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelectCategory(category.id)}
              className={cn(
                'shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isActive
                  ? 'bg-foreground text-background'
                  : 'bg-secondary/80 text-secondary-foreground hover:bg-muted',
              )}
            >
              {category.label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
