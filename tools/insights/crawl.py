"""GuildSaber 클리어 기록 수집기 (증분 업데이트 지원).

컨텍스트 하나의 레벨 / 랭크맵 / 플레이어별 랭크점수를 data/ctx<N>/ 아래에 저장한다.

    python crawl.py            # 처음이면 전체 수집, 그 뒤로는 "마지막 수집 이후 것만" 받는다
    python crawl.py --full     # 전부 다시 받기
    python crawl.py --guild 2 --context 2

증분 업데이트 방식 (state.json 에 마지막 수집 시각과 플레이어별 상태를 기록)
  1) 리더보드에서 플레이어 목록과 클리어 수를 받는다 (요청 9번 정도).
  2) 클리어 수가 지난번과 같은 플레이어는 건너뛴다.
  3) 달라진 플레이어는 최신순으로 받다가, 이미 가진 가장 최근 기록 날짜보다 오래된 페이지를 만나면 멈춘다.
  4) 합친 결과가 서버의 총 개수와 안 맞으면(예: 옛날 기록이 뒤늦게 import 된 경우) 그 플레이어만 전체 재수집.
  5) 새로 가입한 플레이어는 전체 수집.
"""
import argparse
import gzip
import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://api-dev.guildsaber.com"
UA = "gs-recommend-prototype/0.1"
PAGE_SIZE = 100
PASS_TYPES = ("Valid", "Accepted", "Pending")


def get(path, tries=6):
    url = BASE + path
    delay = 2.0
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "gzip", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                return json.loads(raw)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < tries - 1:
                time.sleep(float(e.headers.get("Retry-After") or delay))
                delay *= 2
                continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt < tries - 1:
                time.sleep(delay)
                delay *= 2
                continue
            raise


def slim_map(m):
    v = m["versions"][-1] if m.get("versions") else {}
    song = v.get("song") or {}
    diff = v.get("difficulty") or {}
    info = song.get("info") or {}
    stats = song.get("stats") or {}
    dstats = diff.get("stats") or {}
    return {
        "id": int(m["id"]),
        "diffStar": m["rating"]["diffStar"],
        "accStar": m["rating"]["accStar"],
        "categoryIds": m.get("categoryIds") or [],
        "levelIds": m.get("levelIds") or [],
        "hash": song.get("hash"),
        "key": song.get("key"),
        "name": info.get("name"),
        "author": info.get("authorName"),
        "mapper": info.get("mapperName"),
        "difficulty": diff.get("difficulty"),
        "gameMode": diff.get("gameMode"),
        "blLeaderboardId": diff.get("blLeaderboardId"),
        "bpm": stats.get("bpm"),
        "durationSec": stats.get("durationSec"),
        "nps": dstats.get("notesPerSecond"),
        "njs": dstats.get("njs"),
        "maxScore": dstats.get("maxScore"),
        "minAccuracy": (m.get("requirements") or {}).get("minAccuracy"),
        "needConfirmation": (m.get("requirements") or {}).get("needConfirmation"),
    }


def slim_score(x):
    """[playerId, rankedMapId, type, setAt, rawPoints, effectiveScore, modifiers, misses, isSelected, beatLeaderScoreId]"""
    r = x.get("rankedScore", x)
    s = r["score"]
    return [
        int(r["playerId"]),
        int(r["rankedMapId"]),
        r["type"],
        s["setAt"],
        r.get("rawPoints"),
        r.get("effectiveScore"),
        s.get("modifiers"),
        (s.get("missedNotes") or 0) + (s.get("badCuts") or 0),
        bool(r.get("isSelected")),
        s.get("beatLeaderScoreId"),                     # 리플레이 주소용. ScoreSaber 점수는 None
    ]


ROW_VERSION = 2                                         # 2: beatLeaderScoreId 추가


def keep_first_dates(rows, old_rows):
    """점수를 갱신했어도 "처음 깬 날짜"는 유지한다."""
    old = {r[1]: r for r in old_rows}
    out = []
    for r in rows:
        o = old.get(r[1])
        if o and o[2] in PASS_TYPES and r[2] in PASS_TYPES and o[3] < r[3]:
            r = r[:3] + [o[3]] + r[4:]
        out.append(r)
    return sorted(out, key=lambda r: r[3])


def fetch_full(pid, ctx):
    q = f"/players/{pid}/contexts/{ctx}/ranked-scores?pageSize={PAGE_SIZE}&sortBy=ScoreTime&order=Asc&page="
    d = get(q + "1")
    rows = [slim_score(x) for x in d["data"]]
    for p in range(2, d["totalPages"] + 1):
        rows += [slim_score(x) for x in get(q + str(p))["data"]]
    return rows, d["totalCount"], d["totalPages"]


def fetch_newer(pid, ctx, old_rows):
    """최신순으로 받다가 이미 가진 날짜보다 오래된 곳에서 멈추고, 기존 기록과 합친다."""
    latest = max((r[3] for r in old_rows), default="")
    q = f"/players/{pid}/contexts/{ctx}/ranked-scores?pageSize={PAGE_SIZE}&sortBy=ScoreTime&order=Desc&page="
    new_rows, page, total, requests = [], 1, None, 0
    while True:
        d = get(q + str(page))
        requests += 1
        total = d["totalCount"]
        rows = [slim_score(x) for x in d["data"]]
        new_rows += rows
        if not d["hasNextPage"] or not rows or min(r[3] for r in rows) <= latest:
            break
        page += 1

    merged = {r[1]: r for r in old_rows}               # 맵 하나당 점수 하나
    for r in new_rows:
        old = merged.get(r[1])
        if old and old[2] in PASS_TYPES and r[2] in PASS_TYPES and old[3] < r[3]:
            r = r[:3] + [old[3]] + r[4:]                # 점수를 갱신했어도 "처음 깬 날짜"는 유지
        merged[r[1]] = r
    rows = sorted(merged.values(), key=lambda r: r[3])
    return rows, total, requests


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--guild", type=int, default=1)
    ap.add_argument("--context", type=int, default=1)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--out", default="data")
    ap.add_argument("--full", action="store_true", help="증분 대신 전부 다시 받기")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    out = Path(a.out) / f"ctx{a.context}"
    pdir = out / "players"
    pdir.mkdir(parents=True, exist_ok=True)
    started = datetime.now(timezone.utc).isoformat(timespec="seconds")

    state_file = out / "state.json"
    state = {"lastCrawlAt": None, "players": {}}
    if state_file.exists() and not a.full:
        state = json.loads(state_file.read_text(encoding="utf-8"))
    elif (out / "players.json").exists() and not a.full:
        # state.json 없이 받아 둔 데이터가 있으면 거기서 상태를 복원한다
        for pid, n in json.loads((out / "players.json").read_text(encoding="utf-8")):
            f = pdir / f"{pid}.json"
            if f.exists():
                state["players"][str(pid)] = {"passCount": n, "total": len(json.loads(f.read_text(encoding="utf-8")))}
        state["lastCrawlAt"] = datetime.fromtimestamp((out / "players.json").stat().st_mtime, timezone.utc).isoformat(timespec="seconds")
    print(f"마지막 수집: {state['lastCrawlAt'] or '없음 (전체 수집)'}", flush=True)

    # 1) 길드 메타 + 레벨 + 랭크맵 (맵이 새로 랭크되거나 레벨이 바뀔 수 있으므로 매번 받는다)
    ext = get(f"/guilds/{a.guild}/extended")
    levels = get(f"/context/{a.context}/levels")
    (out / "guild.json").write_text(json.dumps(ext, ensure_ascii=False), encoding="utf-8")
    (out / "levels.json").write_text(json.dumps(levels, ensure_ascii=False), encoding="utf-8")

    mq = f"/contexts/{a.context}/ranked-maps?pageSize={PAGE_SIZE}&includeMapsWithoutScore=true&sortBy=Id&order=Asc&page="
    first = get(mq + "1")
    maps = {}
    with ThreadPoolExecutor(a.workers) as ex:
        for d in [first] + list(ex.map(lambda p: get(mq + str(p)), range(2, first["totalPages"] + 1))):
            for m in d["data"]:
                sm = slim_map(m)
                maps[sm["id"]] = sm
    (out / "maps.json").write_text(json.dumps(list(maps.values()), ensure_ascii=False), encoding="utf-8")
    print(f"레벨 {len(levels)}개, 맵 {len(maps)}개", flush=True)

    # 2) 플레이어 목록
    point_id = next(c for c in ext["contexts"] if c["id"] == a.context)["pointIds"][0]
    lb = f"/contexts/{a.context}/points/{point_id}/leaderboard?pageSize={PAGE_SIZE}&sortBy=PassCount&order=Desc&page="
    first = get(lb + "1")
    players = []
    for d in [first] + [get(lb + str(p)) for p in range(2, first["totalPages"] + 1)]:
        players += [(int(x["player"]["id"]), x["passCount"]) for x in d["data"]]
    (out / "players.json").write_text(json.dumps(players), encoding="utf-8")

    # 3) 플레이어별 점수
    stats = {"skip": 0, "new": 0, "newer": 0, "full": 0, "requests": 0, "rows": 0}

    def update(item):
        pid, pass_count = item
        f = pdir / f"{pid}.json"
        prev = state["players"].get(str(pid))
        current = prev and f.exists() and prev.get("v") == ROW_VERSION
        if current and prev.get("passCount") == pass_count:
            return "skip", 0, 0
        if prev and f.exists() and not current:         # 예전 형식 -> 전부 다시 받되 날짜는 유지
            old_rows = json.loads(f.read_text(encoding="utf-8"))
            rows, total, requests = fetch_full(pid, a.context)
            rows = keep_first_dates(rows, old_rows)
            kind, added = "full", len(rows) - len(old_rows)
        elif current:
            old_rows = json.loads(f.read_text(encoding="utf-8"))
            rows, total, requests = fetch_newer(pid, a.context, old_rows)
            kind = "newer"
            if len(rows) != total:                      # 날짜만으로는 못 맞춘 경우 -> 전체 재수집
                rows, total, more = fetch_full(pid, a.context)
                rows = keep_first_dates(rows, old_rows)
                requests += more
                kind = "full"
            added = len(rows) - len(old_rows)
        else:
            rows, total, requests = fetch_full(pid, a.context)
            kind, added = "new", len(rows)
        f.write_text(json.dumps(rows), encoding="utf-8")
        state["players"][str(pid)] = {"passCount": pass_count, "total": total, "v": ROW_VERSION}
        return kind, requests, added

    def save_state(finished):
        if finished:
            state["lastCrawlAt"] = started
        state_file.write_text(json.dumps(state), encoding="utf-8")

    t0 = time.time()
    done = 0
    with ThreadPoolExecutor(a.workers) as ex:
        for kind, requests, added in ex.map(update, players):
            stats[kind] += 1
            stats["requests"] += requests
            stats["rows"] += added
            done += 1
            if done % 50 == 0:
                print(f"  {done}/{len(players)}  요청 {stats['requests']}  새 기록 {stats['rows']}  {time.time() - t0:.0f}s", flush=True)
                save_state(False)
    save_state(True)
    print(f"완료: 플레이어 {len(players)}명 | 변동 없음 {stats['skip']} · 신규 {stats['new']} · 이후 것만 {stats['newer']} · 전체 재수집 {stats['full']}"
          f" | 요청 {stats['requests']}번, 새 기록 {stats['rows']}건, {time.time() - t0:.0f}초", flush=True)


if __name__ == "__main__":
    sys.exit(main())
