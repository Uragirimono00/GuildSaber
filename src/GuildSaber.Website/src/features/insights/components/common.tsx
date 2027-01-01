import { Badge } from "@/components/Badge"
import Flag from "@/components/Flag"
import BeatSaver from "@/components/icons/BeatSaver"
import Twitch from "@/components/icons/Twitch"
import Image from "@/components/Image"
import { Button } from "@/components/ui/button"
import { useTr } from "@/features/insights/lib/i18n"
import {
  IS_STATIC_SITE,
  UPSTREAM_SITE,
  type SnapshotCategory,
  type SnapshotMap,
  type SnapshotPlayer,
} from "@/features/insights/lib/snapshot"
import { previewUrl, replayUrl, useViewerStore } from "@/features/insights/stores/viewerStore"
import { cn } from "@/lib/utils"
import { getMapCover } from "@/utils/beatsaver"
import { decimalToHex, getTextColor } from "@/utils/color"
import { MAP_DIFFICULTY } from "@/utils/constants"
import { DownloadCloud, Play, Star, Video } from "lucide-react"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"

export const PlayerAvatar = ({ player, className }: { player?: SnapshotPlayer; className?: string }) => (
  <Image src={player?.avatar} alt={player?.name} className={cn("size-9 shrink-0 rounded-lg", className)} />
)

export const PlayerName = ({ player, className }: { player: SnapshotPlayer; className?: string }) => (
  <span className={cn("flex min-w-0 items-center gap-1.5", className)}>
    <span className="truncate">{player.name}</span>
    <Flag code={player.country} className="size-4 shrink-0" />
  </span>
)

interface LevelPillProps {
  order: number
  color?: number
  label?: string
  muted?: boolean
  className?: string
}

/** "Lvl 12" in the level's own color. Level 0 (nothing cleared yet) is shown as a dash. */
export const LevelPill = ({ order, color, label, muted, className }: LevelPillProps) => {
  const hex = color ? decimalToHex(color) : undefined

  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 font-mono text-xs font-semibold",
        (!hex || order === 0) && "bg-muted text-muted-foreground border",
        muted && "opacity-50",
        className,
      )}
      style={hex && order > 0 ? { backgroundColor: hex, color: getTextColor(hex) } : undefined}
    >
      {label && <span className="font-sans font-normal opacity-80">{label}</span>}
      {order > 0 ? order : "–"}
    </span>
  )
}

export const categoryName = (categories: SnapshotCategory[], categoryId: number, overall: string) =>
  categoryId === 0 ? overall : (categories.find((c) => c.id === categoryId)?.name ?? `#${categoryId}`)

interface CategoryTabsProps {
  categories: SnapshotCategory[]
  value: number
  onChange: (categoryId: number) => void
  overallLabel: string
  className?: string
}

export const CategoryTabs = ({ categories, value, onChange, overallLabel, className }: CategoryTabsProps) => (
  <div className={cn("flex flex-wrap gap-1", className)}>
    {[{ id: 0, name: overallLabel }, ...categories].map((category) => (
      <Button
        key={category.id}
        size="sm"
        variant={category.id === value ? "default" : "outline"}
        onClick={() => onChange(category.id)}
      >
        {category.name}
      </Button>
    ))}
  </div>
)

/** Link to the map page: inside the site when it has the API-backed pages, else on the upstream site. */
const MapLink = ({ mapId, children }: { mapId: number; children: ReactNode }) =>
  IS_STATIC_SITE ? (
    <a href={`${UPSTREAM_SITE}/maps/${mapId}`} target="_blank" rel="noopener noreferrer" className="group">
      {children}
    </a>
  ) : (
    <Link to={`/maps/${mapId}`} className="group">
      {children}
    </Link>
  )

interface MapRowProps {
  map: SnapshotMap
  categories: SnapshotCategory[]
  left?: ReactNode
  right?: ReactNode
  dimmed?: boolean
  className?: string
}

export const MapRow = ({ map, categories, left, right, dimmed, className }: MapRowProps) => {
  const tr = useTr()
  const [, copy] = useCopyToClipboard()
  const openViewer = useViewerStore((state) => state.openViewer)
  const difficulty = MAP_DIFFICULTY[map.difficulty as keyof typeof MAP_DIFFICULTY] ?? MAP_DIFFICULTY.ExpertPlus

  const handleCopyBsr = () => {
    void copy(`!bsr ${map.key}`)
    toast.success(tr(`Copied !bsr ${map.key}`, `!bsr ${map.key} 복사됨`))
  }

  return (
    <div
      className={cn(
        "bg-card flex items-center gap-3 rounded-xl px-3 py-2 shadow-sm",
        dimmed && "opacity-55",
        className,
      )}
    >
      {left}

      <div className="relative size-12 shrink-0">
        <Image src={getMapCover(map.hash)} className="size-12 rounded" />
        <p
          className="absolute -right-1.5 -bottom-1 rounded px-1 text-[10px] leading-4 text-white"
          style={{ backgroundColor: difficulty.color }}
        >
          {difficulty.short}
        </p>
      </div>

      <div className="min-w-0 flex-1">
        <MapLink mapId={map.id}>
          <p className="line-clamp-1 break-all text-blue-400 group-hover:underline">{map.name}</p>
        </MapLink>
        <p className="line-clamp-1 text-sm">
          {map.author} <span className="text-muted-foreground text-xs">{map.mapper}</span>
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          <Badge className="h-5 border-amber-800 bg-amber-800/10 px-1 py-0 text-xs text-amber-900 md:px-1 md:py-0 dark:border-amber-400 dark:bg-amber-400/20 dark:text-amber-400">
            {map.diffStar} <Star className="size-3" />
          </Badge>
          {map.categoryIds.map((id) => (
            <Badge key={id} className="text-muted-foreground h-5 px-1 py-0 text-[11px] md:px-1 md:py-0">
              {categoryName(categories, id, "")}
            </Badge>
          ))}
        </div>
      </div>

      {right}

      <div className="hidden shrink-0 grid-cols-1 gap-1 sm:grid">
        <div className="flex gap-1">
          <Button
            title={tr("Preview", "미리보기")}
            size="xs"
            variant="outline"
            className="hover:border-green-500!"
            onClick={() => openViewer(previewUrl(map))}
          >
            <Play className="size-4" />
          </Button>
          <Button
            title="BeatSaver"
            size="xs"
            variant="outline"
            className="hover:border-pink-500!"
            onClick={() => window.open(`https://beatsaver.com/maps/${map.key}`, "_blank", "noopener,noreferrer")}
          >
            <BeatSaver className="size-4" />
          </Button>
          <Button
            title={tr("One-click install", "원클릭 설치")}
            size="xs"
            variant="outline"
            className="hover:border-primary!"
            onClick={() => {
              window.location.href = `beatsaver://${map.key}`
            }}
          >
            <DownloadCloud className="size-4" />
          </Button>
          <Button
            title={tr("Copy !bsr", "!bsr 복사")}
            size="xs"
            variant="outline"
            className="hover:border-purple-700!"
            onClick={handleCopyBsr}
          >
            <Twitch className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Wraps a score box: with a replay it becomes a button that plays it. */
export const ReplayBox = ({
  replayId,
  className,
  children,
}: {
  replayId: number | null | undefined
  className?: string
  children: ReactNode
}) => {
  const tr = useTr()
  const openViewer = useViewerStore((state) => state.openViewer)

  if (!replayId) {
    return <div className={className}>{children}</div>
  }

  return (
    <button
      type="button"
      title={tr("Watch replay", "리플레이 보기")}
      className={cn("group/replay relative cursor-pointer hover:brightness-125", className)}
      onClick={() => openViewer(replayUrl(replayId))}
    >
      {children}
      <Video className="absolute top-1 right-1 size-3 opacity-60 group-hover/replay:opacity-100" />
    </button>
  )
}

export const Stat = ({ label, value, className }: { label: ReactNode; value: ReactNode; className?: string }) => (
  <div className={cn("flex flex-col", className)}>
    <span className="text-muted-foreground text-xs">{label}</span>
    <span className="font-semibold">{value}</span>
  </div>
)

export const Hint = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn("text-muted-foreground rounded-xl border border-dashed p-4 text-sm", className)}>{children}</div>
)

export const formatDay = (iso: string) => iso.slice(0, 10)
