r"""웹사이트(GitHub Pages)용 정적 스냅샷을 만든다.

GitHub Pages 에서는 GuildSaber API 를 브라우저에서 부를 수 없으므로(API 가 허용한 사이트만 호출 가능),
추천·플레이어 검색·기록·VS 에 필요한 데이터를 전부 정적 파일로 내보낸다.

    python export_web.py                      # data/ctx1 -> src/GuildSaber.Website/public/snapshot/guild1
    python export_web.py --no-profiles        # 플레이어 이름/아바타를 새로 받지 않고 지난번 것을 쓴다

나오는 파일 (public/snapshot/guild<길드 id>/):
    index.json     길드, 카테고리, 레벨 목록, 수집 시각
    maps.json      랭크 맵 목록 (열 이름 + 행 배열)
    players.json   플레이어 목록 (이름, 아바타, 국가, 종합/카테고리별 레벨)
    model.json     개인화 계산용 데이터 (모드의 model.json 과 같은 형식) + 레벨별 전체 추천 점수
    players/<id>.json   그 플레이어의 기록 전부 (기록 보기 화면에서 그때그때 받는다)
"""
import argparse
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

import crawl
import recommend

HERE = Path(__file__).parent
MAP_COLS = ["id", "hash", "key", "name", "author", "mapper", "difficulty", "gameMode", "diffStar", "accStar",
            "bpm", "durationSec", "nps", "maxScore", "categoryIds", "levelIds"]


def fetch_profiles(ctx, point_id):
    """리더보드에서 공개 프로필(이름, 아바타, 국가)과 포인트만 가져온다. 연동 계정 id 같은 것은 저장하지 않는다."""
    out, page = {}, 1
    while True:
        d = crawl.get(f"/contexts/{ctx}/points/{point_id}/leaderboard?pageSize={crawl.PAGE_SIZE}&sortBy=Points&order=Desc&page={page}")
        for x in d["data"]:
            p = x["player"]
            info = p.get("playerInfo") or {}
            out[str(p["id"])] = {
                "name": info.get("username") or f"#{p['id']}",
                "avatar": info.get("avatarUrl") or "",
                "country": info.get("country") or "",
                "points": round(float(x.get("points") or 0), 2),
            }
        print(f"  profiles page {page}/{d['totalPages']}", flush=True)
        if not d["hasNextPage"]:
            return out
        page += 1


OFFICIAL_TYPES = {"Valid", "Accepted"}   # 길드가 인정한 클리어. Pending(확인 대기)은 레벨에 아직 반영되지 않는다.


def official_levels(model, rows):
    """cat -> player -> 길드 레벨. API 의 level-stats 와 같은 규칙: 1레벨부터 빠짐없이 완료한 곳까지
    (중간 레벨을 건너뛰고 깬 위쪽 레벨은 잠긴 것으로 친다)."""
    done = {}
    for pid, mid, typ, *_ in rows:
        if typ in OFFICIAL_TYPES and mid in model.maps:
            for cat, order, lid in model.map_lists[mid]:
                key = (cat, pid, order)
                done[key] = done.get(key, 0) + 1
    need = {(l.get("categoryId"), l["order"]): l.get("requiredPassCount") or 1 for l in model.lists.values()}
    out = {}
    for (cat, pid, order), n in done.items():
        if n >= need.get((cat, order), 1):
            out.setdefault(cat, {}).setdefault(pid, set()).add(order)
    levels = {}
    for cat, players in out.items():
        levels[cat] = {}
        for pid, orders in players.items():
            lvl = 0
            while lvl + 1 in orders:
                lvl += 1
            levels[cat][pid] = lvl
    for c in list(model.cat_name):
        levels.setdefault(c, {})
    return levels


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return path.stat().st_size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--context", type=int, default=1)
    ap.add_argument("--data", default=str(HERE / "data"))
    ap.add_argument("--out", default=str(HERE.parents[1] / "src" / "GuildSaber.Website" / "public" / "snapshot"))
    ap.add_argument("--no-profiles", action="store_true")
    a = ap.parse_args()

    ctx_dir = Path(a.data) / f"ctx{a.context}"
    guild, levels, maps, rows, state = recommend.load(ctx_dir)
    model = recommend.Model(guild, levels, maps, rows)
    out = Path(a.out) / f"guild{guild['guild']['id']}"

    profiles_path = ctx_dir / "profiles.json"
    if a.no_profiles and profiles_path.exists():
        profiles = json.loads(profiles_path.read_text(encoding="utf-8"))
    else:
        profiles = fetch_profiles(a.context, guild["contexts"][0]["pointIds"][0])
        write(profiles_path, profiles)

    cats = [0] + [c["id"] for c in guild["categories"]]
    sizes = {}

    # ---- index.json
    lists = sorted(model.lists.values(), key=lambda l: (l.get("categoryId") or 0, l["order"]))
    g = guild["guild"]
    sizes["index.json"] = write(out / "index.json", {
        "schema": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "collectedAt": state.get("lastCrawlAt"),
        "guild": {"id": g["id"], "name": g["info"]["name"], "smallName": g["info"]["smallName"],
                  "description": g["info"]["description"], "color": g["info"]["color"]},
        "contextId": a.context,
        "categories": [{"id": c["id"], "name": c["info"]["name"]} for c in guild["categories"]],
        "levels": [{"id": l["id"], "categoryId": l.get("categoryId") or 0, "order": l["order"], "name": l["info"]["name"],
                    "color": l["info"].get("color") or 0, "mapCount": len(model.list_maps[l["id"]])}
                   for l in lists if model.list_maps[l["id"]]],
        "specialOrders": sorted(recommend.SPECIAL_ORDERS),
        "counts": {"players": len(model.player_maps), "passes": len(model.passed), "maps": len(maps)},
    })

    # ---- maps.json
    sizes["maps.json"] = write(out / "maps.json", {
        "cols": MAP_COLS,
        "rows": [[m.get(c) for c in MAP_COLS] for m in sorted(maps.values(), key=lambda m: m["id"])],
    })

    # ---- players.json : 레벨은 "1부터 빠짐없이 이어진 곳까지"(길드 레벨), max 는 깬 곡 중 가장 높은 레벨
    by_player = {}
    for r in rows:
        by_player.setdefault(r[0], []).append(r)
    official = official_levels(model, rows)
    players = []
    for pid in sorted(by_player):
        prof = profiles.get(str(pid), {})
        players.append({
            "id": pid,
            "name": prof.get("name") or f"#{pid}",
            "avatar": prof.get("avatar") or "",
            "country": prof.get("country") or "",
            "points": prof.get("points") or 0,
            "passes": len(model.player_maps.get(pid, ())),
            "levels": [official[c or None].get(pid, 0) for c in cats],
            "max": [model.max_level[c or None].get(pid, 0) for c in cats],
        })
    sizes["players.json"] = write(out / "players.json", {"cats": cats, "players": players})

    # ---- model.json : 개인화 계산용 + 레벨별 전체 추천
    data = model.export_model()
    recs = {}
    for lid in model.lists:
        if not model.list_maps[lid]:
            continue
        scores, detail, sample = model.global_scores(lid)
        recs[str(lid)] = {
            "sample": sample,
            # [mapId, 점수, 클리어 수, 승급에 쓰인 횟수, 승급곡 비율 %, 또래 클리어율 %]
            "maps": [[m, round(s, 7), detail[m]["passes"], detail[m]["levelUps"],
                      round(detail[m]["levelUpShare"] * 100, 1), round(detail[m]["peerRate"] * 100, 1)]
                     for m, s in scores.items()],
        }
    data["recs"] = recs
    sizes["model.json"] = write(out / "model.json", data)

    # ---- players/<id>.json : [mapId, 상태, 시각, 포인트, 점수, 모디파이어, 미스, BeatLeader 점수 id(없으면 0)]
    shutil.rmtree(out / "players", ignore_errors=True)
    total = 0
    for pid, rs in by_player.items():
        slim = [[r[1], r[2], r[3], r[4], r[5], r[6], r[7], (r[9] if len(r) > 9 else 0) or 0] for r in rs if r[1] in maps]
        slim.sort(key=lambda r: r[2], reverse=True)
        total += write(out / "players" / f"{pid}.json", slim)
    sizes[f"players/*.json ({len(by_player)} files)"] = total

    for name, size in sizes.items():
        print(f"  {name:36} {size / 1024:9.0f} KB")
    print(f"-> {out}")


if __name__ == "__main__":
    main()
