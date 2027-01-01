import { Input } from "@/components/ui/input"
import { LevelPill, PlayerAvatar, PlayerName } from "@/features/insights/components/common"
import { useTr } from "@/features/insights/lib/i18n"
import type { SnapshotPlayer, SnapshotPlayers } from "@/features/insights/lib/snapshot"
import { cn } from "@/lib/utils"
import { Search } from "lucide-react"
import { useMemo, useState } from "react"

interface Props {
  players: SnapshotPlayers | undefined
  onPick: (player: SnapshotPlayer) => void
  placeholder?: string
  autoFocus?: boolean
  exclude?: number
  className?: string
}

const MAX_RESULTS = 8

/** Search box with a dropdown of matching players (by name, or by GuildSaber id). */
const PlayerPicker = ({ players, onPick, placeholder, autoFocus, exclude, className }: Props) => {
  const tr = useTr()
  const [text, setText] = useState("")
  const [open, setOpen] = useState(false)

  const results = useMemo(() => {
    const query = text.trim().toLowerCase()

    if (!players || !query) {
      return []
    }

    return players.players
      .filter((p) => p.id !== exclude && (p.name.toLowerCase().includes(query) || String(p.id) === query))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(query) ? 0 : 1
        const bStarts = b.name.toLowerCase().startsWith(query) ? 0 : 1

        return aStarts - bStarts || b.passes - a.passes
      })
      .slice(0, MAX_RESULTS)
  }, [players, text, exclude])

  const pick = (player: SnapshotPlayer) => {
    setText("")
    setOpen(false)
    onPick(player)
  }

  return (
    <div className={cn("relative", className)}>
      <Search className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4" />
      <Input
        value={text}
        autoFocus={autoFocus}
        placeholder={placeholder ?? tr("Search player…", "유저 검색…")}
        className="pl-8"
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        // Lets a click on a result land before the list closes.
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results.length > 0) {
            pick(results[0])
          }
        }}
      />

      {open && text.trim() && (
        <div className="bg-popover absolute top-10 right-0 left-0 z-50 max-h-80 min-w-64 overflow-y-auto rounded-md border p-1 shadow-md">
          {results.length === 0 && (
            <p className="text-muted-foreground p-2 text-sm">{tr("No one found", "그런 유저 없어요")}</p>
          )}
          {results.map((player) => (
            <button
              key={player.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(player)}
              className="hover:bg-accent flex w-full cursor-pointer items-center gap-2 rounded-sm p-1.5 text-left text-sm"
            >
              <PlayerAvatar player={player} className="size-7 rounded-md" />
              <PlayerName player={player} className="flex-1" />
              <LevelPill order={player.levels[0]} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default PlayerPicker
