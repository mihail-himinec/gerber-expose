//! Contour-parallel offset rings for copper islands.

use wasm_bindgen::prelude::*;

use super::geom::*;

pub(crate) struct IslandRings {
    pub(crate) rings: Vec<Vec<(f64, f64)>>,
    pub(crate) residual: Vec<Contour>,
}

pub(crate) fn push_closed_rings(rings: &mut Vec<Vec<(f64, f64)>>, contours: &[Contour]) {
    for contour in contours {
        let closed = close_ring(&contour.pts);
        if closed.len() >= 3 {
            rings.push(closed);
        }
    }
}

/// Contour-parallel fill of one copper island. Matches `generateIslandConcentric`.
pub(crate) fn offset_one_island(contours: &[Contour], pitch: f64, margin: f64, spot_radius: f64) -> IslandRings {
    let valid: Vec<Contour> = contours
        .iter()
        .filter(|contour| contour.pts.len() >= 3)
        .map(clone_contour)
        .collect();
    if valid.is_empty() {
        return IslandRings {
            rings: Vec::new(),
            residual: Vec::new(),
        };
    }

    let pitch = pitch.max(1e-6);
    let spot_radius = spot_radius.max(pitch * 0.25);
    let max_rings = 5000usize;

    let mut current = orient_for_inset(&valid, valid.len() > 1);
    if margin > 0.0 {
        let shrunk = offset_contours(&current, -margin);
        if !shrunk.is_empty() {
            current = shrunk;
        }
    }

    let max_dim = valid
        .iter()
        .map(|contour| min_dimension(&contour.pts))
        .fold(0.0, f64::max);
    let kerf_start = offset_contours(&current, -spot_radius);
    if !kerf_start.is_empty()
        && kerf_start
            .iter()
            .any(|contour| ring_is_significant(&contour.pts, pitch, true))
        && max_dim >= spot_radius * 2.5
    {
        current = kerf_start;
    }

    let mut rings = Vec::new();
    let mut residual = Vec::new();

    for _ in 0..max_rings {
        let significant = keep_significant(&current, pitch, true);
        if significant.is_empty() {
            break;
        }
        push_closed_rings(&mut rings, &significant);

        let survivors = keep_significant(&offset_contours(&significant, -pitch), pitch, true);
        let eroded = offset_contours(&significant, -spot_radius);
        if !eroded.is_empty() {
            let reach = if survivors.is_empty() {
                Vec::new()
            } else {
                offset_contours(&survivors, spot_radius)
            };
            let core: Vec<Contour> = if reach.is_empty() {
                eroded
            } else {
                difference_contours(&eroded, &reach)
            }
            .into_iter()
            .filter(|contour| {
                contour.pts.len() >= 3 && polygon_area(&contour.pts) > pitch * pitch * 1e-4
            })
            .collect();
            if !core.is_empty() {
                let wide_eroded = offset_contours(&core, -spot_radius);
                if wide_eroded.is_empty() {
                    push_closed_rings(&mut rings, &core);
                } else {
                    let wide_reach = offset_contours(&wide_eroded, spot_radius);
                    let thin: Vec<Contour> = difference_contours(&core, &wide_reach)
                        .into_iter()
                        .filter(|contour| {
                            contour.pts.len() >= 3
                                && polygon_area(&contour.pts) > pitch * pitch * 1e-4
                        })
                        .collect();
                    push_closed_rings(&mut rings, &thin);
                    for path in wide_reach {
                        if path.pts.len() >= 3 {
                            residual.push(path);
                        }
                    }
                }
            }
        }
        if survivors.is_empty() {
            break;
        }
        current = survivors;
    }

    if rings.is_empty() {
        let fallback = keep_significant(&current, pitch, true);
        let paths = if fallback.is_empty() { valid } else { fallback };
        push_closed_rings(&mut rings, &paths);
        residual.clear();
    }

    IslandRings { rings, residual }
}

pub(crate) struct OffsetBuild {
    pub(crate) ring_coords: Vec<f64>,
    pub(crate) ring_lengths: Vec<u32>,
    pub(crate) ring_counts: Vec<u32>,
    pub(crate) residual_coords: Vec<f64>,
    pub(crate) residual_lengths: Vec<u32>,
    pub(crate) residual_counts: Vec<u32>,
}

pub(crate) fn offset_islands(
    coords: &[f64],
    lengths: &[u32],
    island_counts: &[u32],
    pitch: f64,
    margin: f64,
    spot_radius: f64,
) -> OffsetBuild {
    let contours = decode_contours(coords, lengths);
    let mut build = OffsetBuild {
        ring_coords: Vec::new(),
        ring_lengths: Vec::new(),
        ring_counts: Vec::new(),
        residual_coords: Vec::new(),
        residual_lengths: Vec::new(),
        residual_counts: Vec::new(),
    };
    let mut cursor = 0usize;
    for &count in island_counts {
        let n = count as usize;
        if cursor + n > contours.len() {
            break;
        }
        let island = contours[cursor..cursor + n]
            .iter()
            .map(clone_contour)
            .collect::<Vec<_>>();
        cursor += n;
        let result = offset_one_island(&island, pitch, margin, spot_radius);
        build.ring_counts.push(result.rings.len() as u32);
        for ring in result.rings {
            build.ring_lengths.push(ring.len() as u32);
            for (x, y) in ring {
                build.ring_coords.push(x);
                build.ring_coords.push(y);
            }
        }
        build.residual_counts.push(result.residual.len() as u32);
        for contour in result.residual {
            build.residual_lengths.push(contour.pts.len() as u32);
            for (x, y) in contour.pts {
                build.residual_coords.push(x);
                build.residual_coords.push(y);
            }
        }
    }
    build
}

#[wasm_bindgen]
pub struct OffsetRingsOut {
    ring_coords: Vec<f64>,
    ring_lengths: Vec<u32>,
    ring_counts: Vec<u32>,
    residual_coords: Vec<f64>,
    residual_lengths: Vec<u32>,
    residual_counts: Vec<u32>,
}

#[wasm_bindgen]
impl OffsetRingsOut {
    #[wasm_bindgen(js_name = takeRingCoords)]
    pub fn take_ring_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.ring_coords)
    }

    #[wasm_bindgen(js_name = takeRingLengths)]
    pub fn take_ring_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.ring_lengths)
    }

    #[wasm_bindgen(js_name = takeRingCounts)]
    pub fn take_ring_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.ring_counts)
    }

    #[wasm_bindgen(js_name = takeResidualCoords)]
    pub fn take_residual_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.residual_coords)
    }

    #[wasm_bindgen(js_name = takeResidualLengths)]
    pub fn take_residual_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.residual_lengths)
    }

    #[wasm_bindgen(js_name = takeResidualCounts)]
    pub fn take_residual_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.residual_counts)
    }
}

/// Contour-parallel rings for every island in one call. Residual cores stay polygons.
#[wasm_bindgen(js_name = offsetRings)]
pub fn offset_rings(
    coords: &[f64],
    lengths: &[u32],
    island_counts: &[u32],
    pitch: f64,
    margin: f64,
    spot_radius: f64,
) -> OffsetRingsOut {
    let build = offset_islands(coords, lengths, island_counts, pitch, margin, spot_radius);
    OffsetRingsOut {
        ring_coords: build.ring_coords,
        ring_lengths: build.ring_lengths,
        ring_counts: build.ring_counts,
        residual_coords: build.residual_coords,
        residual_lengths: build.residual_lengths,
        residual_counts: build.residual_counts,
    }
}

