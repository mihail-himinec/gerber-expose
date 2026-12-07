//! Scanline hatch / serpentine toolpaths for board islands.

use wasm_bindgen::prelude::*;

use super::flatten::{flatten_layer_items, LayerBuild, SOURCE_TRACE};
use super::geom::*;
use crate::{js_round, offset_paths};

pub(crate) struct Island {
    pub(crate) contours: Vec<Contour>,
    pub(crate) even_odd: bool,
    pub(crate) stroke_footprint: bool,
}

pub(crate) struct Chain {
    pub(crate) pts: Vec<(f64, f64)>,
    pub(crate) pour: bool,
}

pub(crate) struct HatchOutput {
    pub chain_coords: Vec<f64>,
    pub chain_lengths: Vec<u32>,
    /// 0 = trace, 1 = pour.
    pub chain_kinds: Vec<u8>,
    pub travel_coords: Vec<f64>,
    /// Open hatch segments, four numbers each: x1, y1, x2, y2.
    pub mesh_segments: Vec<f64>,
    pub mesh_ring_coords: Vec<f64>,
    pub mesh_ring_lengths: Vec<u32>,
    pub serpentine_regions: u32,
    pub trace_regions: u32,
    pub ring_count: u32,
    pub region_count: u32,
}

#[wasm_bindgen]
pub struct BoardLayer {
    islands: Vec<Island>,
}

#[wasm_bindgen]
impl BoardLayer {
    #[wasm_bindgen(constructor)]
    pub fn new() -> BoardLayer {
        BoardLayer { islands: Vec::new() }
    }

    /// One filled island. `lengths` are vertex counts of its contours.
    #[wasm_bindgen(js_name = addIsland)]
    pub fn add_island(
        &mut self,
        coords: &[f64],
        lengths: &[u32],
        even_odd: bool,
        stroke_footprint: bool,
    ) {
        self.islands.push(Island {
            contours: decode_contours(coords, lengths),
            even_odd,
            stroke_footprint,
        });
    }

    /// Kerf inset, scanline hatch, boundary pass, nearest-neighbor island order.
    #[wasm_bindgen(js_name = planHatch)]
    pub fn plan_hatch(
        &self,
        pitch: f64,
        margin: f64,
        spot_radius: f64,
        silkscreen: bool,
    ) -> ToolpathPlan {
        ToolpathPlan::from_output(plan_hatch(&self.islands, pitch, margin, spot_radius, silkscreen))
    }
}

#[wasm_bindgen]
pub struct ToolpathPlan {
    chain_coords: Vec<f64>,
    chain_lengths: Vec<u32>,
    chain_kinds: Vec<u8>,
    travel_coords: Vec<f64>,
    mesh_segments: Vec<f64>,
    mesh_ring_coords: Vec<f64>,
    mesh_ring_lengths: Vec<u32>,
    serpentine_regions: u32,
    trace_regions: u32,
    ring_count: u32,
    region_count: u32,
}

#[wasm_bindgen]
impl ToolpathPlan {
    fn from_output(output: HatchOutput) -> ToolpathPlan {
        ToolpathPlan {
            chain_coords: output.chain_coords,
            chain_lengths: output.chain_lengths,
            chain_kinds: output.chain_kinds,
            travel_coords: output.travel_coords,
            mesh_segments: output.mesh_segments,
            mesh_ring_coords: output.mesh_ring_coords,
            mesh_ring_lengths: output.mesh_ring_lengths,
            serpentine_regions: output.serpentine_regions,
            trace_regions: output.trace_regions,
            ring_count: output.ring_count,
            region_count: output.region_count,
        }
    }

    #[wasm_bindgen(js_name = takeChainCoords)]
    pub fn take_chain_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.chain_coords)
    }

    #[wasm_bindgen(js_name = takeChainLengths)]
    pub fn take_chain_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.chain_lengths)
    }

    #[wasm_bindgen(js_name = takeChainKinds)]
    pub fn take_chain_kinds(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.chain_kinds)
    }

    #[wasm_bindgen(js_name = takeTravelCoords)]
    pub fn take_travel_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.travel_coords)
    }

    #[wasm_bindgen(js_name = takeMeshSegments)]
    pub fn take_mesh_segments(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.mesh_segments)
    }

    #[wasm_bindgen(js_name = takeMeshRingCoords)]
    pub fn take_mesh_ring_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.mesh_ring_coords)
    }

    #[wasm_bindgen(js_name = takeMeshRingLengths)]
    pub fn take_mesh_ring_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.mesh_ring_lengths)
    }

    #[wasm_bindgen(getter, js_name = serpentineRegions)]
    pub fn serpentine_regions(&self) -> u32 {
        self.serpentine_regions
    }

    #[wasm_bindgen(getter, js_name = traceRegions)]
    pub fn trace_regions(&self) -> u32 {
        self.trace_regions
    }

    #[wasm_bindgen(getter, js_name = ringCount)]
    pub fn ring_count(&self) -> u32 {
        self.ring_count
    }

    #[wasm_bindgen(getter, js_name = regionCount)]
    pub fn region_count(&self) -> u32 {
        self.region_count
    }
}

pub(crate) fn plan_hatch(
    islands: &[Island],
    pitch: f64,
    margin: f64,
    spot_radius: f64,
    silkscreen: bool,
) -> HatchOutput {
    let pitch = pitch.max(1e-6);
    let mut groups: Vec<Vec<Chain>> = Vec::new();
    let mut serpentine_regions = 0u32;
    let mut trace_regions = 0u32;
    let mut ring_count = 0u32;

    for island in islands {
        let valid: Vec<&Contour> = island.contours.iter().filter(|c| c.pts.len() >= 3).collect();
        if valid.is_empty() {
            continue;
        }

        let owned: Vec<Contour> = valid.into_iter().cloned().collect();
        let compensated = if silkscreen {
            owned
        } else {
            kerf_compensate(&owned, island.even_odd, spot_radius, pitch).unwrap_or(owned)
        };

        let hatch_chains = if island.stroke_footprint
            && !should_hatch_stroke(&compensated, island.even_odd, silkscreen)
        {
            Vec::new()
        } else {
            hatch_region(&compensated, pitch, margin, island.even_odd)
        };
        let outline = outline_chains(&compensated, pitch);
        if hatch_chains.is_empty() && outline.is_empty() {
            continue;
        }

        ring_count += outline.len() as u32;
        let pour = island.even_odd;
        if pour {
            serpentine_regions += 1;
        } else {
            trace_regions += 1;
        }

        let mut group = Vec::with_capacity(hatch_chains.len() + outline.len());
        for pts in hatch_chains {
            group.push(Chain { pts, pour });
        }
        for pts in outline {
            group.push(Chain { pts, pour });
        }
        groups.push(group);
    }

    let (chains, travel) = order_groups_nearest(groups);
    pack_output(
        chains,
        travel,
        serpentine_regions,
        trace_regions,
        ring_count,
        islands.len() as u32,
    )
}

pub(crate) fn should_hatch_stroke(contours: &[Contour], even_odd: bool, silkscreen: bool) -> bool {
    if even_odd || !silkscreen {
        return true;
    }
    let Some(contour) = contours.first() else {
        return false;
    };
    if contour.pts.len() < 3 {
        return false;
    }
    let (min_x, min_y, max_x, max_y) = bounds(std::slice::from_ref(contour));
    let width = max_x - min_x;
    let height = max_y - min_y;
    let min_dim = width.min(height);
    let max_dim = width.max(height).max(1e-9);
    let aspect = max_dim / min_dim.max(1e-9);
    min_dim < 0.012 || aspect > 10.0
}

pub(crate) fn kerf_compensate(
    contours: &[Contour],
    even_odd: bool,
    spot_radius: f64,
    pitch: f64,
) -> Option<Vec<Contour>> {
    if spot_radius <= 1e-6 {
        return Some(contours.to_vec());
    }
    let oriented = orient_for_inset(contours, even_odd);
    let (coords, lengths) = pack_contours(&oriented);
    let (out_coords, out_lengths) = offset_paths(&coords, &lengths, -spot_radius, 0.0, false, 3, 3);
    let inset = decode_contours(&out_coords, &out_lengths);
    let min_area = pitch * pitch * 0.02;
    let significant: Vec<Contour> = inset
        .into_iter()
        .filter(|c| c.pts.len() >= 3 && polygon_area(&c.pts) >= min_area)
        .collect();
    if significant.is_empty() {
        None
    } else {
        Some(significant)
    }
}

pub(crate) fn hatch_region(contours: &[Contour], pitch: f64, margin: f64, even_odd: bool) -> Vec<Vec<(f64, f64)>> {
    let segments = generate_hatch(contours, pitch, margin, even_odd);
    if segments.is_empty() {
        return Vec::new();
    }
    serpentine_order(&segments, pitch)
        .into_iter()
        .map(|seg| vec![(seg.x1, seg.y1), (seg.x2, seg.y2)])
        .collect()
}

pub(crate) fn generate_hatch(contours: &[Contour], pitch: f64, margin: f64, even_odd: bool) -> Vec<Seg> {
    let sources: Vec<&Contour> = contours.iter().filter(|c| c.pts.len() >= 3).collect();
    if sources.is_empty() {
        return Vec::new();
    }
    let (_, min_y, _, max_y) = bounds_refs(&sources);
    let y0 = min_y - margin;
    let y1 = max_y + margin;
    let min_length = (pitch * 0.08).max(1e-6);
    let mut segments = Vec::new();
    let mut y = y0;
    // Match the JS `for (y = minY; y <= maxY; y += pitch)` loop, including drift.
    while y <= y1 {
        for (x1, x2) in scan_intervals(&sources, y, even_odd) {
            if x2 - x1 >= min_length {
                segments.push(Seg {
                    x1,
                    y1: y,
                    x2,
                    y2: y,
                });
            }
        }
        y += pitch;
    }
    segments
}

pub(crate) fn scan_intervals(sources: &[&Contour], y: f64, even_odd: bool) -> Vec<(f64, f64)> {
    if sources.is_empty() {
        return Vec::new();
    }
    if sources.len() == 1 || !even_odd {
        let mut intervals = Vec::new();
        for poly in sources {
            intervals.extend(intervals_for_polygon(&poly.pts, y));
        }
        return intervals;
    }

    let mut xs = Vec::new();
    for poly in sources {
        let pts = &poly.pts;
        for i in 0..pts.len() {
            let (x1, y1) = pts[i];
            let (x2, y2) = pts[(i + 1) % pts.len()];
            if (y1 <= y && y2 > y) || (y2 <= y && y1 > y) {
                let t = (y - y1) / (y2 - y1);
                xs.push(x1 + t * (x2 - x1));
            }
        }
    }
    if xs.len() < 2 {
        return Vec::new();
    }
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mut intervals = Vec::new();
    for i in 0..xs.len() - 1 {
        let x1 = xs[i];
        let x2 = xs[i + 1];
        if x2 - x1 < 1e-6 {
            continue;
        }
        let mid_x = (x1 + x2) / 2.0;
        if point_inside_even_odd((mid_x, y), sources) {
            intervals.push((x1, x2));
        }
    }
    intervals
}

pub(crate) fn intervals_for_polygon(polygon: &[(f64, f64)], y: f64) -> Vec<(f64, f64)> {
    if polygon.len() < 3 {
        return Vec::new();
    }
    let mut xs = Vec::new();
    for i in 0..polygon.len() {
        let (x1, y1) = polygon[i];
        let (x2, y2) = polygon[(i + 1) % polygon.len()];
        if (y1 <= y && y2 > y) || (y2 <= y && y1 > y) {
            let t = (y - y1) / (y2 - y1);
            xs.push(x1 + t * (x2 - x1));
        }
    }
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mut intervals = Vec::new();
    let mut i = 0;
    while i + 1 < xs.len() {
        if xs[i + 1] - xs[i] >= 1e-6 {
            intervals.push((xs[i], xs[i + 1]));
        }
        i += 2;
    }
    intervals
}

pub(crate) fn serpentine_order(segments: &[Seg], pitch: f64) -> Vec<Seg> {
    if segments.is_empty() {
        return Vec::new();
    }
    let mut rows: std::collections::BTreeMap<i64, Vec<Seg>> = std::collections::BTreeMap::new();
    for seg in segments {
        let key = js_round(seg.y1 / pitch);
        rows.entry(key).or_default().push(*seg);
    }
    let mut ordered = Vec::with_capacity(segments.len());
    for (row_index, row) in rows.values().enumerate() {
        let mut row = row.clone();
        row.sort_by(|a, b| a.x1.partial_cmp(&b.x1).unwrap_or(std::cmp::Ordering::Equal));
        if row_index % 2 == 1 {
            for seg in &mut row {
                std::mem::swap(&mut seg.x1, &mut seg.x2);
                std::mem::swap(&mut seg.y1, &mut seg.y2);
            }
            row.reverse();
        }
        ordered.extend(row);
    }
    ordered
}

pub(crate) fn outline_chains(contours: &[Contour], pitch: f64) -> Vec<Vec<(f64, f64)>> {
    let epsilon = (pitch * 0.06).max(1e-6);
    let mut chains = Vec::new();
    for contour in contours {
        if contour.pts.len() < 3 {
            continue;
        }
        let mut loop_pts = contour.pts.clone();
        let (fx, fy) = loop_pts[0];
        let (lx, ly) = loop_pts[loop_pts.len() - 1];
        if (fx - lx).hypot(fy - ly) > 0.0005 {
            loop_pts.push((fx, fy));
        }
        let simplified = simplify_rdp(&loop_pts, epsilon, true);
        let points = if simplified.len() >= 3 { simplified } else { loop_pts };
        chains.push(points);
    }
    chains
}

pub(crate) fn order_groups_nearest(groups: Vec<Vec<Chain>>) -> (Vec<Chain>, Vec<Travel>) {
    let mut remaining: Vec<Vec<Chain>> = groups
        .into_iter()
        .map(|group| group.into_iter().filter(|c| c.pts.len() >= 2).collect())
        .filter(|group: &Vec<Chain>| !group.is_empty())
        .collect();
    if remaining.is_empty() {
        return (Vec::new(), Vec::new());
    }
    if remaining.len() == 1 {
        return (remaining.pop().unwrap(), Vec::new());
    }

    let mut ordered: Vec<Vec<Chain>> = vec![remaining.remove(0)];
    let mut travel = Vec::new();
    while !remaining.is_empty() {
        let last_group = ordered.last().unwrap();
        let last_chain = last_group.last().unwrap();
        let last_point = *last_chain.pts.last().unwrap();
        let mut best_index = 0usize;
        let mut best_distance = f64::INFINITY;
        for (i, group) in remaining.iter().enumerate() {
            let start = group[0].pts[0];
            let distance = (start.0 - last_point.0).hypot(start.1 - last_point.1);
            if distance < best_distance {
                best_distance = distance;
                best_index = i;
            }
        }
        let next_group = remaining.remove(best_index);
        let next_start = next_group[0].pts[0];
        if (next_start.0 - last_point.0).hypot(next_start.1 - last_point.1) >= 1e-6 {
            travel.push(Travel {
                x1: last_point.0,
                y1: last_point.1,
                x2: next_start.0,
                y2: next_start.1,
            });
        }
        ordered.push(next_group);
    }

    let chains = ordered.into_iter().flatten().collect();
    (chains, travel)
}

pub(crate) fn pack_output(
    chains: Vec<Chain>,
    travel: Vec<Travel>,
    serpentine_regions: u32,
    trace_regions: u32,
    ring_count: u32,
    region_count: u32,
) -> HatchOutput {
    let mut chain_coords = Vec::new();
    let mut chain_lengths = Vec::with_capacity(chains.len());
    let mut chain_kinds = Vec::with_capacity(chains.len());
    let mut mesh_segments = Vec::new();
    let mut mesh_ring_coords = Vec::new();
    let mut mesh_ring_lengths = Vec::new();

    for chain in chains {
        chain_lengths.push(chain.pts.len() as u32);
        chain_kinds.push(if chain.pour { 1 } else { 0 });
        for (x, y) in &chain.pts {
            chain_coords.push(*x);
            chain_coords.push(*y);
        }
        if chain.pts.len() == 2 {
            let (x1, y1) = chain.pts[0];
            let (x2, y2) = chain.pts[1];
            mesh_segments.extend([x1, y1, x2, y2]);
        } else if chain.pts.len() > 2 {
            mesh_ring_lengths.push(chain.pts.len() as u32);
            for (x, y) in &chain.pts {
                mesh_ring_coords.push(*x);
                mesh_ring_coords.push(*y);
            }
        }
    }

    let mut travel_coords = Vec::with_capacity(travel.len() * 4);
    for hop in travel {
        travel_coords.extend([hop.x1, hop.y1, hop.x2, hop.y2]);
    }

    HatchOutput {
        chain_coords,
        chain_lengths,
        chain_kinds,
        travel_coords,
        mesh_segments,
        mesh_ring_coords,
        mesh_ring_lengths,
        serpentine_regions,
        trace_regions,
        ring_count,
        region_count,
    }
}

pub(crate) struct SerpentineIsland {
    pub(crate) chains: Vec<Vec<(f64, f64)>>,
    pub(crate) travel: Vec<Seg>,
}

/// `buildSerpentineChains` without a fill polygon: rows stay separate, and a row
/// cluster becomes one left-to-right polyline. Odd-row reversal is undone by the
/// cluster sort, matching the JavaScript path these callers hit.
pub(crate) fn serpentine_chains(segments: &[Seg], pitch: f64, bridge_gap: f64) -> SerpentineIsland {
    let ordered = serpentine_order(segments, pitch);
    if ordered.is_empty() {
        return SerpentineIsland {
            chains: Vec::new(),
            travel: Vec::new(),
        };
    }

    let gap_tol = bridge_gap.max(pitch * 0.05).max(0.0005);
    let y_tol = (pitch * 0.01).max(0.0001);
    let mut rows: std::collections::BTreeMap<i64, Vec<Seg>> = std::collections::BTreeMap::new();
    for seg in &ordered {
        rows.entry(js_round(seg.y1 / pitch)).or_default().push(*seg);
    }

    let mut chains = Vec::new();
    let mut travel = Vec::new();
    let mut current: Vec<(f64, f64)> = Vec::new();
    let mut active: Option<usize> = None;
    let mut cluster_id = 0usize;

    let flush = |current: &mut Vec<(f64, f64)>,
                 active: &mut Option<usize>,
                 chains: &mut Vec<Vec<(f64, f64)>>| {
        if current.len() >= 2 {
            chains.push(std::mem::take(current));
        } else {
            current.clear();
        }
        *active = None;
    };

    for row in rows.values() {
        for cluster in cluster_row(row, gap_tol) {
            let id = cluster_id;
            cluster_id += 1;
            for segment in cluster {
                let start = (segment.x1, segment.y1);
                let end = (segment.x2, segment.y2);
                if current.is_empty() {
                    current.push(start);
                    current.push(end);
                    active = Some(id);
                    continue;
                }
                let last = current[current.len() - 1];
                let same_row = (last.1 - start.1).abs() <= y_tol;
                let gap = (last.0 - start.0).hypot(last.1 - start.1);
                let same_cluster = active == Some(id);
                if same_row && same_cluster && gap <= gap_tol {
                    current.push(end);
                } else {
                    if (last.0 - start.0).hypot(last.1 - start.1) >= 1e-6 {
                        travel.push(Seg {
                            x1: last.0,
                            y1: last.1,
                            x2: start.0,
                            y2: start.1,
                        });
                    }
                    flush(&mut current, &mut active, &mut chains);
                    current.push(start);
                    current.push(end);
                    active = Some(id);
                }
            }
        }
    }
    flush(&mut current, &mut active, &mut chains);
    SerpentineIsland { chains, travel }
}

pub(crate) fn cluster_row(segments: &[Seg], gap_tol: f64) -> Vec<Vec<Seg>> {
    if segments.is_empty() {
        return Vec::new();
    }
    let mut normalized: Vec<Seg> = segments
        .iter()
        .map(|segment| {
            if segment.x1 <= segment.x2 {
                *segment
            } else {
                Seg {
                    x1: segment.x2,
                    y1: segment.y1,
                    x2: segment.x1,
                    y2: segment.y2,
                }
            }
        })
        .collect();
    normalized.sort_by(|a, b| a.x1.partial_cmp(&b.x1).unwrap_or(std::cmp::Ordering::Equal));
    let mut clusters = vec![vec![normalized[0]]];
    for segment in normalized.into_iter().skip(1) {
        let last = *clusters.last().unwrap().last().unwrap();
        if segment.x1 - last.x2 <= gap_tol {
            clusters.last_mut().unwrap().push(segment);
        } else {
            clusters.push(vec![segment]);
        }
    }
    clusters
}

pub(crate) struct SerpentineBatch {
    pub(crate) chain_coords: Vec<f64>,
    pub(crate) chain_lengths: Vec<u32>,
    pub(crate) chain_counts: Vec<u32>,
    pub(crate) travel_coords: Vec<f64>,
    pub(crate) travel_counts: Vec<u32>,
}

pub(crate) fn serpentine_hatch_islands(
    coords: &[f64],
    lengths: &[u32],
    counts: &[u32],
    even_odd: &[u8],
    margins: &[f64],
    pitch: f64,
    bridge_gap: f64,
) -> SerpentineBatch {
    let pitch = pitch.max(1e-6);
    let mut batch = SerpentineBatch {
        chain_coords: Vec::new(),
        chain_lengths: Vec::new(),
        chain_counts: Vec::new(),
        travel_coords: Vec::new(),
        travel_counts: Vec::new(),
    };
    let mut cursor = 0usize;
    let mut length_index = 0usize;
    for (index, &count) in counts.iter().enumerate() {
        let mut contours = Vec::new();
        for _ in 0..count {
            if length_index >= lengths.len() {
                break;
            }
            let vertices = lengths[length_index] as usize;
            length_index += 1;
            let next = cursor + vertices * 2;
            if next > coords.len() {
                cursor = coords.len();
                break;
            }
            if vertices >= 3 {
                let mut pts = Vec::with_capacity(vertices);
                for k in 0..vertices {
                    pts.push((coords[cursor + k * 2], coords[cursor + k * 2 + 1]));
                }
                contours.push(Contour { pts });
            }
            cursor = next;
        }
        let flag = even_odd.get(index).copied().unwrap_or(0) != 0;
        let margin = margins.get(index).copied().unwrap_or(0.0);
        let hatched = serpentine_chains(&generate_hatch(&contours, pitch, margin, flag), pitch, bridge_gap);
        batch.chain_counts.push(hatched.chains.len() as u32);
        for chain in hatched.chains {
            batch.chain_lengths.push(chain.len() as u32);
            for (x, y) in chain {
                batch.chain_coords.push(x);
                batch.chain_coords.push(y);
            }
        }
        batch.travel_counts.push(hatched.travel.len() as u32);
        for seg in hatched.travel {
            batch.travel_coords.push(seg.x1);
            batch.travel_coords.push(seg.y1);
            batch.travel_coords.push(seg.x2);
            batch.travel_coords.push(seg.y2);
        }
    }
    batch
}

#[wasm_bindgen]
pub struct SerpentineHatchOut {
    chain_coords: Vec<f64>,
    chain_lengths: Vec<u32>,
    chain_counts: Vec<u32>,
    travel_coords: Vec<f64>,
    travel_counts: Vec<u32>,
}

#[wasm_bindgen]
impl SerpentineHatchOut {
    #[wasm_bindgen(js_name = takeChainCoords)]
    pub fn take_chain_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.chain_coords)
    }

    #[wasm_bindgen(js_name = takeChainLengths)]
    pub fn take_chain_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.chain_lengths)
    }

    #[wasm_bindgen(js_name = takeChainCounts)]
    pub fn take_chain_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.chain_counts)
    }

    #[wasm_bindgen(js_name = takeTravelCoords)]
    pub fn take_travel_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.travel_coords)
    }

    #[wasm_bindgen(js_name = takeTravelCounts)]
    pub fn take_travel_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.travel_counts)
    }
}

/// Scanline hatch plus serpentine bridges for every island. `even_odd[i]` is the
/// caller's compound flag. Empty islands stay aligned (zero chains, zero travel).
#[wasm_bindgen(js_name = hatchSerpentine)]
pub fn hatch_serpentine(
    coords: &[f64],
    lengths: &[u32],
    counts: &[u32],
    even_odd: &[u8],
    margins: &[f64],
    pitch: f64,
    bridge_gap: f64,
) -> SerpentineHatchOut {
    let batch = serpentine_hatch_islands(coords, lengths, counts, even_odd, margins, pitch, bridge_gap);
    SerpentineHatchOut {
        chain_coords: batch.chain_coords,
        chain_lengths: batch.chain_lengths,
        chain_counts: batch.chain_counts,
        travel_coords: batch.travel_coords,
        travel_counts: batch.travel_counts,
    }
}

fn islands_from_layer_build(build: &LayerBuild) -> Vec<Island> {
    let contours = decode_contours(&build.coords, &build.lengths);
    let mut islands = Vec::with_capacity(build.island_counts.len());
    let mut cursor = 0usize;
    for (index, &count) in build.island_counts.iter().enumerate() {
        let n = count as usize;
        if cursor + n > contours.len() {
            break;
        }
        let group = contours[cursor..cursor + n].to_vec();
        cursor += n;
        let source = build.sources.get(index).copied().unwrap_or(SOURCE_TRACE);
        islands.push(Island {
            contours: group,
            even_odd: build.even_odd.get(index).copied().unwrap_or(0) != 0,
            // Match JS canonicalRegionsFromFlattened: traces are stroke footprints.
            stroke_footprint: source == SOURCE_TRACE,
        });
    }
    islands
}

/// Flatten plot items then hatch in one kernel call (default engrave path).
/// Same flatten inputs as `flattenLayer`, same hatch params as `BoardLayer.planHatch`.
#[wasm_bindgen(js_name = planOperation)]
pub fn plan_operation(
    coords: &[f64],
    lengths: &[u32],
    kinds: &[u8],
    counts: &[u32],
    radii: &[f64],
    closed: &[u8],
    even_odd: &[u8],
    sources: &[u8],
    pitch: f64,
    margin: f64,
    spot_radius: f64,
    silkscreen: bool,
) -> ToolpathPlan {
    let build = flatten_layer_items(
        coords, lengths, kinds, counts, radii, closed, even_odd, sources,
    );
    let islands = islands_from_layer_build(&build);
    ToolpathPlan::from_output(plan_hatch(
        &islands,
        pitch,
        margin,
        spot_radius,
        silkscreen,
    ))
}

