"""Deterministic terrain generation using integer value noise.

Generation depends only on the *world seed* and TerrainGenConfig, so every
society in an experiment receives a bit-identical copy of the same world. All
arithmetic is integer arithmetic so the result is platform independent.
Generated terrain is also stored verbatim in the ``WorldInitialized`` event, so
replay never depends on this generator's code version.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from enum import IntEnum

import numpy as np

from ethosutra.core.rng import stream
from ethosutra.world.config import TerrainGenConfig


class Terrain(IntEnum):
    WATER = 0
    GRASSLAND = 1
    FOREST = 2
    MOUNTAIN = 3
    FERTILE = 4
    DEPOSIT = 5

    @property
    def label(self) -> str:
        return self.name.lower()


TERRAIN_NAMES: tuple[str, ...] = tuple(t.label for t in Terrain)
TERRAIN_GLYPHS: dict[int, str] = {
    Terrain.WATER: "~",
    Terrain.GRASSLAND: ".",
    Terrain.FOREST: "T",
    Terrain.MOUNTAIN: "^",
    Terrain.FERTILE: ",",
    Terrain.DEPOSIT: "o",
}


class WorldGenerationError(RuntimeError):
    pass


@dataclass(frozen=True)
class TerrainResult:
    terrain: np.ndarray  # (H, W) uint8
    spawn: tuple[int, int]  # (x, y)
    attempt: int


def _value_noise(gen: np.random.Generator, width: int, height: int, cell: int) -> np.ndarray:
    """Bilinearly interpolated lattice noise in [0, 1000] using integer math."""
    gh, gw = height // cell + 2, width // cell + 2
    lattice = gen.integers(0, 1001, size=(gh, gw), dtype=np.int64)
    ys, xs = np.mgrid[0:height, 0:width]
    gy, fy = ys // cell, ys % cell
    gx, fx = xs // cell, xs % cell
    v00 = lattice[gy, gx]
    v10 = lattice[gy, gx + 1]
    v01 = lattice[gy + 1, gx]
    v11 = lattice[gy + 1, gx + 1]
    c = cell
    num = v00 * (c - fx) * (c - fy) + v10 * fx * (c - fy) + v01 * (c - fx) * fy + v11 * fx * fy
    out: np.ndarray = num // (c * c)
    return out


def _fractal(gen: np.random.Generator, width: int, height: int, cell: int) -> np.ndarray:
    coarse = _value_noise(gen, width, height, cell)
    fine = _value_noise(gen, width, height, max(2, cell // 2))
    out: np.ndarray = (coarse * 2 + fine) // 3
    return out


def _distance_to(mask: np.ndarray) -> np.ndarray:
    """Chebyshev BFS distance from every tile to the nearest True tile in ``mask``."""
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


def largest_land_component(terrain: np.ndarray) -> np.ndarray:
    """Boolean mask of the largest 8-connected passable (non-water) component."""
    h, w = terrain.shape
    passable = terrain != Terrain.WATER
    label = np.zeros((h, w), dtype=np.int64)
    best_label, best_size, current = 0, 0, 0
    for sy in range(h):
        for sx in range(w):
            if not passable[sy, sx] or label[sy, sx]:
                continue
            current += 1
            size = 0
            q = deque([(sy, sx)])
            label[sy, sx] = current
            while q:
                y, x = q.popleft()
                size += 1
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = y + dy, x + dx
                        if 0 <= ny < h and 0 <= nx < w and passable[ny, nx] and not label[ny, nx]:
                            label[ny, nx] = current
                            q.append((ny, nx))
            if size > best_size:
                best_label, best_size = current, size
    mask: np.ndarray = label == best_label
    return mask


def _classify(
    cfg: TerrainGenConfig, elevation: np.ndarray, moisture: np.ndarray, gen: np.random.Generator
) -> np.ndarray:
    terrain = np.full(elevation.shape, Terrain.GRASSLAND, dtype=np.uint8)
    water = elevation < cfg.water_level
    mountain = elevation > cfg.mountain_level
    terrain[water] = Terrain.WATER
    dist_water = _distance_to(water) if water.any() else np.full(elevation.shape, 10**6)
    land = ~water & ~mountain
    fertile = land & (moisture >= cfg.fertile_moisture) & (dist_water <= cfg.fertile_water_distance)
    forest = land & ~fertile & (moisture >= cfg.forest_moisture)
    terrain[fertile] = Terrain.FERTILE
    terrain[forest] = Terrain.FOREST
    terrain[mountain] = Terrain.MOUNTAIN
    deposit_draw = gen.integers(0, 1000, size=elevation.shape)
    terrain[mountain & (deposit_draw < cfg.deposit_permille)] = Terrain.DEPOSIT
    return terrain


def _find_spawn(cfg: TerrainGenConfig, terrain: np.ndarray) -> tuple[int, int] | None:
    h, w = terrain.shape
    component = largest_land_component(terrain)
    water = terrain == Terrain.WATER
    food_bearing = np.isin(terrain, [Terrain.GRASSLAND, Terrain.FOREST, Terrain.FERTILE])
    forest = terrain == Terrain.FOREST
    dist_water = _distance_to(water)
    dist_forest = _distance_to(forest) if forest.any() else np.full(terrain.shape, 10**6)
    cy, cx = h // 2, w // 2
    candidates = []
    for y in range(h):
        for x in range(w):
            if not component[y, x] or terrain[y, x] not in (Terrain.GRASSLAND, Terrain.FERTILE):
                continue
            if dist_water[y, x] > cfg.spawn_water_radius or dist_water[y, x] < 1:
                continue
            if dist_forest[y, x] > 6:
                continue
            r = cfg.spawn_food_radius
            window = food_bearing[max(0, y - r) : y + r + 1, max(0, x - r) : x + r + 1]
            if int(window.sum()) < (2 * r + 1) ** 2 // 2:
                continue
            candidates.append((max(abs(y - cy), abs(x - cx)), abs(y - cy) + abs(x - cx), y, x))
    if not candidates:
        return None
    candidates.sort()
    _, _, y, x = candidates[0]
    return (x, y)


def validate_terrain(cfg: TerrainGenConfig, terrain: np.ndarray) -> list[str]:
    problems: list[str] = []
    n = terrain.size
    water_pm = int((terrain == Terrain.WATER).sum()) * 1000 // n
    forest_pm = int((terrain == Terrain.FOREST).sum()) * 1000 // n
    if water_pm < cfg.min_water_fraction_permille:
        problems.append(f"too little water ({water_pm}‰)")
    if water_pm > cfg.max_water_fraction_permille:
        problems.append(f"too much water ({water_pm}‰)")
    if forest_pm < cfg.min_forest_fraction_permille:
        problems.append(f"too little forest ({forest_pm}‰)")
    land = int((terrain != Terrain.WATER).sum())
    if land and int(largest_land_component(terrain).sum()) * 2 < land:
        problems.append("land is too fragmented")
    if not (terrain == Terrain.MOUNTAIN).any() and not (terrain == Terrain.DEPOSIT).any():
        problems.append("no stone sources")
    return problems


def generate_terrain(cfg: TerrainGenConfig, world_seed: int) -> TerrainResult:
    """Generate a valid world deterministically, retrying with derived sub-seeds."""
    for attempt in range(cfg.max_attempts):
        gen = stream(world_seed, "terrain", attempt)
        elevation = _fractal(gen, cfg.width, cfg.height, cfg.coarse_cell)
        moisture = _fractal(gen, cfg.width, cfg.height, cfg.coarse_cell)
        terrain = _classify(cfg, elevation, moisture, gen)
        if validate_terrain(cfg, terrain):
            continue
        spawn = _find_spawn(cfg, terrain)
        if spawn is None:
            continue
        return TerrainResult(terrain=terrain, spawn=spawn, attempt=attempt)
    raise WorldGenerationError(f"no valid world after {cfg.max_attempts} attempts for seed {world_seed}")


def render_ascii(terrain: np.ndarray, marks: dict[tuple[int, int], str] | None = None) -> str:
    marks = marks or {}
    rows = []
    for y in range(terrain.shape[0]):
        rows.append("".join(marks.get((x, y), TERRAIN_GLYPHS[int(terrain[y, x])]) for x in range(terrain.shape[1])))
    return "\n".join(rows)
