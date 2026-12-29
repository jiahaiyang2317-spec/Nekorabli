import { useState } from 'react'
import { ExternalLink, Film, Star } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatCount } from '@/lib/format'
import type { BangumiSummary } from '@/types/bilibili'

interface BangumiCardProps {
  item: BangumiSummary
}

export function BangumiCard({ item }: BangumiCardProps) {
  const [coverFailed, setCoverFailed] = useState(false)

  return (
    <Card className="flex overflow-hidden transition-colors hover:border-primary/40">
      <div className="relative w-28 shrink-0 overflow-hidden bg-muted sm:w-32">
        {item.cover && !coverFailed ? (
          <img
            src={item.cover}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setCoverFailed(true)}
            className="h-full w-full object-cover aspect-[3/4]"
          />
        ) : (
          <div className="flex aspect-[3/4] h-full w-full items-center justify-center text-muted-foreground/40">
            <Film className="h-6 w-6" />
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 p-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="line-clamp-2 text-sm font-semibold text-foreground">
              {item.title}
            </h3>
            {item.score !== undefined && (
              <Badge variant="accent" className="inline-flex items-center gap-1 font-mono text-[11px]">
                <Star className="h-3 w-3 fill-current" />
                {item.score.toFixed(1)}
              </Badge>
            )}
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {item.areas && <span>{item.areas}</span>}
            {item.styles && <span>· {item.styles}</span>}
          </div>

          {item.index_show && (
            <div className="mt-1 text-xs text-muted-foreground">
              {item.index_show}
              {item.score_count ? ` · ${formatCount(item.score_count)} 人评分` : ''}
            </div>
          )}
        </div>

        {item.url && (
          <div className="flex justify-end">
            <Button asChild variant="outline" size="sm">
              <a href={item.url} target="_blank" rel="noopener noreferrer">
                在 Bilibili 查看
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}
