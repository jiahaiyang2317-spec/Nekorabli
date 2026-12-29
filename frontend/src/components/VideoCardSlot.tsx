import { Film } from 'lucide-react'

import { Skeleton } from '@/components/ui/skeleton'

interface VideoCardSlotProps {
  index: number
}

/**
 * Loading skeleton matching the exact 16:9 geometry of VideoCard.
 */
export function VideoCardSlot({ index }: VideoCardSlotProps) {
  return (
    <article
      aria-label={`正在加载视频卡片 ${index + 1}`}
      className="flex animate-pulse flex-col gap-2.5 rounded-xl border border-transparent p-1.5"
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border/70 bg-muted/80">
        <div className="flex h-full w-full items-center justify-center">
          <Film className="h-6 w-6 text-muted-foreground/25" />
        </div>
      </div>

      <div className="flex items-start gap-2.5 px-0.5">
        <Skeleton className="mt-0.5 h-8 w-8 shrink-0 rounded-full" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Skeleton className="h-3.5 w-[92%]" />
          <Skeleton className="h-3.5 w-[66%]" />
          <div className="flex items-center gap-2 pt-0.5">
            <Skeleton className="h-2.5 w-16" />
            <Skeleton className="h-2.5 w-10" />
            <Skeleton className="h-2.5 w-12" />
          </div>
        </div>
      </div>
    </article>
  )
}
