import { useState } from 'react'
import { Award, Film, Users } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { formatCount } from '@/lib/format'
import type { UserSummary } from '@/types/bilibili'

interface UserCardProps {
  user: UserSummary
  onSelect: (mid: number) => void
}

export function UserCard({ user, onSelect }: UserCardProps) {
  const [avatarFailed, setAvatarFailed] = useState(false)
  const initialChar = user.name.trim().slice(0, 1) || 'U'

  return (
    <Card className="transition-colors hover:border-primary/40">
      <button
        type="button"
        onClick={() => onSelect(user.mid)}
        className="flex w-full cursor-pointer items-start gap-3.5 p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
      >
        {user.face && !avatarFailed ? (
          <img
            src={user.face}
            alt={user.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="h-14 w-14 shrink-0 rounded-full border border-border object-cover bg-muted"
          />
        ) : (
          <span
            aria-hidden="true"
            className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-secondary text-lg font-semibold text-secondary-foreground"
          >
            {initialChar}
          </span>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">
              {user.name}
            </h3>
            {user.level > 0 && (
              <Badge variant="outline" className="shrink-0 whitespace-nowrap font-mono text-[10px] px-1.5 py-0">
                LV{user.level}
              </Badge>
            )}
            {user.is_up && (
              <Badge variant="accent" className="shrink-0 whitespace-nowrap text-[10px] px-1.5 py-0">
                UP主
              </Badge>
            )}
          </div>

          {user.official_title && (
            <div className="mt-1 flex items-center gap-1 truncate text-xs text-primary">
              <Award className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{user.official_title}</span>
            </div>
          )}

          {user.sign && (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              {user.sign}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Users className="h-3.5 w-3.5 shrink-0" />
                {formatCount(user.fans)} 粉丝
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Film className="h-3.5 w-3.5 shrink-0" />
                {formatCount(user.videos)} 投稿
              </span>
            </div>
            <span className="font-mono text-[10.5px] opacity-70 whitespace-nowrap">
              UID {user.mid}
            </span>
          </div>
        </div>
      </button>
    </Card>
  )
}
