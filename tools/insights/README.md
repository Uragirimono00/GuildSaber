# Insights data tools

The recommend / players / versus pages of the website read a static snapshot
(`src/GuildSaber.Website/public/snapshot/guild<id>/`) instead of calling the API.
These scripts build it from the public GuildSaber API. Python 3.10+, no dependencies.

```sh
python crawl.py          # collect ranked maps and scores into ./data (incremental: only what changed since the last run)
python export_web.py     # ./data -> ../../src/GuildSaber.Website/public/snapshot
```

- `crawl.py` keeps the date of the last run in `data/ctx<id>/state.json` and only asks for newer scores next time.
- `recommend.py` is the scoring model (level-up maps, same-level clear rate, popularity, similar players).
  `src/features/insights/lib/engine.ts` is the same model in TypeScript and gives identical results.
- `export_web.py` writes `index.json`, `maps.json`, `players.json`, `model.json` and one `players/<id>.json` per player.
  Only what the leaderboard shows publicly is kept (name, avatar, country, points, scores).

Commit the regenerated snapshot to publish it.
