//! Pour prep, isolation rings, and centerline/closed offsets.

use wasm_bindgen::prelude::*;

use super::geom::*;
use crate::{js_round, offset_paths, pack, PathsOut, SCALE};

/// Even-odd union, then an optional kerf outline: inset rings plus the slivers the inset dropped.
pub(crate) fn prepare_one_pour(contours: &[Contour], outline: bool, spot_radius: f64) -> (Vec<Contour>, Vec<Contour>) {
    let valid: Vec<Contour> = contours
        .iter()
        .filter(|contour| contour.pts.len() >= 3)
        .cloned()
        .collect();
    if valid.is_empty() {
        return (Vec::new(), Vec::new());
    }
    let unioned = union_even_odd(&valid);
    let polys = if unioned.is_empty() { valid } else { unioned };
    if !outline {
        return (polys, Vec::new());
    }
    let kerf = offset_contours(&polys, -spot_radius);
    if kerf.is_empty() {
        let outlines = polys.clone();
        return (polys, outlines);
    }
    let expanded = offset_contours(&kerf, spot_radius);
    let mut outlines = kerf;
    outlines.extend(difference_contours(&polys, &expanded));
    (polys, outlines)
}

pub(crate) struct PourBuild {
    pub(crate) resolved_coords: Vec<f64>,
    pub(crate) resolved_lengths: Vec<u32>,
    pub(crate) resolved_counts: Vec<u32>,
    pub(crate) outline_coords: Vec<f64>,
    pub(crate) outline_lengths: Vec<u32>,
    pub(crate) outline_counts: Vec<u32>,
}

pub(crate) fn prepare_pour_islands(
    coords: &[f64],
    lengths: &[u32],
    island_counts: &[u32],
    outline: &[u8],
    spot_radius: f64,
) -> PourBuild {
    let groups = contour_groups(coords, lengths, island_counts);
    let mut build = PourBuild {
        resolved_coords: Vec::new(),
        resolved_lengths: Vec::new(),
        resolved_counts: Vec::new(),
        outline_coords: Vec::new(),
        outline_lengths: Vec::new(),
        outline_counts: Vec::new(),
    };
    for (index, group) in groups.iter().enumerate() {
        let want_outline = outline.get(index).copied().unwrap_or(0) != 0;
        let (resolved, outlines) = prepare_one_pour(group, want_outline, spot_radius);
        let mut resolved_count = 0u32;
        for contour in &resolved {
            if contour.pts.len() < 3 {
                continue;
            }
            resolved_count += 1;
            build.resolved_lengths.push(contour.pts.len() as u32);
            for (x, y) in &contour.pts {
                build.resolved_coords.push(*x);
                build.resolved_coords.push(*y);
            }
        }
        build.resolved_counts.push(resolved_count);
        let mut outline_count = 0u32;
        for contour in &outlines {
            let before = build.outline_lengths.len();
            push_closed(&mut build.outline_coords, &mut build.outline_lengths, contour);
            if build.outline_lengths.len() > before {
                outline_count += 1;
            }
        }
        build.outline_counts.push(outline_count);
    }
    build
}

pub(crate) fn isolation_pass_rings(
    coords: &[f64],
    lengths: &[u32],
    start: f64,
    step: f64,
    passes: u32,
) -> (Vec<f64>, Vec<u32>) {
    let copper = decode_contours(coords, lengths);
    let mut out_coords = Vec::new();
    let mut out_lengths = Vec::new();
    for index in 0..passes {
        let delta = start + (index as f64) * step;
        for contour in offset_contours(&copper, delta) {
            push_closed(&mut out_coords, &mut out_lengths, &contour);
        }
    }
    (out_coords, out_lengths)
}

#[wasm_bindgen]
pub struct PourPrepOut {
    resolved_coords: Vec<f64>,
    resolved_lengths: Vec<u32>,
    resolved_counts: Vec<u32>,
    outline_coords: Vec<f64>,
    outline_lengths: Vec<u32>,
    outline_counts: Vec<u32>,
}

#[wasm_bindgen]
impl PourPrepOut {
    #[wasm_bindgen(js_name = takeResolvedCoords)]
    pub fn take_resolved_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.resolved_coords)
    }

    #[wasm_bindgen(js_name = takeResolvedLengths)]
    pub fn take_resolved_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.resolved_lengths)
    }

    #[wasm_bindgen(js_name = takeResolvedCounts)]
    pub fn take_resolved_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.resolved_counts)
    }

    #[wasm_bindgen(js_name = takeOutlineCoords)]
    pub fn take_outline_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.outline_coords)
    }

    #[wasm_bindgen(js_name = takeOutlineLengths)]
    pub fn take_outline_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.outline_lengths)
    }

    #[wasm_bindgen(js_name = takeOutlineCounts)]
    pub fn take_outline_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.outline_counts)
    }
}

/// Even-odd union of every pour, plus kerf outlines where `outline[i] != 0`.
#[wasm_bindgen(js_name = preparePours)]
pub fn prepare_pours(
    coords: &[f64],
    lengths: &[u32],
    island_counts: &[u32],
    outline: &[u8],
    spot_radius: f64,
) -> PourPrepOut {
    let build = prepare_pour_islands(coords, lengths, island_counts, outline, spot_radius);
    PourPrepOut {
        resolved_coords: build.resolved_coords,
        resolved_lengths: build.resolved_lengths,
        resolved_counts: build.resolved_counts,
        outline_coords: build.outline_coords,
        outline_lengths: build.outline_lengths,
        outline_counts: build.outline_counts,
    }
}

/// Outward isolation passes of one copper footprint. Pass `i` is offset by `start + i * step`.
#[wasm_bindgen(js_name = isolationRings)]
pub fn isolation_rings(
    coords: &[f64],
    lengths: &[u32],
    start: f64,
    step: f64,
    passes: u32,
) -> PathsOut {
    pack(isolation_pass_rings(coords, lengths, start, step, passes))
}

/// Same side choice as `pickOffsetSide`: left of the centerline when `delta > 0`.
pub(crate) fn pick_offset_side(
    centerline: &[(f64, f64)],
    candidates: &[Vec<(f64, f64)>],
    delta: f64,
) -> Vec<(f64, f64)> {
    if candidates.is_empty() {
        return Vec::new();
    }
    if candidates.len() == 1 {
        return candidates[0].clone();
    }
    let mid = ((centerline.len() - 1) / 2).min(centerline.len() - 2);
    let (ax, ay) = centerline[mid];
    let (bx, by) = centerline[mid + 1];
    let dx = bx - ax;
    let dy = by - ay;
    let want_left = delta > 0.0;
    let mut best = 0usize;
    let mut best_score = f64::NEG_INFINITY;
    for (index, candidate) in candidates.iter().enumerate() {
        if candidate.is_empty() {
            continue;
        }
        let sample = candidate[candidate.len() / 2];
        let cross = dx * (sample.1 - ay) - dy * (sample.0 - ax);
        let score = if want_left { cross } else { -cross };
        if score > best_score {
            best_score = score;
            best = index;
        }
    }
    candidates[best].clone()
}

pub(crate) fn longest_path(candidates: &[Vec<(f64, f64)>]) -> Vec<(f64, f64)> {
    let mut best = 0usize;
    for (index, candidate) in candidates.iter().enumerate() {
        if candidate.len() > candidates[best].len() {
            best = index;
        }
    }
    candidates[best].clone()
}

/// One `offsetCenterlinePass` per centerline. Output slot `i` is empty when the offset vanishes.
pub(crate) fn offset_centerline_passes(
    coords: &[f64],
    lengths: &[u32],
    deltas: &[f64],
    closed: &[u8],
) -> (Vec<f64>, Vec<u32>) {
    let mut out_coords = Vec::new();
    let mut out_lengths = Vec::new();
    for index in 0..lengths.len() {
        let centerline = path_at(coords, lengths, index);
        let delta = deltas.get(index).copied().unwrap_or(0.0);
        let is_closed = closed.get(index).copied().unwrap_or(0) != 0;
        let chosen = if centerline.len() < 2 || delta.abs() < 1e-9 {
            centerline
        } else {
            let mut loop_pts = centerline.clone();
            if is_closed && centerline.len() >= 3 {
                let (fx, fy) = centerline[0];
                let (lx, ly) = centerline[centerline.len() - 1];
                if (fx - lx).hypot(fy - ly) > 0.0005 {
                    loop_pts.push((fx, fy));
                }
            }
            let mut flat = Vec::with_capacity(loop_pts.len() * 2);
            for (x, y) in &loop_pts {
                flat.push(*x);
                flat.push(*y);
            }
            let arc_tol = 1.0_f64.max(js_round(delta.abs() * SCALE * 0.04) as f64) / SCALE;
            let (offset_coords, offset_lengths) = offset_paths(
                &flat,
                &[loop_pts.len() as u32],
                delta,
                arc_tol,
                !is_closed,
                2,
                2,
            );
            let candidates = decode_offset_paths(&offset_coords, &offset_lengths);
            if candidates.is_empty() {
                Vec::new()
            } else if is_closed {
                longest_path(&candidates)
            } else {
                pick_offset_side(&centerline, &candidates, delta)
            }
        };
        out_lengths.push(chosen.len() as u32);
        for (x, y) in &chosen {
            out_coords.push(*x);
            out_coords.push(*y);
        }
    }
    (out_coords, out_lengths)
}

/// Parallel offset of every centerline. Slot `i` has length 0 when that offset disappears.
#[wasm_bindgen(js_name = offsetCenterlines)]
pub fn offset_centerlines(
    coords: &[f64],
    lengths: &[u32],
    deltas: &[f64],
    closed: &[u8],
) -> PathsOut {
    pack(offset_centerline_passes(coords, lengths, deltas, closed))
}

/// Closed outset of each contour on its own. Empty offset keeps the original ring.
pub(crate) fn offset_each_closed(coords: &[f64], lengths: &[u32], delta: f64) -> (Vec<f64>, Vec<u32>) {
    let mut out_coords = Vec::new();
    let mut out_lengths = Vec::new();
    for index in 0..lengths.len() {
        let contour = path_at(coords, lengths, index);
        if contour.len() < 3 {
            out_lengths.push(0);
            continue;
        }
        let mut flat = Vec::with_capacity(contour.len() * 2);
        for (x, y) in &contour {
            flat.push(*x);
            flat.push(*y);
        }
        let (offset_coords, offset_lengths) =
            offset_paths(&flat, &[contour.len() as u32], delta, 0.0, false, 3, 3);
        let candidates = decode_offset_paths(&offset_coords, &offset_lengths);
        let chosen = if candidates.is_empty() {
            contour
        } else {
            let mut best = 0usize;
            let mut best_area = polygon_area(&candidates[0]);
            for (candidate_index, candidate) in candidates.iter().enumerate().skip(1) {
                let area = polygon_area(candidate);
                if area > best_area {
                    best_area = area;
                    best = candidate_index;
                }
            }
            candidates[best].clone()
        };
        out_lengths.push(chosen.len() as u32);
        for (x, y) in &chosen {
            out_coords.push(*x);
            out_coords.push(*y);
        }
    }
    (out_coords, out_lengths)
}

/// Polygon offset of every contour separately. Slot `i` is empty when the ring is shorter than 3.
#[wasm_bindgen(js_name = offsetClosedEach)]
pub fn offset_closed_each(coords: &[f64], lengths: &[u32], delta: f64) -> PathsOut {
    pack(offset_each_closed(coords, lengths, delta))
}

