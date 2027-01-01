"""GuildSaber 레벨별 클리어 추천도 계산 (전체 추천 + 개인화 추천).

crawl.py 가 받아 둔 data/ctx<N>/ 를 읽어서, 레벨 플레이리스트(카테고리 x 레벨)마다
"이 곡부터 깨 보세요" 순위와 추천도(%)를 계산한다.

[전체 추천] 누구에게나 같은 값. 세 가지 신호를 섞는다.
  1) 승급곡 비율  - 그 레벨을 "처음" 넘은 순간에 실제로 깬 곡. 그 레벨에서 딱 1곡만 깨고
                    넘어간 사람(1곡 승급러)은 가중치 2배.
  2) 또래 클리어율 - 최고 레벨이 L ~ L+2 인 사람들(막 그 레벨대인 사람들) 중 이 곡을 깬 비율.
  3) 전체 인기도  - 이 곡을 깬 사람 수.

[개인화 추천] 한 플레이어의 클리어 기록을 분석해서 다시 매긴 값.
  - 내가 깬 곡들과 겹치는 곡을 많이 깬 사람일수록 "나와 비슷한 사람"으로 보고(희귀한 곡이 겹칠수록 가중),
  - 그 사람들이 그 레벨에서 무엇을 깼는지 / 무엇으로 승급했는지를 유사도로 가중해서 점수를 낸 뒤
  - 전체 추천과 섞는다. 클리어 기록이 적을수록 전체 추천 쪽 비중이 커진다.
  - 이미 깬 곡은 순위에서 빠진다.

    python recommend.py                       # recommendations.json + model.json 생성 (모드가 읽는 파일)
    python recommend.py --show Tech 12        # Tech Lvl 12 전체 추천
    python recommend.py --player 1234         # 그 플레이어(GuildSaber id)의 카테고리별 다음 레벨 개인화 추천
    python recommend.py --beatleader 7656...  # BeatLeader(스팀) id 로 플레이어를 찾아서 같은 출력
    python recommend.py --eval 3000           # 과거 승급 기록으로 추천 정확도 검증
"""
import argparse
import json
import math
import random
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

PASS_TYPES = {"Valid", "Accepted", "Pending"}   # Pending = 조건은 충족했고 관리자 확인만 남은 클리어
W_GATEWAY, W_PEER, W_POP = 0.45, 0.35, 0.20
SOLO_WEIGHT = 2.0            # 그 레벨에서 1곡만 깨고 넘어간 사람의 승급곡 가중치
PEER_WEIGHTS = {0: 1.0, 1: 0.7, 2: 0.4}   # (최고 레벨 - L) -> 가중치
FULL_CONF_GATEWAY = 30       # 승급 표본이 이만큼은 돼야 승급 신호를 온전히 믿는다
FULL_CONF_PEER = 20
SPECIAL_ORDERS = {100}       # Lvl 100 같은 번외 레벨은 레벨 진행 계산에서 제외

# 개인화
NEIGHBORS = 60               # 유사도 상위 몇 명까지 볼지
W_PERSONAL = 0.7             # 기록이 충분할 때 개인화 점수의 비중
FULL_CONF_HISTORY = 15       # 클리어가 이만큼은 돼야 개인화를 온전히 믿는다
P_GATEWAY = 0.5              # 개인화 점수 안에서 (비슷한 사람의 승급곡) : (비슷한 사람의 클리어율)


def load(ctx_dir):
    ctx_dir = Path(ctx_dir)
    levels = json.loads((ctx_dir / "levels.json").read_text(encoding="utf-8"))
    guild = json.loads((ctx_dir / "guild.json").read_text(encoding="utf-8"))
    maps = {m["id"]: m for m in json.loads((ctx_dir / "maps.json").read_text(encoding="utf-8"))}
    rows = []
    for f in sorted((ctx_dir / "players").glob("*.json")):
        rows.extend(json.loads(f.read_text(encoding="utf-8")))
    state = {}
    if (ctx_dir / "state.json").exists():
        state = json.loads((ctx_dir / "state.json").read_text(encoding="utf-8"))
    return guild, levels, maps, rows, state


class Model:
    def __init__(self, guild, levels, maps, rows):
        self.maps = maps
        self.cat_name = {c["id"]: c["info"]["name"] for c in guild["categories"]}
        self.cat_name[None] = "All"
        self.lists = {l["id"]: l for l in levels if l["type"] == "RankedMapList"}
        self.list_of = {(l.get("categoryId"), l["order"]): lid for lid, l in self.lists.items()}

        # (player, map) -> 가장 이른 클리어 시각
        self.passed = {}
        for pid, mid, typ, set_at, *_ in rows:
            if typ in PASS_TYPES and mid in maps:
                k = (pid, mid)
                if k not in self.passed or set_at < self.passed[k]:
                    self.passed[k] = set_at

        self.player_maps = defaultdict(set)
        self.passers = defaultdict(set)
        for pid, mid in self.passed:
            self.player_maps[pid].add(mid)
            self.passers[mid].add(pid)
        n_players = max(1, len(self.player_maps))
        # 희귀한 곡일수록 "취향/실력이 비슷하다"는 증거로서 가치가 크다
        self.idf = {mid: math.log(1.0 + n_players / len(ps)) for mid, ps in self.passers.items()}
        self.norm = {pid: math.sqrt(sum(self.idf[m] ** 2 for m in ms)) for pid, ms in self.player_maps.items()}

        self.map_lists = defaultdict(list)      # mapId -> [(categoryId, order, levelId)]
        self.list_maps = defaultdict(list)      # levelId -> [mapId]
        for mid, m in maps.items():
            for lid in m["levelIds"]:
                l = self.lists.get(lid)
                if l:
                    self.map_lists[mid].append((l.get("categoryId"), l["order"], lid))
                    self.list_maps[lid].append(mid)

        # 카테고리 체인별 진행 기록
        chain = defaultdict(lambda: defaultdict(list))
        for (pid, mid), t in self.passed.items():
            for cat, order, _ in self.map_lists[mid]:
                chain[cat][pid].append((t, order, mid))
        self.max_level = defaultdict(dict)      # cat -> player -> 깬 곡 중 가장 높은 레벨
        self.guild_level = defaultdict(dict)    # cat -> player -> 길드 레벨(1부터 빠짐없이 이어진 곳까지)
        self.gateway = defaultdict(lambda: defaultdict(dict))   # cat -> mapId -> {player: 가중치}
        self.events = []                        # (player, cat, order, mapId, time) = 승급 순간
        for cat, players in chain.items():
            for pid, ps in players.items():
                ps.sort()
                at_level = defaultdict(int)
                for _, order, _ in ps:
                    at_level[order] += 1
                cur = 0
                for t, order, mid in ps:
                    if order in SPECIAL_ORDERS:
                        continue
                    if order > cur:             # 처음으로 이 레벨을 넘은 순간
                        cur = order
                        self.gateway[cat][mid][pid] = SOLO_WEIGHT if at_level[order] == 1 else 1.0
                        self.events.append((pid, cat, order, mid, t))
                self.max_level[cat][pid] = cur
                lvl = 0
                while at_level.get(lvl + 1):
                    lvl += 1
                self.guild_level[cat][pid] = lvl

    # ---------------------------------------------------------------- 전체 추천
    def global_scores(self, lid, exclude=None):
        """levelId -> ({mapId: 점수 0~1}, {mapId: 세부}, 표본) . exclude = 검증 때 빼고 계산할 플레이어"""
        l = self.lists[lid]
        cat, order = l.get("categoryId"), l["order"]
        mids = self.list_maps[lid]
        special = order in SPECIAL_ORDERS
        peers = {}
        if not special:
            for pid, mx in self.max_level[cat].items():
                w = PEER_WEIGHTS.get(mx - order)
                if w and pid != exclude:
                    peers[pid] = w
        peer_total = sum(peers.values())

        gw, gw_n, peer, pop = {}, {}, {}, {}
        for mid in mids:
            g = self.gateway[cat].get(mid, {})
            gw[mid] = sum(w for p, w in g.items() if p != exclude)
            gw_n[mid] = sum(1 for p in g if p != exclude)
            pp = self.passers.get(mid, ())
            peer[mid] = sum(peers.get(p, 0.0) for p in pp) / peer_total if peer_total else 0.0
            pop[mid] = sum(1 for p in pp if p != exclude)
        gw_total = sum(gw.values())
        gw_events = sum(gw_n.values())
        share = {m: (gw[m] / gw_total if gw_total else 0.0) for m in mids}

        mx_g = max(share.values(), default=0) or 1.0
        mx_r = max(peer.values(), default=0) or 1.0
        mx_p = max(pop.values(), default=0) or 1.0
        # 표본이 적으면 그 신호의 비중을 줄이고 나머지로 채운다
        wg = W_GATEWAY * min(1.0, gw_events / FULL_CONF_GATEWAY)
        wr = W_PEER * min(1.0, len(peers) / FULL_CONF_PEER)
        wsum = wg + wr + W_POP
        scores = {m: (wg * share[m] / mx_g + wr * peer[m] / mx_r + W_POP * pop[m] / mx_p) / wsum for m in mids}
        detail = {m: {"passes": pop[m], "levelUps": gw_n[m], "levelUpShare": share[m], "peerRate": peer[m]} for m in mids}
        return scores, detail, {"levelUps": gw_events, "peers": len(peers)}

    # ---------------------------------------------------------------- 개인화 추천
    def neighbors(self, history, exclude=None, k=None):
        """내 클리어 집합 -> {비슷한 플레이어: 유사도}. 희귀한 곡이 겹칠수록 유사도가 커진다(IDF 코사인)."""
        if not history:
            return {}
        dot = defaultdict(float)
        my_norm = 0.0
        for mid in history:
            w = self.idf.get(mid)
            if w is None:
                continue
            my_norm += w * w
            for pid in self.passers[mid]:
                dot[pid] += w * w
        dot.pop(exclude, None)
        my_norm = math.sqrt(my_norm)
        sims = {pid: d / (my_norm * self.norm[pid]) for pid, d in dot.items() if self.norm.get(pid)}
        top = sorted(sims.items(), key=lambda x: (-x[1], x[0]))[:k or NEIGHBORS]
        return dict(top)

    def personal_scores(self, lid, sims):
        """비슷한 사람들이 이 레벨에서 무엇으로 승급했고 무엇을 깼는지 -> ({mapId: 점수 0~1}, 표본 유사도 합)"""
        l = self.lists[lid]
        cat, order = l.get("categoryId"), l["order"]
        mids = self.list_maps[lid]
        special = order in SPECIAL_ORDERS
        # 그 레벨까지 올라온 비슷한 사람들만 "깰 수 있었는데 안 깬 것"으로 셀 수 있다
        reached = sum(s for p, s in sims.items() if special or self.max_level[cat].get(p, 0) >= order)
        rate, gw = {}, {}
        for mid in mids:
            rate[mid] = sum(sims.get(p, 0.0) for p in self.passers.get(mid, ())) / reached if reached else 0.0
            gw[mid] = sum(sims.get(p, 0.0) * w for p, w in self.gateway[cat].get(mid, {}).items())
        mx_r = max(rate.values(), default=0) or 1.0
        mx_g = max(gw.values(), default=0) or 1.0
        a = P_GATEWAY if any(gw.values()) else 0.0
        return {m: a * gw[m] / mx_g + (1 - a) * rate[m] / mx_r for m in mids}, reached

    def blended_scores(self, lid, history, exclude=None, sims=None):
        base, detail, sample = self.global_scores(lid, exclude)
        if sims is None:
            sims = self.neighbors(history, exclude)
        pers, reached = self.personal_scores(lid, sims)
        w = W_PERSONAL * min(1.0, len(history) / FULL_CONF_HISTORY) if reached > 0 else 0.0
        return {m: (1 - w) * base[m] + w * pers[m] for m in base}, base, detail, sample

    # ---------------------------------------------------------------- 내보내기
    def level_entries(self, lid, scores=None, detail=None, skip=()):
        if scores is None:
            scores, detail, _ = self.global_scores(lid)
        top = max((s for m, s in scores.items() if m not in skip), default=0) or 1.0
        entries = []
        for mid, s in scores.items():
            if mid in skip:
                continue
            m, d = self.maps[mid], detail[mid]
            entries.append({
                "mapId": mid,
                "hash": (m["hash"] or "").upper(),
                "characteristic": m["gameMode"],
                "difficulty": m["difficulty"],
                "name": m["name"],
                "mapper": m["mapper"],
                "rec": round(s / top * 100),
                "score": round(s, 7),
                "passes": d["passes"],
                "levelUps": d["levelUps"],
                "levelUpShare": round(d["levelUpShare"] * 100, 1),
                "peerRate": round(d["peerRate"] * 100, 1),
            })
        entries.sort(key=lambda e: (-e["rec"], -e["passes"], e["mapId"]))
        for i, e in enumerate(entries, 1):
            e["rank"] = i
        return entries

    def export(self):
        out = {}
        for lid, l in self.lists.items():
            if not self.list_maps[lid]:
                continue
            scores, detail, sample = self.global_scores(lid)
            out[str(lid)] = {
                "levelId": lid,
                "name": l["info"]["name"],
                "order": l["order"],
                "categoryId": l.get("categoryId") or 0,
                "category": self.cat_name.get(l.get("categoryId"), "?"),
                "sample": sample,
                "maps": self.level_entries(lid, scores, detail),
            }
        return out

    def export_model(self):
        """모드가 게임 안에서 개인화 계산을 할 때 쓰는 압축 데이터 (카테고리 없음 = 0)."""
        pids = sorted(self.player_maps)
        idx = {p: i for i, p in enumerate(pids)}
        return {
            "params": {"neighbors": NEIGHBORS, "wPersonal": W_PERSONAL, "fullConfHistory": FULL_CONF_HISTORY,
                       "pGateway": P_GATEWAY, "soloWeight": SOLO_WEIGHT, "specialOrders": sorted(SPECIAL_ORDERS)},
            "playerIds": pids,
            # mapId -> 깬 플레이어(인덱스)
            "passers": {str(mid): sorted(idx[p] for p in ps) for mid, ps in self.passers.items()},
            # 카테고리 -> 플레이어 인덱스 순서대로 "그 카테고리에서 깬 최고 레벨"
            "maxLevel": {str(c or 0): [self.max_level[c].get(p, 0) for p in pids] for c in self.max_level},
            # 카테고리 -> mapId -> [[일반 승급 플레이어...], [1곡 승급러...]]
            "gateway": {
                str(c or 0): {
                    str(mid): [sorted(idx[p] for p, w in g.items() if w == 1.0), sorted(idx[p] for p, w in g.items() if w != 1.0)]
                    for mid, g in by_map.items()
                }
                for c, by_map in self.gateway.items()
            },
        }


def show(model, lid, entries, sample, limit, title=""):
    l = model.lists[lid]
    print(f"\n[{model.cat_name.get(l.get('categoryId'))}] {l['info']['name']} {title} (곡 {len(model.list_maps[lid])}개, 승급 표본 {sample['levelUps']}명, 또래 {sample['peers']}명)")
    print(f"  {'순위':>3} {'추천도':>5}  {'승급':>4} {'승급%':>6} {'또래%':>6} {'클리어':>5}  곡")
    for e in entries[:limit]:
        print(f"  {e['rank']:>4} {e['rec']:>5}%  {e['levelUps']:>5} {e['levelUpShare']:>6} {e['peerRate']:>6} {e['passes']:>6}  {e['name']} [{e['difficulty']}] - {e['mapper']}")


def evaluate(model, n, seed=1, quiet=False):
    """과거의 승급 순간마다 '그때까지의 기록만 보고' 추천했을 때 실제 승급곡이 몇 위였는지 본다."""
    rng = random.Random(seed)
    events = [e for e in model.events if e[2] >= 2 and len(model.list_maps[model.list_of[(e[1], e[2])]]) >= 8]
    rng.shuffle(events)
    events = events[:n]
    names = ["무작위(기대값)", "인기순(클리어 수)", "전체 추천", "개인화 추천"]
    hits = {k: [0, 0, 0, 0.0] for k in names}       # top1, top3, top5, MRR
    used = 0
    for pid, cat, order, target, t in events:
        lid = model.list_of[(cat, order)]
        history = {m for m in model.player_maps[pid] if model.passed[(pid, m)] < t}
        if len(history) < 3:
            continue
        cands = [m for m in model.list_maps[lid] if m not in history]
        if target not in cands:
            continue
        used += 1
        blended, base, detail, _ = model.blended_scores(lid, history, exclude=pid)
        rankings = {
            "인기순(클리어 수)": lambda m: detail[m]["passes"],
            "전체 추천": lambda m: base[m],
            "개인화 추천": lambda m: blended[m],
        }
        for k, key in rankings.items():
            ranked = sorted(cands, key=lambda m: (-key(m), m))
            r = ranked.index(target) + 1
            h = hits[k]
            h[0] += r <= 1
            h[1] += r <= 3
            h[2] += r <= 5
            h[3] += 1.0 / r
        c = len(cands)
        h = hits["무작위(기대값)"]
        h[0] += 1 / c
        h[1] += min(1, 3 / c)
        h[2] += min(1, 5 / c)
        h[3] += sum(1 / i for i in range(1, c + 1)) / c
    if quiet:
        return {k: [h[0] / used, h[1] / used, h[2] / used, h[3] / used] for k, h in hits.items()}
    print(f"\n검증: 승급 순간 {used}건 (실제로 승급에 쓴 곡이 추천 몇 위 안에 있었나)")
    print(f"  {'방식':<14} {'1위 적중':>8} {'3위 안':>8} {'5위 안':>8} {'MRR':>7}")
    for k in names:
        h = hits[k]
        print(f"  {k:<14} {h[0] / used * 100:>7.1f}% {h[1] / used * 100:>7.1f}% {h[2] / used * 100:>7.1f}% {h[3] / used:>7.3f}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/ctx1")
    ap.add_argument("--out", default="recommendations.json")
    ap.add_argument("--model-out", default="model.json")
    ap.add_argument("--show", nargs=2, metavar=("CATEGORY", "LEVEL"))
    ap.add_argument("--player", type=int, help="GuildSaber 플레이어 id")
    ap.add_argument("--beatleader", help="BeatLeader(스팀) id - GuildSaber 플레이어 id 를 API 로 조회")
    ap.add_argument("--eval", type=int, metavar="N", help="승급 기록 N건으로 정확도 검증")
    ap.add_argument("--dump-cases", metavar="PATH", help="모드 계산 검증용 기대값 파일 쓰기")
    ap.add_argument("--limit", type=int, default=10)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    if a.beatleader and a.player is None:
        import urllib.request
        req = urllib.request.Request(f"https://api-dev.guildsaber.com/players/lookup/beatleader/{a.beatleader}",
                                     headers={"User-Agent": "gs-recommend-prototype/0.1"})
        a.player = int(json.loads(urllib.request.urlopen(req, timeout=30).read()))
        print(f"GuildSaber 플레이어 id: {a.player}")

    guild, levels, maps, rows, state = load(a.data)
    model = Model(guild, levels, maps, rows)

    out_levels = model.export()
    meta = {
        "schema": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataCollectedAt": state.get("lastCrawlAt"),
        "guildId": guild["guild"]["id"],
        "guild": guild["guild"]["info"]["name"],
        "contextId": guild["contexts"][0]["id"],
        "players": len(model.player_maps),
        "passes": len(model.passed),
    }
    Path(a.out).write_text(json.dumps({**meta, "levels": out_levels}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    Path(a.model_out).write_text(json.dumps({**meta, **model.export_model()}, separators=(",", ":")), encoding="utf-8")
    print(f"{a.out}, {a.model_out}: 레벨 플레이리스트 {len(out_levels)}개 | 플레이어 {meta['players']}명, 클리어 {meta['passes']}건 | 수집 시각 {meta['dataCollectedAt']}")

    if a.show:
        cat = next((c for c, n in model.cat_name.items() if n.lower() == a.show[0].lower()), "?")
        lid = model.list_of.get((cat, int(a.show[1])))
        if lid is None:
            sys.exit(f"없는 레벨: {a.show}")
        lv = out_levels[str(lid)]
        show(model, lid, lv["maps"], lv["sample"], a.limit, "전체 추천")

    if a.player is not None:
        history = model.player_maps.get(a.player, set())
        sims = model.neighbors(history, exclude=a.player)
        print(f"\n플레이어 {a.player}: 클리어 {len(history)}곡, 비슷한 플레이어 {len(sims)}명")
        for cat, name in model.cat_name.items():
            cur = model.guild_level[cat].get(a.player, 0)
            lid = model.list_of.get((cat, cur + 1))
            print(f"\n== {name}: 현재 Lvl {cur}" + ("" if lid else " (다음 레벨 없음)"))
            if lid:
                blended, base, detail, sample = model.blended_scores(lid, history, sims=sims)
                show(model, lid, model.level_entries(lid, blended, detail, skip=history), sample, a.limit, "개인화 추천")

    if a.dump_cases:
        # 모드(C#) 계산과 맞춰 보기 위한 기대값: 플레이어 x 그 사람의 다음 레벨 플레이리스트
        rng = random.Random(7)
        pids = [p for p, ms in model.player_maps.items() if len(ms) >= 3]
        cases = []
        for pid in rng.sample(pids, min(40, len(pids))):
            history = model.player_maps[pid]
            sims = model.neighbors(history, exclude=pid)
            for cat in model.cat_name:
                lid = model.list_of.get((cat, model.guild_level[cat].get(pid, 0) + 1))
                if lid is None or not model.list_maps[lid]:
                    continue
                # 모드는 내보낸 파일의 (반올림된) 전체 점수를 쓰므로 같은 값을 쓴다
                base = {e["mapId"]: e["score"] for e in out_levels[str(lid)]["maps"]}
                pers, reached = model.personal_scores(lid, sims)
                w = W_PERSONAL * min(1.0, len(history) / FULL_CONF_HISTORY) if reached > 0 else 0.0
                blended = {m: (1 - w) * base[m] + w * pers[m] for m in base}
                detail = model.global_scores(lid)[1]
                entries = model.level_entries(lid, blended, detail, skip=history)
                cases.append({"playerId": pid, "history": sorted(history), "levelId": lid,
                              "expected": [[e["mapId"], e["rank"], e["rec"]] for e in entries]})
        Path(a.dump_cases).write_text(json.dumps(cases), encoding="utf-8")
        print(f"{a.dump_cases}: 테스트 케이스 {len(cases)}개")

    if a.eval:
        evaluate(model, a.eval)


if __name__ == "__main__":
    main()
