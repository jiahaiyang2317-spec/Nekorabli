import { useState } from 'react'
import { Bookmark, FolderPlus, Trash2 } from 'lucide-react'

import { VideoCard } from '@/components/VideoCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { DEFAULT_FOLDER_ID, type FavoriteFolder, type FavoriteItem } from '@/lib/library'
import { cn } from '@/lib/utils'
import type { VideoSummary } from '@/types/bilibili'

interface FavoritesViewProps {
  folders: FavoriteFolder[]
  items: FavoriteItem[]
  watchLaterIds: Set<string>
  onOpenVideo: (video: VideoSummary) => void
  onSelectAuthor: (mid: number) => void
  onToggleWatchLater: (video: VideoSummary) => void
  onRemoveFavorite: (bvid: string) => void
  onCreateFolder: (name: string) => void
  onDeleteFolder: (folderId: string) => void
}

export function FavoritesView({
  folders,
  items,
  watchLaterIds,
  onOpenVideo,
  onSelectAuthor,
  onToggleWatchLater,
  onRemoveFavorite,
  onCreateFolder,
  onDeleteFolder,
}: FavoritesViewProps) {
  const [activeFolderId, setActiveFolderId] = useState<string>('all')
  const [newFolderName, setNewFolderName] = useState('')
  const [showCreate, setShowCreate] = useState(false)

  const filteredItems =
    activeFolderId === 'all'
      ? items
      : items.filter((item) => item.folderId === activeFolderId)

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newFolderName.trim()
    if (!trimmed) return
    onCreateFolder(trimmed)
    setNewFolderName('')
    setShowCreate(false)
  }

  return (
    <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            本地收藏
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            保存在当前浏览器本地 · 共 {items.length} 条收藏，{folders.length} 个收藏夹
          </p>
        </div>

        <Button
          id="btn-new-favorite-folder"
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setShowCreate((v) => !v)}
        >
          <FolderPlus className="h-3.5 w-3.5" />
          新建收藏夹
        </Button>
      </div>

      {showCreate && (
        <Card className="mb-5 p-3.5">
          <form onSubmit={handleCreate} className="flex flex-col gap-2.5 sm:flex-row">
            <Input
              id="input-folder-name"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="输入收藏夹名称（如：学习资料、稍后细看）"
              maxLength={24}
              className="flex-1"
            />
            <div className="flex gap-2">
              <Button id="btn-folder-create-submit" type="submit" size="sm">
                创建
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowCreate(false)}>
                取消
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Folder filter pills */}
      <div className="mb-5 flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <button
          id="fav-folder-all"
          type="button"
          onClick={() => setActiveFolderId('all')}
          className={cn(
            'cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
            activeFolderId === 'all'
              ? 'bg-foreground text-background'
              : 'bg-secondary text-secondary-foreground hover:bg-muted',
          )}
        >
          全部 ({items.length})
        </button>

        {folders.map((folder) => {
          const count = items.filter((i) => i.folderId === folder.id).length
          const isCustom = folder.id !== DEFAULT_FOLDER_ID
          const active = activeFolderId === folder.id
          return (
            <div key={folder.id} className="inline-flex items-center gap-1">
              <button
                id={`fav-folder-${folder.id}`}
                type="button"
                onClick={() => setActiveFolderId(folder.id)}
                className={cn(
                  'cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-foreground text-background'
                    : 'bg-secondary text-secondary-foreground hover:bg-muted',
                )}
              >
                {folder.name} ({count})
              </button>
              {isCustom && active && (
                <button
                  type="button"
                  title="删除收藏夹（视频将移至默认收藏夹）"
                  onClick={() => {
                    onDeleteFolder(folder.id)
                    setActiveFolderId('all')
                  }}
                  className="cursor-pointer rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )
        })}
      </div>

      {filteredItems.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 p-12 text-center">
          <Bookmark className="h-8 w-8 text-muted-foreground/45" />
          <div className="text-sm font-medium text-foreground">当前收藏夹为空</div>
          <p className="text-xs text-muted-foreground">
            在视频卡片右上角或播放页点击「收藏」即可保存到本地收藏夹。
          </p>
        </Card>
      ) : (
        <div
          id="favorites-grid"
          className="grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {filteredItems.map((video) => {
            const folderName =
              folders.find((f) => f.id === video.folderId)?.name ?? '默认收藏夹'
            return (
              <div key={video.bvid} className="flex flex-col gap-1">
                <VideoCard
                  video={video}
                  onSelect={onOpenVideo}
                  onSelectAuthor={onSelectAuthor}
                  isFavorited
                  isWatchLater={watchLaterIds.has(video.bvid)}
                  onToggleFavorite={() => onRemoveFavorite(video.bvid)}
                  onToggleWatchLater={onToggleWatchLater}
                />
                {activeFolderId === 'all' && (
                  <div className="px-2">
                    <Badge variant="outline" className="text-[10px] font-normal">
                      {folderName}
                    </Badge>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </main>
  )
}
