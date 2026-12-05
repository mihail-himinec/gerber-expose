//! Layer flatten: strokes, fills, and polarity pours → islands.

use wasm_bindgen::prelude::*;

use super::geom::*;
use crate::{difference_paths, pack, union_paths, PathsOut};

pub(crate) const SOURCE_TRACE: u8 = 0;
pub(crate) const SOURCE_POUR: u8 = 1;

pub(crate) struct TraceBuild {
    pub(crate) coords: Vec<f64>,
    pub(crate) lengths: Vec<u32>,
    pub(crate) island_counts: Vec<u32>,
    pub(crate) even_odd: Vec<u8>,
}

pub(crate) fn push_island(build: &mut TraceBuild, contours: &[Contour], even_odd: bool) {
    if contours.is_empty() {
        return;
    }
    build.island_counts.push(contours.len() as u32);
    build.even_odd.push(if even_odd { 1 } else { 0 });
    for contour in contours {
        build.lengths.push(contour.pts.len() as u32);
        for (x, y) in &contour.pts {
            build.coords.push(*x);
            build.coords.push(*y);
        }
    }
}

/// One graphic's centerlines → filled trace islands.
/// Closed chains are grouped into a single even-odd island and emitted first.
pub(crate) fn buffer_trace_islands(coords: &[f64], lengths: &[u32], radius: f64, closed: &[u8]) -> TraceBuild {
    let chains = decode_polylines(coords, lengths, 2);
    let mut closed_loops: Vec<Contour> = Vec::new();
    let mut open_islands: Vec<(Vec<Contour>, bool)> = Vec::new();

    for (index, chain) in chains.iter().enumerate() {
        let loops = buffer_open_stroke(chain, radius);
        if loops.is_empty() {
            continue;
        }
        let is_closed = closed.get(index).copied().unwrap_or(0) != 0;
        if is_closed {
            closed_loops.extend(loops);
            continue;
        }
        let even_odd = loops.len() > 1;
        open_islands.push((loops, even_odd));
    }

    let mut build = TraceBuild {
        coords: Vec::new(),
        lengths: Vec::new(),
        island_counts: Vec::new(),
        even_odd: Vec::new(),
    };
    if !closed_loops.is_empty() {
        let even_odd = closed_loops.len() > 1;
        push_island(&mut build, &closed_loops, even_odd);
    }
    for (loops, even_odd) in open_islands {
        push_island(&mut build, &loops, even_odd);
    }
    build
}

pub(crate) fn resolve_island_unions(
    coords: &[f64],
    lengths: &[u32],
    island_counts: &[u32],
    even_odd: &[u8],
) -> (Vec<f64>, Vec<u32>) {
    let contours = decode_contours(coords, lengths);
    let mut out_coords = Vec::new();
    let mut out_lengths = Vec::new();
    let mut cursor = 0usize;
    for (island_index, &count) in island_counts.iter().enumerate() {
        let n = count as usize;
        if cursor + n > contours.len() {
            break;
        }
        let group = &contours[cursor..cursor + n];
        cursor += n;
        if group.is_empty() {
            continue;
        }
        let even = even_odd.get(island_index).copied().unwrap_or(0) != 0;
        let resolved = if !even && group.len() == 1 {
            vec![Contour {
                pts: round_trip_pts(&group[0].pts),
            }]
        } else {
            let (packed_coords, packed_lengths) = pack_contours(group);
            let (union_coords, union_lengths) = union_paths(&packed_coords, &packed_lengths, even);
            decode_contours(&union_coords, &union_lengths)
        };
        for contour in resolved {
            if contour.pts.len() < 3 {
                continue;
            }
            out_lengths.push(contour.pts.len() as u32);
            for (x, y) in contour.pts {
                out_coords.push(x);
                out_coords.push(y);
            }
        }
    }
    (out_coords, out_lengths)
}

/// Union each island with its own fill rule and concatenate the copper footprint.
#[wasm_bindgen(js_name = resolveFootprint)]
pub fn resolve_footprint(
    coords: &[f64],
    lengths: &[u32],
    island_counts: &[u32],
    even_odd: &[u8],
) -> PathsOut {
    pack(resolve_island_unions(coords, lengths, island_counts, even_odd))
}

pub(crate) struct LayerBuild {
    pub(crate) coords: Vec<f64>,
    pub(crate) lengths: Vec<u32>,
    pub(crate) island_counts: Vec<u32>,
    pub(crate) even_odd: Vec<u8>,
    pub(crate) sources: Vec<u8>,
}

pub(crate) fn emit_island(build: &mut LayerBuild, contours: &[Contour], even_odd: bool, source: u8) {
    let kept: Vec<&Contour> = contours.iter().filter(|contour| contour.pts.len() >= 3).collect();
    if kept.is_empty() {
        return;
    }
    build.island_counts.push(kept.len() as u32);
    build.even_odd.push(if even_odd { 1 } else { 0 });
    build.sources.push(source);
    for contour in kept {
        build.lengths.push(contour.pts.len() as u32);
        for (x, y) in &contour.pts {
            build.coords.push(*x);
            build.coords.push(*y);
        }
    }
}

pub(crate) fn append_trace_build(build: &mut LayerBuild, traces: TraceBuild) {
    let islands = traces.island_counts.len();
    build.coords.extend(traces.coords);
    build.lengths.extend(traces.lengths);
    build.island_counts.extend(traces.island_counts);
    build.even_odd.extend(traces.even_odd);
    build.sources.extend(std::iter::repeat(SOURCE_TRACE).take(islands));
}

/// NonZero union of dark pours, then subtract clear pours. One contour skips Clipper.
pub(crate) fn compose_polarity(dark_lines: &[Vec<(f64, f64)>], clear_lines: &[Vec<(f64, f64)>]) -> Vec<Contour> {
    let merged_dark = union_contours(&contours_of(dark_lines));
    if merged_dark.is_empty() {
        return Vec::new();
    }
    let clear = contours_of(clear_lines);
    if clear.is_empty() {
        return merged_dark;
    }
    let merged_clear = union_contours(&clear);
    if merged_clear.is_empty() {
        return merged_dark;
    }
    let (dark_coords, dark_lengths) = pack_contours(&merged_dark);
    let (clear_coords, clear_lengths) = pack_contours(&merged_clear);
    let (coords, lengths) = difference_paths(&dark_coords, &dark_lengths, &clear_coords, &clear_lengths);
    decode_contours(&coords, &lengths)
}

pub(crate) fn take_lines<'a>(
    lines: &'a [Vec<(f64, f64)>],
    cursor: &mut usize,
    count: usize,
) -> Option<&'a [Vec<(f64, f64)>]> {
    if *cursor + count > lines.len() {
        return None;
    }
    let group = &lines[*cursor..*cursor + count];
    *cursor += count;
    Some(group)
}

/// One layer: stroke graphics, filled contours, and an optional dark-minus-clear pour.
///
/// `kinds`: 0 stroke graphic, 1 filled island, 2 dark pour contours, 3 clear pour contours.
/// A kind-2 item consumes the following kind-3 item when one is present.
/// Stroke islands are traces. Closed chains group inside their own graphic only.
pub(crate) fn flatten_layer_items(
    coords: &[f64],
    lengths: &[u32],
    kinds: &[u8],
    counts: &[u32],
    radii: &[f64],
    closed: &[u8],
    even_odd: &[u8],
    sources: &[u8],
) -> LayerBuild {
    let lines = decode_polylines(coords, lengths, 2);
    let mut build = LayerBuild {
        coords: Vec::new(),
        lengths: Vec::new(),
        island_counts: Vec::new(),
        even_odd: Vec::new(),
        sources: Vec::new(),
    };
    let mut line_cursor = 0usize;
    let mut closed_cursor = 0usize;
    let mut index = 0usize;
    while index < kinds.len() {
        let kind = kinds[index];
        let count = counts.get(index).copied().unwrap_or(0) as usize;
        let Some(group) = take_lines(&lines, &mut line_cursor, count) else {
            break;
        };
        match kind {
            0 => {
                let radius = radii.get(index).copied().unwrap_or(0.0);
                let flag_end = (closed_cursor + group.len()).min(closed.len());
                let flags = if closed_cursor < closed.len() {
                    &closed[closed_cursor..flag_end]
                } else {
                    &[]
                };
                closed_cursor += group.len();
                let (stroke_coords, stroke_lengths) = pack_lines(group);
                let traces = buffer_trace_islands(&stroke_coords, &stroke_lengths, radius, flags);
                append_trace_build(&mut build, traces);
            }
            1 => {
                let contours = contours_of(group);
                let even = even_odd.get(index).copied().unwrap_or(0) != 0;
                let source = sources.get(index).copied().unwrap_or(SOURCE_TRACE);
                emit_island(&mut build, &contours, even, source);
            }
            2 => {
                let mut clear: &[Vec<(f64, f64)>] = &[];
                if kinds.get(index + 1).copied() == Some(3) {
                    index += 1;
                    let clear_count = counts.get(index).copied().unwrap_or(0) as usize;
                    if let Some(clear_group) = take_lines(&lines, &mut line_cursor, clear_count) {
                        clear = clear_group;
                    } else {
                        break;
                    }
                }
                let pour = compose_polarity(group, clear);
                let even = pour.len() > 1;
                emit_island(&mut build, &pour, even, SOURCE_POUR);
            }
            _ => {}
        }
        index += 1;
    }
    build
}

#[wasm_bindgen]
pub struct LayerFlattenOut {
    coords: Vec<f64>,
    lengths: Vec<u32>,
    island_counts: Vec<u32>,
    even_odd: Vec<u8>,
    sources: Vec<u8>,
}

#[wasm_bindgen]
impl LayerFlattenOut {
    #[wasm_bindgen(js_name = takeCoords)]
    pub fn take_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.coords)
    }

    #[wasm_bindgen(js_name = takeLengths)]
    pub fn take_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.lengths)
    }

    #[wasm_bindgen(js_name = takeIslandCounts)]
    pub fn take_island_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.island_counts)
    }

    #[wasm_bindgen(js_name = takeEvenOdd)]
    pub fn take_even_odd(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.even_odd)
    }

    #[wasm_bindgen(js_name = takeSources)]
    pub fn take_sources(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.sources)
    }
}

/// Flatten one plotted layer. Polylines are consumed in item order.
#[wasm_bindgen(js_name = flattenLayer)]
pub fn flatten_layer(
    coords: &[f64],
    lengths: &[u32],
    kinds: &[u8],
    counts: &[u32],
    radii: &[f64],
    closed: &[u8],
    even_odd: &[u8],
    sources: &[u8],
) -> LayerFlattenOut {
    let build = flatten_layer_items(
        coords, lengths, kinds, counts, radii, closed, even_odd, sources,
    );
    LayerFlattenOut {
        coords: build.coords,
        lengths: build.lengths,
        island_counts: build.island_counts,
        even_odd: build.even_odd,
        sources: build.sources,
    }
}

