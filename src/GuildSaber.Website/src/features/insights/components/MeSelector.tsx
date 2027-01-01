import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { LevelPill, PlayerAvatar } from "@/features/insights/components/common"
import PlayerPicker from "@/features/insights/components/PlayerPicker"
import { useMe } from "@/features/insights/lib/hooks"
import { useTr } from "@/features/insights/lib/i18n"
import { useSnapshotPlayers } from "@/features/insights/lib/snapshot"
import { UserRound, X } from "lucide-react"
import { useState } from "react"

/** "Who are you?" The recommendations and the comparisons are made for the player picked here. */
const MeSelector = ({ guildId }: { guildId: number }) => {
  const tr = useTr()
  const { data: players } = useSnapshotPlayers(guildId)
  const { me, isPicked, setMe } = useMe(guildId)
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {me ? (
          <Button variant="outline" className="h-10 gap-2 px-2">
            <PlayerAvatar player={me} className="size-7 rounded-md" />
            <span className="max-w-32 truncate">{me.name}</span>
            <LevelPill order={me.levels[0]} />
          </Button>
        ) : (
          <Button className="h-10">
            <UserRound />
            {tr("Who are you?", "내 프로필 선택")}
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2">
        <PlayerPicker
          players={players}
          autoFocus
          onPick={(player) => {
            setMe(player.id)
            setOpen(false)
          }}
        />
        {me && isPicked && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setMe(null)
              setOpen(false)
            }}
          >
            <X />
            {tr("Clear", "해제")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}

export default MeSelector
