"""PRAKRITI: the procedural regional atlas.

Layout (docs/simulation/v3-world.md): six founding regions stand in a ring around an inner sea. Each
region is an identical copy of one procedurally generated template (so the primary, isolated experiment
starts from exactly matched land), oriented the same way relative to its own surroundings:

* the outer edge (local ``y = 0``) is a range of impassable peaks; the inner edge is shore sea;
* the west and east edges are ridges with one pass each; region ``k``'s east pass leads through mountain
  link ``k`` (an identical highland strip, different from the home lands) to region ``k+1``'s west pass;
* rivers rise in the high ground and flow downhill to lakes or the sea; fertile land lies along them.

The links and the open sea are impassable until the pre-specified contact year (``AtlasConfig.contact_year``):
before it, no person, good or message can leave a region. After it, travel must still be undertaken by
people (exploration, migration, trade).

All tiles live in flat arrays indexed ``0..T-1``: region ``r`` occupies ``r*S*S + y*S + x`` and link ``k``
occupies ``6*S*S + k*L*W + j*W + i`` (``j`` along the link from region ``k``'s side). Path finding never
enters water or peaks: a travel target on such a tile is rejected (the V2 water-tile weakness cannot recur).
"""

from __future__ import annotations

import heapq
from collections import deque
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from ethosutra.core.canonical import canonical_hash
from ethosutra.core.rng import stream
from ethosutra.v3.config import AtlasConfig, ResourceConfig

TERRAIN: tuple[str, ...] = ("sea", "lake", "mountain", "hills", "forest", "plains", "fertile", "marsh", "highland")
T_SEA, T_LAKE, T_MOUNTAIN, T_HILLS, T_FOREST, T_PLAINS, T_FERTILE, T_MARSH, T_HIGHLAND = range(9)
WATER = (T_SEA, T_LAKE)
IMPASSABLE = (T_SEA, T_LAKE, T_MOUNTAIN)
# Travel time to cross one tile, in tenths of an hour (1 km on foot; rivers add a ford).
MOVE_COST = {T_HILLS: 7, T_FOREST: 6, T_PLAINS: 3, T_FERTILE: 3, T_MARSH: 8, T_HIGHLAND: 6}
RIVER_EXTRA = 3
N_REGIONS = 6
UNREACHABLE = -1


class AtlasError(RuntimeError):
    pass


def _value_noise(gen: np.random.Generator, width: int, height: int, cell: int) -> np.ndarray:
    gh, gw = height // cell + 2, width // cell + 2
    lattice = gen.integers(0, 1001, size=(gh, gw), dtype=np.int64)
    ys, xs = np.mgrid[0:height, 0:width]
    gy, fy = ys // cell, ys % cell
    gx, fx = xs // cell, xs % cell
    c = cell
    num = (
        lattice[gy, gx] * (c - fx) * (c - fy)
        + lattice[gy, gx + 1] * fx * (c - fy)
        + lattice[gy + 1, gx] * (c - fx) * fy
        + lattice[gy + 1, gx + 1] * fx * fy
    )
    out: np.ndarray = num // (c * c)
    return out


def _fractal(gen: np.random.Generator, width: int, height: int, cell: int) -> np.ndarray:
    coarse = _value_noise(gen, width, height, cell)
    fine = _value_noise(gen, width, height, max(2, cell // 2))
    out: np.ndarray = (coarse * 2 + fine) // 3
    return out


def _bfs_distance(mask: np.ndarray) -> np.ndarray:
    """Chebyshev distance (8-neighbour BFS) from every cell to the nearest True cell."""
    h, w = mask.shape
    dist = np.full((h, w), 10**6, dtype=np.int64)
    q: deque[tuple[int, int]] = deque()
    for y, x in zip(*np.nonzero(mask), strict=True):
        dist[y, x] = 0
        q.append((int(y), int(x)))
    while q:
        y, x = q.popleft()
        d = dist[y, x] + 1
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and dist[ny, nx] > d:
                    dist[ny, nx] = d
                    q.append((ny, nx))
    return dist


@dataclass
class Template:
    terrain: np.ndarray  # (h, w) uint8
    elevation: np.ndarray
    river: np.ndarray  # bool
    ore: np.ndarray
    clay: np.ndarray


def _land_component(terrain: np.ndarray, start: tuple[int, int]) -> np.ndarray:
    h, w = terrain.shape
    seen = np.zeros((h, w), dtype=bool)
    sy, sx = start
    if terrain[sy, sx] in IMPASSABLE:
        return seen
    q = deque([start])
    seen[sy, sx] = True
    while q:
        y, x = q.popleft()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and not seen[ny, nx] and terrain[ny, nx] not in IMPASSABLE:
                    seen[ny, nx] = True
                    q.append((ny, nx))
    return seen


def region_template(cfg: AtlasConfig, seed: int) -> tuple[Template, tuple[int, int]]:
    """Generate the founding-region template and its founding site (x, y). Deterministic in the seed."""
    s = cfg.region_size
    py = s // 2
    for attempt in range(60):
        gen = stream(seed, "atlas", "region", attempt)
        noise = _fractal(gen, s, s, cfg.noise_cell)
        noise2 = _fractal(gen, s, s, max(2, cfg.noise_cell - 1))
        ys, xs = np.mgrid[0:s, 0:s]
        grad = 1000 - (ys * 1000) // (s - 1)
        elev = (grad * 50 + noise * 50) // 100
        terr = np.full((s, s), T_PLAINS, dtype=np.uint8)
        terr[ys >= s - cfg.coast_rows] = T_SEA
        terr[ys < cfg.mountain_rows] = T_MOUNTAIN
        side = (xs == 0) | (xs == s - 1)
        terr[side & (ys < s - cfg.coast_rows)] = T_MOUNTAIN
        interior = terr == T_PLAINS
        terr[interior & (elev >= cfg.peak_level)] = T_MOUNTAIN
        lakes = interior & (elev < cfg.lake_level) & (ys < s - cfg.coast_rows - 2)
        terr[lakes] = T_LAKE
        # passes through the side ridges, with a short approach of highland
        for x in (0, s - 1):
            terr[py, x] = T_HIGHLAND
        for x in (1, s - 2):
            if terr[py, x] in IMPASSABLE:
                terr[py, x] = T_HIGHLAND
        # rivers by steepest descent from the highest interior land tiles
        river = np.zeros((s, s), dtype=bool)
        land = ~np.isin(terr, IMPASSABLE)
        cand = [(-int(elev[y, x]), int(y), int(x)) for y, x in zip(*np.nonzero(land), strict=True)]
        cand.sort()
        sources: list[tuple[int, int]] = []
        for _, y, x in cand:
            if all(max(abs(y - a), abs(x - b)) >= s // 4 for a, b in sources):
                sources.append((y, x))
            if len(sources) >= cfg.river_sources:
                break
        # rivers follow a routing surface dominated by the regional slope, so they reach the sea or a lake
        route = (grad * 62 + noise * 38) // 100
        for y0, x0 in sources:
            y, x = y0, x0
            for _ in range(s * 3):
                if terr[y, x] in WATER:
                    break
                river[y, x] = True
                best: tuple[int, int, int] | None = None
                for dy, dx in ((1, 0), (0, 1), (0, -1), (-1, 0)):
                    ny, nx = y + dy, x + dx
                    if not (0 <= ny < s and 0 <= nx < s) or terr[ny, nx] == T_MOUNTAIN:
                        continue
                    key = (int(route[ny, nx]), ny, nx)
                    if best is None or key < best:
                        best = key
                if best is None:
                    break
                _, ny, nx = best
                if route[ny, nx] >= route[y, x]:
                    route[ny, nx] = route[y, x] - 1
                y, x = ny, nx
        water = np.isin(terr, WATER) | river
        dist_water = _bfs_distance(water)
        dist_fresh = _bfs_distance((terr == T_LAKE) | river)
        moisture = np.clip(1000 - dist_water * 90, 0, 1000)
        moisture = (moisture * 50 + noise2 * 50) // 100
        land = ~np.isin(terr, IMPASSABLE)
        hills = land & (elev >= cfg.hill_level) & (terr != T_HIGHLAND)
        terr[hills] = T_HILLS
        land_rest = land & ~hills & (terr != T_HIGHLAND)
        near_lake = _bfs_distance(np.isin(terr, WATER)) <= 1
        marsh = land_rest & near_lake & (elev < cfg.lake_level + 70) & (moisture >= 700) & ~river
        terr[marsh] = T_MARSH
        fertile = land_rest & ~marsh & (dist_fresh <= cfg.fertile_river_distance)
        terr[fertile] = T_FERTILE
        forest = land_rest & ~marsh & ~fertile & (moisture >= cfg.forest_moisture)
        terr[forest] = T_FOREST
        ore = (terr == T_HILLS) & (gen.integers(0, 1000, size=(s, s)) < cfg.ore_deposit_permille)
        clay = ~np.isin(terr, (*IMPASSABLE, T_HILLS)) & (dist_fresh <= cfg.clay_river_distance)
        # founding site: fresh water at hand, good land, central, equidistant from both passes
        best_site: tuple[int, int, int] | None = None
        for y, x in zip(*np.nonzero(np.isin(terr, (T_FERTILE, T_PLAINS))), strict=True):
            y, x = int(y), int(x)  # noqa: PLW2901
            if dist_fresh[y, x] > 1 or y < s // 3 or y > s - cfg.coast_rows - 3:
                continue
            score = -abs(x - (s - 1 - x)) * 10 - abs(y - s // 2) * 6 + (40 if terr[y, x] == T_FERTILE else 0)
            key = (-score, y, x)
            if best_site is None or key < best_site:
                best_site = key
        if best_site is None:
            continue
        site = (best_site[2], best_site[1])
        comp = _land_component(terr, (site[1], site[0]))
        if not (comp[py, 0] and comp[py, s - 1]) or comp.sum() < (s * s) // 3:
            continue
        # land cut off from the founding site is made unreachable high ground (no hidden enclaves)
        isolated = ~np.isin(terr, IMPASSABLE) & ~comp
        terr[isolated] = T_MOUNTAIN
        river &= ~np.isin(terr, IMPASSABLE)
        ore &= terr == T_HILLS
        clay &= ~np.isin(terr, IMPASSABLE)
        return Template(terr, elev.astype(np.int64), river, ore, clay), site
    raise AtlasError("could not generate a connected region template")


def link_template(cfg: AtlasConfig, seed: int) -> Template:
    """The highland strip of a mountain pass (length L along the link, width W)."""
    length, width = cfg.frontier_length, cfg.frontier_width
    gen = stream(seed, "atlas", "link")
    noise = _fractal(gen, width, length, 2)
    terr = np.full((length, width), T_HIGHLAND, dtype=np.uint8)
    terr[noise >= 720] = T_HILLS
    terr[(noise < 300)] = T_FOREST
    mid = width // 2
    terr[:, mid] = np.where(terr[:, mid] == T_HILLS, T_HIGHLAND, terr[:, mid])
    river = np.zeros((length, width), dtype=bool)
    river[length // 3 : length // 3 + 1, :] = True  # a stream crosses the pass
    ore = (terr == T_HILLS) & (gen.integers(0, 1000, size=(length, width)) < 300)
    clay = np.zeros((length, width), dtype=bool)
    elev = 700 + noise // 4
    return Template(terr, elev.astype(np.int64), river, ore, clay)


@dataclass
class Atlas:
    cfg: AtlasConfig
    seed: int
    S: int
    L: int
    W: int
    terrain: np.ndarray
    elevation: np.ndarray
    river: np.ndarray
    ore: np.ndarray
    clay: np.ndarray
    region: np.ndarray  # region index or -1 on link tiles
    link: np.ndarray  # link index or -1
    lx: np.ndarray
    ly: np.ndarray
    site_local: tuple[int, int]
    water_access: np.ndarray
    coast: np.ndarray
    indptr: np.ndarray
    indices: np.ndarray
    costs: np.ndarray
    _dist_cache: dict[tuple[int, bool], np.ndarray] = field(default_factory=dict, repr=False)

    @property
    def n_tiles(self) -> int:
        return int(self.terrain.shape[0])

    def region_tile(self, r: int, x: int, y: int) -> int:
        return r * self.S * self.S + y * self.S + x

    def link_tile(self, k: int, j: int, i: int) -> int:
        return N_REGIONS * self.S * self.S + k * self.L * self.W + j * self.W + i

    def founding_site(self, r: int) -> int:
        return self.region_tile(r, self.site_local[0], self.site_local[1])

    def passable(self, tile: int, links_open: bool) -> bool:
        if int(self.terrain[tile]) in IMPASSABLE:
            return False
        return links_open or int(self.link[tile]) < 0

    def area_of(self, tile: int) -> str:
        r = int(self.region[tile])
        return f"r{r + 1}" if r >= 0 else f"link{int(self.link[tile]) + 1}"

    def neighbors(self, tile: int) -> list[tuple[int, int]]:
        a, b = int(self.indptr[tile]), int(self.indptr[tile + 1])
        return [(int(self.indices[k]), int(self.costs[k])) for k in range(a, b)]

    def distance_field(self, src: int, links_open: bool) -> np.ndarray:
        """Travel cost (tenths of an hour) from ``src`` to every tile; -1 where unreachable (water, peaks,
        or closed passes). Cached per (source, links_open)."""
        key = (src, links_open)
        hit = self._dist_cache.get(key)
        if hit is not None:
            return hit
        dist = np.full(self.n_tiles, UNREACHABLE, dtype=np.int64)
        if not self.passable(src, links_open):
            self._dist_cache[key] = dist
            return dist
        dist[src] = 0
        heap = [(0, src)]
        is_link = self.link >= 0
        imp = np.isin(self.terrain, IMPASSABLE)
        indptr, indices, costs = self.indptr, self.indices, self.costs
        while heap:
            d, u = heapq.heappop(heap)
            if d != dist[u]:
                continue
            for k in range(int(indptr[u]), int(indptr[u + 1])):
                v = int(indices[k])
                if imp[v] or (not links_open and is_link[v]):
                    continue
                nd = d + int(costs[k])
                if dist[v] == UNREACHABLE or nd < dist[v]:
                    dist[v] = nd
                    heapq.heappush(heap, (nd, v))
        if len(self._dist_cache) > 512:
            self._dist_cache.clear()
        self._dist_cache[key] = dist
        return dist

    def path(self, src: int, dst: int, links_open: bool) -> list[int] | None:
        """Shortest land path ``src -> dst`` (list of tiles) or None (target water, peak or unreachable)."""
        if not (self.passable(src, links_open) and self.passable(dst, links_open)):
            return None
        dist = self.distance_field(dst, links_open)
        if dist[src] == UNREACHABLE:
            return None
        out = [src]
        cur = src
        guard = 0
        while cur != dst and guard < self.n_tiles:
            guard += 1
            best: tuple[int, int] | None = None
            for v, c in self.neighbors(cur):
                if dist[v] == UNREACHABLE or not self.passable(v, links_open):
                    continue
                if dist[v] + c == dist[cur] and (best is None or v < best[1]):
                    best = (int(dist[v]), v)
            if best is None:
                return None
            cur = best[1]
            out.append(cur)
        return out

    def describe(self) -> dict[str, Any]:
        counts = {TERRAIN[i]: int((self.terrain[: self.S * self.S] == i).sum()) for i in range(len(TERRAIN))}
        return {
            "region_size": self.S,
            "link_length": self.L,
            "link_width": self.W,
            "tiles": self.n_tiles,
            "template_terrain_counts": counts,
            "template_river_tiles": int(self.river[: self.S * self.S].sum()),
            "founding_site_local": list(self.site_local),
            "hash": self.hash(),
        }

    def hash(self) -> str:
        return canonical_hash(
            {
                "terrain": self.terrain,
                "elevation": self.elevation,
                "river": self.river.astype(np.int64),
                "ore": self.ore.astype(np.int64),
                "clay": self.clay.astype(np.int64),
            }
        )


def build_atlas(cfg: AtlasConfig, seed: int) -> Atlas:
    tmpl, site = region_template(cfg, seed)
    lk = link_template(cfg, seed)
    s, length, width = cfg.region_size, cfg.frontier_length, cfg.frontier_width
    n_reg = N_REGIONS * s * s
    n = n_reg + N_REGIONS * length * width
    terrain = np.zeros(n, dtype=np.uint8)
    elevation = np.zeros(n, dtype=np.int64)
    river = np.zeros(n, dtype=bool)
    ore = np.zeros(n, dtype=bool)
    clay = np.zeros(n, dtype=bool)
    region = np.full(n, -1, dtype=np.int64)
    link = np.full(n, -1, dtype=np.int64)
    lx = np.zeros(n, dtype=np.int64)
    ly = np.zeros(n, dtype=np.int64)
    ys, xs = np.mgrid[0:s, 0:s]
    for r in range(N_REGIONS):
        sl = slice(r * s * s, (r + 1) * s * s)
        terrain[sl] = tmpl.terrain.ravel()
        elevation[sl] = tmpl.elevation.ravel()
        river[sl] = tmpl.river.ravel()
        ore[sl] = tmpl.ore.ravel()
        clay[sl] = tmpl.clay.ravel()
        region[sl] = r
        lx[sl] = xs.ravel()
        ly[sl] = ys.ravel()
    js, is_ = np.mgrid[0:length, 0:width]
    for k in range(N_REGIONS):
        sl = slice(n_reg + k * length * width, n_reg + (k + 1) * length * width)
        terrain[sl] = lk.terrain.ravel()
        elevation[sl] = lk.elevation.ravel()
        river[sl] = lk.river.ravel()
        ore[sl] = lk.ore.ravel()
        link[sl] = k
        lx[sl] = is_.ravel()
        ly[sl] = js.ravel()
    # adjacency (8-neighbourhood inside each area, plus the pass connections)
    adj: list[list[tuple[int, int]]] = [[] for _ in range(n)]

    def cost(a: int, b: int, diagonal: bool) -> int:
        c = (MOVE_COST.get(int(terrain[a]), 6) + MOVE_COST.get(int(terrain[b]), 6) + 1) // 2
        if river[b]:
            c += RIVER_EXTRA
        return c * 14 // 10 if diagonal else c

    def connect_grid(base: int, h: int, w: int) -> None:
        for y in range(h):
            for x in range(w):
                a = base + y * w + x
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dy == 0 and dx == 0:
                            continue
                        ny, nx = y + dy, x + dx
                        if 0 <= ny < h and 0 <= nx < w:
                            b = base + ny * w + nx
                            adj[a].append((b, cost(a, b, dy != 0 and dx != 0)))

    for r in range(N_REGIONS):
        connect_grid(r * s * s, s, s)
    for k in range(N_REGIONS):
        connect_grid(n_reg + k * length * width, length, width)
    py, mid = s // 2, width // 2
    for k in range(N_REGIONS):
        east = k * s * s + py * s + (s - 1)
        west_next = ((k + 1) % N_REGIONS) * s * s + py * s + 0
        a_end = n_reg + k * length * width + 0 * width + mid
        b_end = n_reg + k * length * width + (length - 1) * width + mid
        for u, v in ((east, a_end), (b_end, west_next)):
            c = cost(u, v, False)
            adj[u].append((v, c))
            adj[v].append((u, c))
    indptr = np.zeros(n + 1, dtype=np.int64)
    for i in range(n):
        indptr[i + 1] = indptr[i] + len(adj[i])
    indices = np.zeros(int(indptr[-1]), dtype=np.int64)
    costs = np.zeros(int(indptr[-1]), dtype=np.int64)
    for i in range(n):
        for j, (b, c) in enumerate(adj[i]):
            indices[indptr[i] + j] = b
            costs[indptr[i] + j] = c
    is_water = np.isin(terrain, WATER)
    is_fresh = (terrain == T_LAKE) | river
    water_access = np.zeros(n, dtype=bool)
    coast = np.zeros(n, dtype=bool)
    for i in range(n):
        if terrain[i] in IMPASSABLE:
            continue
        if river[i]:
            water_access[i] = True
        for k2 in range(int(indptr[i]), int(indptr[i + 1])):
            b = int(indices[k2])
            if is_fresh[b]:
                water_access[i] = True
            if terrain[b] == T_SEA:
                coast[i] = True
        if is_water[i]:
            water_access[i] = False
    return Atlas(
        cfg,
        seed,
        s,
        length,
        width,
        terrain,
        elevation,
        river,
        ore,
        clay,
        region,
        link,
        lx,
        ly,
        site,
        water_access,
        coast,
        indptr,
        indices,
        costs,
    )


def resource_caps(atlas: Atlas, rc: ResourceConfig) -> dict[str, np.ndarray]:
    """Pristine stock capacities (milli-units) of every tile."""
    n = atlas.n_tiles
    names = [TERRAIN[int(t)] for t in atlas.terrain]
    caps = {k: np.zeros(n, dtype=np.int64) for k in ("forage", "game", "fish", "wood", "stone", "clay", "ore")}
    lake_adj = np.zeros(n, dtype=bool)
    for i in range(n):
        if atlas.terrain[i] in IMPASSABLE:
            continue
        for b, _ in atlas.neighbors(i):
            if atlas.terrain[b] == T_LAKE:
                lake_adj[i] = True
    for i, name in enumerate(names):
        if atlas.terrain[i] in IMPASSABLE:
            continue
        caps["forage"][i] = rc.forage_cap.get(name, 0)
        caps["game"][i] = rc.game_cap.get(name, 0)
        caps["wood"][i] = rc.wood_cap.get(name, 0)
        caps["stone"][i] = rc.stone_cap.get(name, 0)
        fish = 0
        if atlas.river[i]:
            fish = max(fish, rc.fish_cap_river)
        if atlas.coast[i]:
            fish = max(fish, rc.fish_cap_shore)
        if lake_adj[i]:
            fish = max(fish, rc.fish_cap_lake)
        caps["fish"][i] = fish
        if atlas.clay[i]:
            caps["clay"][i] = rc.clay_cap
        if atlas.ore[i]:
            caps["ore"][i] = rc.ore_cap
    return caps


def base_fertility(atlas: Atlas) -> np.ndarray:
    table = {T_FERTILE: 1000, T_PLAINS: 800, T_HIGHLAND: 550, T_FOREST: 650, T_MARSH: 400}
    return np.array([table.get(int(t), 0) for t in atlas.terrain], dtype=np.int64)
