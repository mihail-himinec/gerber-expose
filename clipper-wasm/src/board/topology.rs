//! Corridors, footprint connectivity, drill order, group order, merge traces.

use wasm_bindgen::prelude::*;

use super::geom::*;
use crate::intersect_paths;

pub(crate) fn stroke_loop(pts: &[(f64, f64)], closed: bool) -> Vec<(f64, f64)> {
    if !closed || pts.is_empty() {
        return pts.to_vec();
    }
    let mut looped = pts.to_vec();
    looped.push(pts[0]);
    looped
}

pub(crate) struct CorridorBuild {
    pub(crate) coords: Vec<f64>,
    pub(crate) lengths: Vec<u32>,
    pub(crate) counts: Vec<u32>,
}

/// One centerline → its stroke footprint. A closed centerline is closed by repeating
/// the first point, then buffered with open round caps so letter counters stay open.
pub(crate) fn buffer_corridor_chains(coords: &[f64], lengths: &[u32], radii: &[f64], closed: &[u8]) -> CorridorBuild {
    let chains = decode_polylines(coords, lengths, 2);
    let mut build = CorridorBuild {
        coords: Vec::new(),
        lengths: Vec::new(),
        counts: Vec::new(),
    };
    for (index, chain) in chains.iter().enumerate() {
        let radius = radii.get(index).copied().unwrap_or(0.0);
        let is_closed = closed.get(index).copied().unwrap_or(0) != 0;
        let loops = buffer_open_stroke(&stroke_loop(chain, is_closed), radius);
        let mut count = 0u32;
        for contour in loops {
            if contour.pts.len() < 3 {
                continue;
            }
            count += 1;
            build.lengths.push(contour.pts.len() as u32);
            for (x, y) in contour.pts {
                build.coords.push(x);
                build.coords.push(y);
            }
        }
        build.counts.push(count);
    }
    build
}

pub(crate) fn item_bounds(contours: &[Contour]) -> (f64, f64, f64, f64) {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut any = false;
    for contour in contours {
        for (x, y) in &contour.pts {
            any = true;
            min_x = min_x.min(*x);
            min_y = min_y.min(*y);
            max_x = max_x.max(*x);
            max_y = max_y.max(*y);
        }
    }
    if !any {
        return (0.0, 0.0, 0.0, 0.0);
    }
    (min_x, min_y, max_x, max_y)
}

pub(crate) fn boxes_overlap(
    a: (f64, f64, f64, f64),
    b: (f64, f64, f64, f64),
    margin: f64,
) -> bool {
    a.0 - margin <= b.2 && b.0 - margin <= a.2 && a.1 - margin <= b.3 && b.1 - margin <= a.3
}

pub(crate) fn contours_intersect(a: &Contour, b: &Contour) -> bool {
    if a.pts.len() < 3 || b.pts.len() < 3 {
        return false;
    }
    let (a_coords, a_lengths) = pack_contours(std::slice::from_ref(a));
    let (b_coords, b_lengths) = pack_contours(std::slice::from_ref(b));
    let (_coords, lengths) = intersect_paths(&a_coords, &a_lengths, &b_coords, &b_lengths);
    !lengths.is_empty()
}

pub(crate) fn any_intersect(a: &[Contour], b: &[Contour]) -> bool {
    for left in a {
        for right in b {
            if contours_intersect(left, right) {
                return true;
            }
        }
    }
    false
}

pub(crate) fn uf_find(parent: &mut [usize], mut index: usize) -> usize {
    let mut root = index;
    while parent[root] != root {
        root = parent[root];
    }
    while parent[index] != root {
        let next = parent[index];
        parent[index] = root;
        index = next;
    }
    root
}

pub(crate) fn heal_contours(merged: &[Contour], heal: f64) -> Vec<Contour> {
    if heal <= 0.0 || merged.is_empty() {
        return merged.to_vec();
    }
    let opened = offset_contours(merged, heal);
    if opened.is_empty() {
        return merged.to_vec();
    }
    let closed = offset_contours(&opened, -heal);
    if closed.is_empty() {
        merged.to_vec()
    } else {
        closed
    }
}

pub(crate) struct ConnectBuild {
    pub(crate) item_indices: Vec<u32>,
    pub(crate) item_counts: Vec<u32>,
    pub(crate) coords: Vec<f64>,
    pub(crate) lengths: Vec<u32>,
    pub(crate) contour_counts: Vec<u32>,
}

/// Group footprints that touch, then union and morphologically close each group.
/// Pair order matches the JavaScript union-find, so component order stays put.
pub(crate) fn connect_footprint_items(
    coords: &[f64],
    lengths: &[u32],
    item_counts: &[u32],
    touch_margin: f64,
    heal: f64,
) -> ConnectBuild {
    let contours = decode_contours(coords, lengths);
    let mut items: Vec<Vec<Contour>> = Vec::new();
    let mut cursor = 0usize;
    for &count in item_counts {
        let n = count as usize;
        if cursor + n > contours.len() {
            break;
        }
        items.push(contours[cursor..cursor + n].iter().cloned().collect());
        cursor += n;
    }

    let n = items.len();
    let bounds: Vec<_> = items.iter().map(|item| item_bounds(item)).collect();
    let inflated: Vec<Vec<Contour>> = items
        .iter()
        .map(|item| {
            if touch_margin > 0.0 {
                offset_contours(item, touch_margin)
            } else {
                item.iter().filter(|contour| contour.pts.len() >= 3).cloned().collect()
            }
        })
        .collect();

    let mut parent: Vec<usize> = (0..n).collect();
    for i in 0..n {
        for j in (i + 1)..n {
            if uf_find(&mut parent, i) == uf_find(&mut parent, j) {
                continue;
            }
            if !boxes_overlap(bounds[i], bounds[j], touch_margin) {
                continue;
            }
            if any_intersect(&inflated[i], &items[j]) {
                let root_a = uf_find(&mut parent, i);
                let root_b = uf_find(&mut parent, j);
                parent[root_a] = root_b;
            }
        }
    }

    let mut seen = vec![false; n];
    let mut order = Vec::new();
    let mut members = vec![Vec::new(); n];
    for i in 0..n {
        let root = uf_find(&mut parent, i);
        if !seen[root] {
            seen[root] = true;
            order.push(root);
        }
        members[root].push(i);
    }

    let mut build = ConnectBuild {
        item_indices: Vec::new(),
        item_counts: Vec::new(),
        coords: Vec::new(),
        lengths: Vec::new(),
        contour_counts: Vec::new(),
    };
    for root in order {
        let group = &members[root];
        build.item_counts.push(group.len() as u32);
        let mut gathered = Vec::new();
        for &index in group {
            build.item_indices.push(index as u32);
            gathered.extend(items[index].iter().cloned());
        }
        let merged = if group.len() <= 1 {
            gathered.into_iter().filter(|contour| contour.pts.len() >= 3).collect()
        } else {
            let kept: Vec<Contour> = gathered.into_iter().filter(|contour| contour.pts.len() >= 3).collect();
            union_contours(&kept)
        };
        let healed = heal_contours(&merged, heal);
        build.contour_counts.push(healed.len() as u32);
        for contour in healed {
            build.lengths.push(contour.pts.len() as u32);
            for (x, y) in contour.pts {
                build.coords.push(x);
                build.coords.push(y);
            }
        }
    }
    build
}

#[wasm_bindgen]
pub struct CorridorOut {
    coords: Vec<f64>,
    lengths: Vec<u32>,
    counts: Vec<u32>,
}

#[wasm_bindgen]
impl CorridorOut {
    #[wasm_bindgen(js_name = takeCoords)]
    pub fn take_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.coords)
    }

    #[wasm_bindgen(js_name = takeLengths)]
    pub fn take_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.lengths)
    }

    #[wasm_bindgen(js_name = takeCounts)]
    pub fn take_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.counts)
    }
}

/// Buffer every trace centerline. `counts[i] == 0` keeps that chain aligned when the stroke vanishes.
#[wasm_bindgen(js_name = bufferCorridors)]
pub fn buffer_corridors(coords: &[f64], lengths: &[u32], radii: &[f64], closed: &[u8]) -> CorridorOut {
    let build = buffer_corridor_chains(coords, lengths, radii, closed);
    CorridorOut {
        coords: build.coords,
        lengths: build.lengths,
        counts: build.counts,
    }
}

#[wasm_bindgen]
pub struct ConnectOut {
    item_indices: Vec<u32>,
    item_counts: Vec<u32>,
    coords: Vec<f64>,
    lengths: Vec<u32>,
    contour_counts: Vec<u32>,
}

#[wasm_bindgen]
impl ConnectOut {
    #[wasm_bindgen(js_name = takeItemIndices)]
    pub fn take_item_indices(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.item_indices)
    }

    #[wasm_bindgen(js_name = takeItemCounts)]
    pub fn take_item_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.item_counts)
    }

    #[wasm_bindgen(js_name = takeCoords)]
    pub fn take_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.coords)
    }

    #[wasm_bindgen(js_name = takeLengths)]
    pub fn take_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.lengths)
    }

    #[wasm_bindgen(js_name = takeContourCounts)]
    pub fn take_contour_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.contour_counts)
    }
}

/// Touching footprints become one component. Item indices point back at the input list.
#[wasm_bindgen(js_name = connectFootprints)]
pub fn connect_footprints(
    coords: &[f64],
    lengths: &[u32],
    item_counts: &[u32],
    touch_margin: f64,
    heal: f64,
) -> ConnectOut {
    let build = connect_footprint_items(coords, lengths, item_counts, touch_margin, heal);
    ConnectOut {
        item_indices: build.item_indices,
        item_counts: build.item_counts,
        coords: build.coords,
        lengths: build.lengths,
        contour_counts: build.contour_counts,
    }
}

pub(crate) fn drill_is_slot(x: f64, y: f64, r: f64, x2: f64, y2: f64) -> bool {
    if !x2.is_finite() || !y2.is_finite() {
        return false;
    }
    let length = (x2 - x).hypot(y2 - y);
    length > (r * 0.15).max(1e-5)
}

pub(crate) fn drill_center(x: f64, y: f64, r: f64, x2: f64, y2: f64) -> (f64, f64) {
    if drill_is_slot(x, y, r, x2, y2) {
        ((x + x2) / 2.0, (y + y2) / 2.0)
    } else {
        (x, y)
    }
}

/// Visit order matching `orderHitsNearestNeighbor`: seed is hit 0, ties keep the earlier hit.
pub(crate) fn drill_visit_order(x: &[f64], y: &[f64], r: &[f64], x2: &[f64], y2: &[f64]) -> Vec<u32> {
    let count = x.len().min(y.len()).min(r.len());
    if count == 0 {
        return Vec::new();
    }
    let center_of = |index: usize| {
        let x2v = x2.get(index).copied().unwrap_or(f64::NAN);
        let y2v = y2.get(index).copied().unwrap_or(f64::NAN);
        drill_center(x[index], y[index], r[index], x2v, y2v)
    };
    let mut used = vec![false; count];
    let mut order = Vec::with_capacity(count);
    order.push(0);
    used[0] = true;
    let (mut cx, mut cy) = center_of(0);
    for _ in 1..count {
        let mut best_index = 0usize;
        let mut best_distance = f64::INFINITY;
        let mut found = false;
        for index in 0..count {
            if used[index] {
                continue;
            }
            let (hx, hy) = center_of(index);
            let distance = (hx - cx).hypot(hy - cy);
            if !found || distance < best_distance {
                best_distance = distance;
                best_index = index;
                found = true;
            }
        }
        if !found {
            break;
        }
        used[best_index] = true;
        let (nx, ny) = center_of(best_index);
        cx = nx;
        cy = ny;
        order.push(best_index as u32);
    }
    order
}

/// Nearest-neighbor visit order of drill hits. Slot center is the midpoint.
#[wasm_bindgen(js_name = orderDrillHits)]
pub fn order_drill_hits(x: &[f64], y: &[f64], r: &[f64], x2: &[f64], y2: &[f64]) -> Vec<u32> {
    drill_visit_order(x, y, r, x2, y2)
}

pub(crate) struct GroupChain {
    pub(crate) pts: Vec<(f64, f64)>,
    pub(crate) kind: u8,
}

/// Nearest-neighbor order of component groups. The first group stays first.
/// A tie keeps the earlier group. One group is returned unchanged, including
/// chains shorter than 2 points. A group with no drawable chain is dropped.
pub(crate) fn order_component_groups(
    coords: &[f64],
    lengths: &[u32],
    group_counts: &[u32],
    kinds: &[u8],
) -> (Vec<GroupChain>, Vec<Travel>) {
    let mut cursor = 0usize;
    let mut length_index = 0usize;
    let mut groups = Vec::with_capacity(group_counts.len());
    for &count in group_counts {
        let mut group = Vec::with_capacity(count as usize);
        for _ in 0..count {
            if length_index >= lengths.len() {
                break;
            }
            let vertices = lengths[length_index] as usize;
            let kind = kinds.get(length_index).copied().unwrap_or(255);
            length_index += 1;
            let next = cursor + vertices * 2;
            if next > coords.len() {
                cursor = coords.len();
                break;
            }
            let mut pts = Vec::with_capacity(vertices);
            for k in 0..vertices {
                pts.push((coords[cursor + k * 2], coords[cursor + k * 2 + 1]));
            }
            cursor = next;
            group.push(GroupChain { pts, kind });
        }
        groups.push(group);
    }

    let mut valid: Vec<Vec<GroupChain>> = groups
        .into_iter()
        .filter(|group| group.iter().any(|chain| chain.pts.len() >= 2))
        .collect();
    if valid.is_empty() {
        return (Vec::new(), Vec::new());
    }
    if valid.len() == 1 {
        return (valid.pop().unwrap(), Vec::new());
    }

    let mut remaining: Vec<Vec<GroupChain>> = valid
        .into_iter()
        .map(|group| {
            group
                .into_iter()
                .filter(|chain| chain.pts.len() >= 2)
                .collect()
        })
        .collect();
    let mut ordered = vec![remaining.remove(0)];
    let mut travel = Vec::new();
    while !remaining.is_empty() {
        let last_group = ordered.last().unwrap();
        let last_point = *last_group.last().unwrap().pts.last().unwrap();
        let mut best_index = 0usize;
        let mut best_distance = f64::INFINITY;
        for (index, group) in remaining.iter().enumerate() {
            let start = group[0].pts[0];
            let distance = (start.0 - last_point.0).hypot(start.1 - last_point.1);
            if distance < best_distance {
                best_distance = distance;
                best_index = index;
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
    (ordered.into_iter().flatten().collect(), travel)
}

#[wasm_bindgen]
pub struct GroupOrderOut {
    chain_coords: Vec<f64>,
    chain_lengths: Vec<u32>,
    chain_kinds: Vec<u8>,
    travel_coords: Vec<f64>,
}

#[wasm_bindgen]
impl GroupOrderOut {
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
}

/// Visit component groups in nearest-neighbor order. Ring order inside a group stays.
#[wasm_bindgen(js_name = orderGroups)]
pub fn order_groups(
    coords: &[f64],
    lengths: &[u32],
    group_counts: &[u32],
    kinds: &[u8],
) -> GroupOrderOut {
    let (chains, travel) = order_component_groups(coords, lengths, group_counts, kinds);
    let mut chain_coords = Vec::new();
    let mut chain_lengths = Vec::with_capacity(chains.len());
    let mut chain_kinds = Vec::with_capacity(chains.len());
    for chain in chains {
        chain_lengths.push(chain.pts.len() as u32);
        chain_kinds.push(chain.kind);
        for (x, y) in chain.pts {
            chain_coords.push(x);
            chain_coords.push(y);
        }
    }
    let mut travel_coords = Vec::with_capacity(travel.len() * 4);
    for hop in travel {
        travel_coords.extend([hop.x1, hop.y1, hop.x2, hop.y2]);
    }
    GroupOrderOut {
        chain_coords,
        chain_lengths,
        chain_kinds,
        travel_coords,
    }
}

pub(crate) struct StrokeChain {
    pub(crate) pts: Vec<(f64, f64)>,
    pub(crate) width: f64,
    pub(crate) closed: bool,
}

pub(crate) fn points_within(a: (f64, f64), b: (f64, f64), tolerance: f64) -> bool {
    (a.0 - b.0).hypot(a.1 - b.1) <= tolerance
}

pub(crate) fn dedupe_join(a: &[(f64, f64)], b: &[(f64, f64)]) -> Vec<(f64, f64)> {
    if a.is_empty() {
        return b.to_vec();
    }
    if b.is_empty() {
        return a.to_vec();
    }
    let last = a[a.len() - 1];
    let first = b[0];
    if (last.0 - first.0).hypot(last.1 - first.1) < 1e-9 {
        let mut joined = a.to_vec();
        joined.extend_from_slice(&b[1..]);
        joined
    } else {
        let mut joined = a.to_vec();
        joined.extend_from_slice(b);
        joined
    }
}

pub(crate) fn try_merge_strokes(a: &StrokeChain, b: &StrokeChain, tolerance: f64) -> Option<StrokeChain> {
    if a.closed || b.closed || (a.width - b.width).abs() > 1e-9 {
        return None;
    }
    if a.pts.len() < 2 || b.pts.len() < 2 {
        return None;
    }
    let a0 = a.pts[0];
    let a1 = *a.pts.last().unwrap();
    let b0 = b.pts[0];
    let b1 = *b.pts.last().unwrap();
    let pts = if points_within(a1, b0, tolerance) {
        dedupe_join(&a.pts, &b.pts)
    } else if points_within(a1, b1, tolerance) {
        let mut reversed = b.pts.clone();
        reversed.reverse();
        dedupe_join(&a.pts, &reversed)
    } else if points_within(a0, b0, tolerance) {
        let mut reversed = a.pts.clone();
        reversed.reverse();
        dedupe_join(&reversed, &b.pts)
    } else if points_within(a0, b1, tolerance) {
        dedupe_join(&b.pts, &a.pts)
    } else {
        return None;
    };
    Some(StrokeChain {
        pts,
        width: a.width,
        closed: a.closed,
    })
}

/// Join open centerlines of the same width. The first matching pair wins, then the
/// scan starts over so the new ends can meet an earlier stroke.
pub(crate) fn merge_connected_traces(mut traces: Vec<StrokeChain>, tolerance: f64) -> Vec<StrokeChain> {
    let mut changed = true;
    while changed {
        changed = false;
        let mut found = false;
        for i in 0..traces.len() {
            for j in (i + 1)..traces.len() {
                if let Some(combined) = try_merge_strokes(&traces[i], &traces[j], tolerance) {
                    traces[i] = combined;
                    traces.remove(j);
                    changed = true;
                    found = true;
                    break;
                }
            }
            if found {
                break;
            }
        }
    }
    traces
}

pub(crate) fn decode_strokes(coords: &[f64], lengths: &[u32], widths: &[f64], closed: &[u8]) -> Vec<StrokeChain> {
    let mut traces = Vec::with_capacity(lengths.len());
    let mut cursor = 0usize;
    for (index, &len) in lengths.iter().enumerate() {
        let vertices = len as usize;
        let next = cursor + vertices * 2;
        if next > coords.len() {
            break;
        }
        let mut pts = Vec::with_capacity(vertices);
        for k in 0..vertices {
            pts.push((coords[cursor + k * 2], coords[cursor + k * 2 + 1]));
        }
        cursor = next;
        traces.push(StrokeChain {
            pts,
            width: widths.get(index).copied().unwrap_or(0.0),
            closed: closed.get(index).copied().unwrap_or(0) != 0,
        });
    }
    traces
}

#[wasm_bindgen]
pub struct MergedTracesOut {
    coords: Vec<f64>,
    lengths: Vec<u32>,
    widths: Vec<f64>,
    closed: Vec<u8>,
}

#[wasm_bindgen]
impl MergedTracesOut {
    #[wasm_bindgen(js_name = takeCoords)]
    pub fn take_coords(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.coords)
    }

    #[wasm_bindgen(js_name = takeLengths)]
    pub fn take_lengths(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.lengths)
    }

    #[wasm_bindgen(js_name = takeWidths)]
    pub fn take_widths(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.widths)
    }

    #[wasm_bindgen(js_name = takeClosed)]
    pub fn take_closed(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.closed)
    }
}

/// Join pen-up splits of the same stroke width. Closed strokes stay where they are.
#[wasm_bindgen(js_name = mergeTraces)]
pub fn merge_traces(
    coords: &[f64],
    lengths: &[u32],
    widths: &[f64],
    closed: &[u8],
    tolerance: f64,
) -> MergedTracesOut {
    let merged = merge_connected_traces(decode_strokes(coords, lengths, widths, closed), tolerance);
    let mut out_coords = Vec::new();
    let mut out_lengths = Vec::with_capacity(merged.len());
    let mut out_widths = Vec::with_capacity(merged.len());
    let mut out_closed = Vec::with_capacity(merged.len());
    for trace in merged {
        out_lengths.push(trace.pts.len() as u32);
        out_widths.push(trace.width);
        out_closed.push(if trace.closed { 1 } else { 0 });
        for (x, y) in trace.pts {
            out_coords.push(x);
            out_coords.push(y);
        }
    }
    MergedTracesOut {
        coords: out_coords,
        lengths: out_lengths,
        widths: out_widths,
        closed: out_closed,
    }
}

