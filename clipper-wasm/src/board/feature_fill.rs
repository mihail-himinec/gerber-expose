//! Offset-style fills for traces, circles, rects, and polygon pads.

use wasm_bindgen::prelude::*;

use super::geom::*;
use crate::intersect_paths;

pub(crate) struct FeatureFill {
    pub(crate) chains: Vec<Vec<(f64, f64)>>,
    pub(crate) ring_count: u32,
}

pub(crate) fn empty_feature() -> FeatureFill {
    FeatureFill {
        chains: Vec::new(),
        ring_count: 0,
    }
}

pub(crate) fn cumulative_length(points: &[(f64, f64)], closed: bool) -> Vec<f64> {
    let mut lengths = Vec::with_capacity(points.len() + 1);
    lengths.push(0.0);
    for i in 1..points.len() {
        let (x0, y0) = points[i - 1];
        let (x1, y1) = points[i];
        lengths.push(lengths[i - 1] + (x1 - x0).hypot(y1 - y0));
    }
    if closed && points.len() >= 2 {
        let last = points[points.len() - 1];
        let first = points[0];
        let prev = *lengths.last().unwrap();
        lengths.push(prev + (first.0 - last.0).hypot(first.1 - last.1));
    }
    lengths
}

pub(crate) fn interpolate_at(
    points: &[(f64, f64)],
    lengths: &[f64],
    distance: f64,
    closed: bool,
) -> (f64, f64) {
    let total = *lengths.last().unwrap();
    if total <= 0.0 {
        return points[0];
    }
    let mut d = distance;
    if closed {
        d = ((d % total) + total) % total;
    } else {
        d = d.clamp(0.0, total);
    }
    let mut segment_index = 0usize;
    while segment_index + 1 < lengths.len() && lengths[segment_index + 1] < d {
        segment_index += 1;
    }
    let seg_start = lengths[segment_index];
    let seg_end = lengths.get(segment_index + 1).copied().unwrap_or(seg_start);
    let t = if seg_end > seg_start {
        (d - seg_start) / (seg_end - seg_start)
    } else {
        0.0
    };
    let from = points[segment_index.min(points.len() - 1)];
    let to = if closed && segment_index >= points.len() - 1 {
        points[0]
    } else {
        points[(segment_index + 1).min(points.len() - 1)]
    };
    (
        from.0 + (to.0 - from.0) * t,
        from.1 + (to.1 - from.1) * t,
    )
}

/// Even spacing along a centerline. Matches `resampleCenterline`.
pub(crate) fn resample_centerline(points: &[(f64, f64)], spacing: f64, closed: bool) -> Vec<(f64, f64)> {
    if points.len() < 2 {
        return points.to_vec();
    }
    let lengths = cumulative_length(points, closed);
    let total = *lengths.last().unwrap();
    if total <= spacing * 0.5 {
        return points.to_vec();
    }
    let mut samples = Vec::new();
    let mut d = 0.0;
    let limit = total + spacing * 0.25;
    while d <= limit {
        samples.push(interpolate_at(points, &lengths, d, closed));
        d += spacing;
    }
    if !closed {
        let last = *points.last().unwrap();
        let prev = *samples.last().unwrap();
        if (last.0 - prev.0).hypot(last.1 - prev.1) > spacing * 0.15 {
            samples.push(last);
        }
    }
    samples
}

/// Even-odd ray cast. The crossing test is the JavaScript expression, not a rearranged form.
pub(crate) fn js_point_inside(point: (f64, f64), polygon: &[(f64, f64)]) -> bool {
    let (x, y) = point;
    let mut inside = false;
    let mut j = polygon.len() - 1;
    for i in 0..polygon.len() {
        let (xi, yi) = polygon[i];
        let (xj, yj) = polygon[j];
        let intersects =
            (yi > y) != (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
        if intersects {
            inside = !inside;
        }
        j = i;
    }
    inside
}

pub(crate) fn segment_inside(from: (f64, f64), to: (f64, f64), polygon: &[(f64, f64)]) -> bool {
    if polygon.len() < 3 {
        return false;
    }
    for i in 0..=8 {
        let t = i as f64 / 8.0;
        let sample = (
            from.0 + (to.0 - from.0) * t,
            from.1 + (to.1 - from.1) * t,
        );
        if !js_point_inside(sample, polygon) {
            return false;
        }
    }
    true
}

/// Drop segments that leave the clip polygon. Matches `clipChainsToPolygon` with 8 samples.
pub(crate) fn clip_chains(chains: &[Vec<(f64, f64)>], polygon: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    if polygon.len() < 3 {
        return chains.to_vec();
    }
    let mut clipped = Vec::new();
    for chain in chains {
        let mut current = Vec::new();
        for i in 1..chain.len() {
            let start = chain[i - 1];
            let end = chain[i];
            if segment_inside(start, end, polygon) {
                if current.is_empty() {
                    current.push(start);
                }
                current.push(end);
            } else if current.len() >= 2 {
                clipped.push(std::mem::take(&mut current));
            } else {
                current.clear();
            }
        }
        if current.len() >= 2 {
            clipped.push(current);
        }
    }
    clipped
}

pub(crate) fn fill_thin_trace(
    centerline: &[(f64, f64)],
    width: f64,
    closed: bool,
    clip: &[(f64, f64)],
    pitch: f64,
    _spot_radius: f64,
) -> FeatureFill {
    if centerline.len() < 2 || width <= 0.0 {
        return empty_feature();
    }
    // Callers only send traces already narrower than the spot; wider traces use offset rings.
    let pitch = pitch.max(1e-6);
    let sample_step = pitch.min((width / 4.0).max(pitch * 0.5));
    let samples = resample_centerline(centerline, sample_step, closed);
    if samples.len() < 2 {
        return empty_feature();
    }
    FeatureFill {
        chains: clip_chains(&[samples], clip),
        ring_count: 0,
    }
}

pub(crate) fn circle_steps(radius: f64, pitch: f64) -> usize {
    let steps = ((radius * std::f64::consts::PI * 2.0) / (pitch * 0.75).max(1e-6)).ceil();
    steps.max(24.0).min(128.0) as usize
}

pub(crate) fn circle_ring(cx: f64, cy: f64, radius: f64, pitch: f64) -> Vec<(f64, f64)> {
    let steps = circle_steps(radius, pitch);
    let mut points = Vec::with_capacity(steps + 1);
    for i in 0..=steps {
        let angle = (i as f64 / steps as f64) * std::f64::consts::PI * 2.0;
        points.push((cx + angle.cos() * radius, cy + angle.sin() * radius));
    }
    points
}

pub(crate) fn center_spot(cx: f64, cy: f64, spot_radius: f64) -> Vec<(f64, f64)> {
    let d = spot_radius * 0.2;
    vec![(cx - d, cy), (cx + d, cy)]
}

/// Concentric circles for one round flash. Matches `generateCircleConcentricFill`.
pub(crate) fn fill_circle(cx: f64, cy: f64, radius: f64, pitch: f64, spot_radius: f64, margin: f64) -> FeatureFill {
    if radius <= 0.0 {
        return empty_feature();
    }
    let pitch = pitch.max(1e-6);
    let spot = spot_radius.max(pitch * 0.25);
    let center_path_radius = spot * 0.35;
    let usable = (radius - margin - spot).max(0.0);
    if usable * 2.0 <= spot * 1.8 {
        let mut chains = vec![circle_ring(cx, cy, spot.max(usable), pitch)];
        if usable > spot * 0.45 {
            chains.push(center_spot(cx, cy, spot));
        }
        let ring_count = chains.len() as u32;
        return FeatureFill { chains, ring_count };
    }

    let mut current_r = radius - margin;
    if radius >= spot * 2.5 {
        current_r -= spot;
    }
    let mut chains = Vec::new();
    let mut ring_count = 0u32;
    let mut last_placed = f64::NAN;
    for _ in 0..5000 {
        if current_r < center_path_radius {
            break;
        }
        chains.push(circle_ring(cx, cy, current_r, pitch));
        last_placed = current_r;
        ring_count += 1;
        current_r -= pitch;
    }
    if !last_placed.is_nan() && last_placed > center_path_radius * 1.05 {
        chains.push(circle_ring(cx, cy, center_path_radius, pitch));
        ring_count += 1;
    }
    chains.push(center_spot(cx, cy, spot));
    ring_count += 1;
    FeatureFill { chains, ring_count }
}

pub(crate) fn rect_ring(x: f64, y: f64, width: f64, height: f64) -> Vec<(f64, f64)> {
    let x2 = x + width;
    let y2 = y + height;
    vec![(x, y), (x2, y), (x2, y2), (x, y2), (x, y)]
}

pub(crate) fn rect_skeleton(
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
    spot_radius: f64,
) -> Vec<Vec<(f64, f64)>> {
    let width = right - left;
    let height = bottom - top;
    if width <= 0.0 || height <= 0.0 {
        return Vec::new();
    }
    if width.max(height) <= spot_radius * 0.45 {
        return Vec::new();
    }
    let cx = (left + right) / 2.0;
    let cy = (top + bottom) / 2.0;
    if height >= width * 1.2 {
        return vec![vec![(cx, top), (cx, bottom)]];
    }
    if width >= height * 1.2 {
        return vec![vec![(left, cy), (right, cy)]];
    }
    vec![
        vec![(left, cy), (right, cy)],
        vec![(cx, top), (cx, bottom)],
    ]
}

/// Axis-aligned rings for one rectangular flash. Matches `generateRectConcentricFill`.
pub(crate) fn fill_rect(
    x: f64,
    y: f64,
    x_size: f64,
    y_size: f64,
    pitch: f64,
    spot_radius: f64,
    margin: f64,
) -> FeatureFill {
    if x_size <= 0.0 || y_size <= 0.0 {
        return empty_feature();
    }
    let pitch = pitch.max(1e-6);
    let spot = spot_radius.max(pitch * 0.25);
    let center_min_dim = spot * 0.35 * 2.0;
    let min_dim = x_size.min(y_size);
    let mut left = x + margin;
    let mut top = y + margin;
    let mut right = x + x_size - margin;
    let mut bottom = y + y_size - margin;
    let mut width = right - left;
    let mut height = bottom - top;
    if width <= 0.0 || height <= 0.0 {
        return empty_feature();
    }
    if min_dim * 2.0 <= spot * 1.8 {
        return FeatureFill {
            chains: vec![rect_ring(left, top, width, height)],
            ring_count: 1,
        };
    }
    if min_dim >= spot * 2.5 {
        left += spot;
        top += spot;
        right -= spot;
        bottom -= spot;
        width = right - left;
        height = bottom - top;
    }
    let mut chains = Vec::new();
    let mut ring_count = 0u32;
    for _ in 0..5000 {
        if width.min(height) < center_min_dim {
            break;
        }
        chains.push(rect_ring(left, top, width, height));
        ring_count += 1;
        left += pitch;
        top += pitch;
        right -= pitch;
        bottom -= pitch;
        width = right - left;
        height = bottom - top;
    }
    if chains.is_empty() {
        chains.push(rect_ring(
            left,
            top,
            width.max(center_min_dim * 0.5),
            height.max(center_min_dim * 0.5),
        ));
        ring_count = 1;
    }
    let skeleton = rect_skeleton(left, top, right, bottom, spot);
    ring_count += skeleton.len() as u32;
    chains.extend(skeleton);
    FeatureFill { chains, ring_count }
}

/// `None` means the caller keeps the original polygon, the way a returned reference does.
pub(crate) fn simplify_pad_polygon(polygon: &[(f64, f64)], epsilon: f64) -> Option<Vec<(f64, f64)>> {
    if polygon.len() <= 3 || epsilon <= 0.0 {
        return None;
    }
    let last = polygon[polygon.len() - 1];
    let first = polygon[0];
    let is_closed = (last.0 - first.0).hypot(last.1 - first.1) < epsilon.max(1e-9);
    let mut open = if is_closed {
        polygon[..polygon.len() - 1].to_vec()
    } else {
        polygon.to_vec()
    };
    if open.len() <= 3 {
        return None;
    }
    open.push(open[0]);
    let mut simplified = rdp_open(&open, epsilon);
    if simplified.len() < 3 {
        return None;
    }
    if is_closed {
        let (fx, fy) = simplified[0];
        let (lx, ly) = simplified[simplified.len() - 1];
        if (fx - lx).hypot(fy - ly) > 1e-9 {
            simplified.push((fx, fy));
        }
    }
    Some(simplified)
}

pub(crate) fn has_concave(polygon: &[(f64, f64)]) -> bool {
    if polygon.len() < 4 {
        return false;
    }
    let n = polygon.len();
    let mut sign = 0i32;
    for i in 0..n {
        let (x0, y0) = polygon[i];
        let (x1, y1) = polygon[(i + 1) % n];
        let (x2, y2) = polygon[(i + 2) % n];
        let c = (x1 - x0) * (y2 - y1) - (y1 - y0) * (x2 - x1);
        if c.abs() < 1e-12 {
            continue;
        }
        let next = if c > 0.0 { 1 } else { -1 };
        if sign == 0 {
            sign = next;
        } else if next != sign {
            return true;
        }
    }
    false
}

pub(crate) fn offset_point_lists(paths: &[Vec<(f64, f64)>], delta: f64) -> Vec<Vec<(f64, f64)>> {
    let contours: Vec<Contour> = paths
        .iter()
        .filter(|path| path.len() >= 3)
        .map(|path| Contour { pts: path.clone() })
        .collect();
    offset_contours(&contours, delta)
        .into_iter()
        .map(|contour| contour.pts)
        .collect()
}

pub(crate) fn intersect_with_parent(path: &[(f64, f64)], parent: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    if path.len() < 3 || parent.len() < 3 {
        return Vec::new();
    }
    let (subject_coords, subject_lengths) = pack_contours(&[Contour { pts: path.to_vec() }]);
    let (clip_coords, clip_lengths) = pack_contours(&[Contour { pts: parent.to_vec() }]);
    let (coords, lengths) = intersect_paths(
        &subject_coords,
        &subject_lengths,
        &clip_coords,
        &clip_lengths,
    );
    decode_contours(&coords, &lengths)
        .into_iter()
        .map(|contour| contour.pts)
        .collect()
}

pub(crate) fn clip_paths_to_parent(
    paths: &[Vec<(f64, f64)>],
    parent: &[(f64, f64)],
    pitch: f64,
    allow_small: bool,
) -> Vec<Vec<(f64, f64)>> {
    if parent.len() < 3 {
        return paths
            .iter()
            .filter(|path| ring_is_significant(path, pitch, allow_small))
            .cloned()
            .collect();
    }
    let mut clipped = Vec::new();
    for path in paths {
        if path.len() < 3 || !ring_is_significant(path, pitch, allow_small) {
            continue;
        }
        for part in intersect_with_parent(path, parent) {
            if ring_is_significant(&part, pitch, allow_small) {
                clipped.push(part);
            }
        }
    }
    clipped
}

/// One polygon, inward rings. Matches `generateConcentricFill`, flattened to chains.
pub(crate) fn concentric_polygon(
    polygon: &[(f64, f64)],
    pitch: f64,
    margin: f64,
    spot_radius: f64,
    parent: &[(f64, f64)],
) -> FeatureFill {
    if polygon.len() < 3 {
        return empty_feature();
    }
    let pitch = pitch.max(1e-6);
    let spot = spot_radius.max(pitch * 0.25);
    let stop_min_dim = (spot * 1.5).max(pitch * 0.22);
    let mut current = vec![polygon.to_vec()];
    if margin > 0.0 {
        let shrunk = offset_point_lists(&current, -margin);
        if !shrunk.is_empty() {
            current = shrunk;
        }
    }
    let kerf = offset_point_lists(&current, -spot);
    if !kerf.is_empty()
        && kerf.iter().any(|path| ring_is_significant(path, pitch, true))
        && min_dimension(polygon) >= spot * 2.5
    {
        current = kerf;
    }

    let mut chains = Vec::new();
    let mut ring_count = 0u32;
    for ring in 0..5000 {
        let allow_small = ring == 0;
        let kept: Vec<Vec<(f64, f64)>> = current
            .iter()
            .filter(|path| ring_is_significant(path, pitch, allow_small))
            .cloned()
            .collect();
        let significant = clip_paths_to_parent(&kept, parent, pitch, allow_small);
        if significant.is_empty() {
            break;
        }
        let mut ring_chains = Vec::new();
        for path in &significant {
            let closed = close_ring(path);
            if closed.len() < 3 {
                continue;
            }
            ring_count += 1;
            ring_chains.push(closed);
        }
        if ring_chains.is_empty() {
            break;
        }
        chains.extend(ring_chains);
        let next = clip_paths_to_parent(
            &offset_point_lists(&significant, -pitch),
            parent,
            pitch,
            false,
        );
        if next.is_empty() {
            break;
        }
        let next_min = next
            .iter()
            .map(|path| min_dimension(path))
            .fold(f64::INFINITY, f64::min);
        if next_min < stop_min_dim {
            break;
        }
        current = next;
    }

    if chains.is_empty() && polygon.len() >= 3 {
        let fallback = clip_paths_to_parent(&[polygon.to_vec()], parent, pitch, true);
        let paths = if fallback.is_empty() {
            vec![polygon.to_vec()]
        } else {
            fallback
        };
        ring_count = paths.len() as u32;
        chains = paths.into_iter().map(|path| close_ring(&path)).collect();
    }
    FeatureFill { chains, ring_count }
}

pub(crate) fn fill_polygon_pad(
    region: &[(f64, f64)],
    pitch: f64,
    spot_radius: f64,
    margin: f64,
) -> FeatureFill {
    if region.len() < 3 {
        return empty_feature();
    }
    let pitch = pitch.max(1e-6);
    let (prepared, simplified) = if has_concave(region) {
        (region.to_vec(), false)
    } else {
        let epsilon = (pitch * 0.08).max(1e-6);
        match simplify_pad_polygon(region, epsilon) {
            Some(points) if points.len() >= 3 => (points, true),
            _ => (region.to_vec(), false),
        }
    };
    let min_dim = min_dimension(&prepared);
    let usable = (min_dim - spot_radius * 2.0).max(0.0);
    let expected = (usable / (pitch * 2.0)).floor() as u32 + 1;
    let mut filled = concentric_polygon(&prepared, pitch, margin, spot_radius, region);
    if simplified && filled.ring_count < expected {
        let retry = concentric_polygon(region, pitch, margin, spot_radius, region);
        if retry.ring_count > filled.ring_count {
            filled = retry;
        }
    }
    let drawable: Vec<Vec<(f64, f64)>> = filled
        .chains
        .into_iter()
        .filter(|chain| chain.len() >= 2)
        .collect();
    FeatureFill {
        chains: clip_chains(&drawable, region),
        ring_count: filled.ring_count,
    }
}

pub(crate) fn take_geom_paths(
    coords: &[f64],
    lengths: &[u32],
    cursor: &mut usize,
    length_index: &mut usize,
    count: usize,
) -> Vec<Vec<(f64, f64)>> {
    let mut paths = Vec::with_capacity(count);
    for _ in 0..count {
        if *length_index >= lengths.len() {
            paths.push(Vec::new());
            continue;
        }
        let vertices = lengths[*length_index] as usize;
        *length_index += 1;
        let next = *cursor + vertices * 2;
        if next > coords.len() {
            *cursor = coords.len();
            paths.push(Vec::new());
            continue;
        }
        let mut pts = Vec::with_capacity(vertices);
        for k in 0..vertices {
            pts.push((coords[*cursor + k * 2], coords[*cursor + k * 2 + 1]));
        }
        *cursor = next;
        paths.push(pts);
    }
    paths
}

pub(crate) fn scalar_at(scalars: &[f64], feature: usize, slot: usize) -> f64 {
    scalars.get(feature * 4 + slot).copied().unwrap_or(0.0)
}

/// Thin centerlines, circle flashes, rectangles, and polygon pads.
/// Kind 0 is a trace (width, closed flag, centerline, clip). Kind 1 is a circle.
/// Kind 2 is a rectangle. Kind 3 is a polygon pad.
pub(crate) fn fill_offset_features(
    kinds: &[u8],
    scalars: &[f64],
    geom_coords: &[f64],
    geom_lengths: &[u32],
    geom_counts: &[u32],
    pitch: f64,
    spot_radius: f64,
    margin: f64,
) -> Vec<FeatureFill> {
    let mut cursor = 0usize;
    let mut length_index = 0usize;
    let mut fills = Vec::with_capacity(kinds.len());
    for (index, &kind) in kinds.iter().enumerate() {
        let count = geom_counts.get(index).copied().unwrap_or(0) as usize;
        let paths = take_geom_paths(geom_coords, geom_lengths, &mut cursor, &mut length_index, count);
        let fill = match kind {
            0 => {
                let centerline = paths.first().map(Vec::as_slice).unwrap_or(&[]);
                let clip = paths.get(1).map(Vec::as_slice).unwrap_or(&[]);
                fill_thin_trace(
                    centerline,
                    scalar_at(scalars, index, 0),
                    scalar_at(scalars, index, 1) != 0.0,
                    clip,
                    pitch,
                    spot_radius,
                )
            }
            1 => fill_circle(
                scalar_at(scalars, index, 0),
                scalar_at(scalars, index, 1),
                scalar_at(scalars, index, 2),
                pitch,
                spot_radius,
                margin,
            ),
            2 => fill_rect(
                scalar_at(scalars, index, 0),
                scalar_at(scalars, index, 1),
                scalar_at(scalars, index, 2),
                scalar_at(scalars, index, 3),
                pitch,
                spot_radius,
                margin,
            ),
            3 => fill_polygon_pad(
                paths.first().map(Vec::as_slice).unwrap_or(&[]),
                pitch,
                spot_radius,
                margin,
            ),
            _ => empty_feature(),
        };
        fills.push(fill);
    }
    fills
}

pub(crate) struct FeatureFillBatch {
    pub(crate) chain_coords: Vec<f64>,
    pub(crate) chain_lengths: Vec<u32>,
    pub(crate) chain_counts: Vec<u32>,
    pub(crate) ring_counts: Vec<u32>,
}

pub(crate) fn pack_feature_fills(fills: &[FeatureFill]) -> FeatureFillBatch {
    let mut batch = FeatureFillBatch {
        chain_coords: Vec::new(),
        chain_lengths: Vec::new(),
        chain_counts: Vec::with_capacity(fills.len()),
        ring_counts: Vec::with_capacity(fills.len()),
    };
    for fill in fills {
        batch.chain_counts.push(fill.chains.len() as u32);
        batch.ring_counts.push(fill.ring_count);
        for chain in &fill.chains {
            batch.chain_lengths.push(chain.len() as u32);
            for (x, y) in chain {
                batch.chain_coords.push(*x);
                batch.chain_coords.push(*y);
            }
        }
    }
    batch
}

#[wasm_bindgen]
pub struct FeatureFillOut {
    chain_coords: Vec<f64>,
    chain_lengths: Vec<u32>,
    chain_counts: Vec<u32>,
    ring_counts: Vec<u32>,
}

#[wasm_bindgen]
impl FeatureFillOut {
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

    #[wasm_bindgen(js_name = takeRingCounts)]
    pub fn take_ring_counts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.ring_counts)
    }
}

/// Thin traces and standalone pads for one offset fill. Empty jobs stay aligned.
#[wasm_bindgen(js_name = fillOffsetFeatures)]
pub fn fill_offset_features_wasm(
    kinds: &[u8],
    scalars: &[f64],
    geom_coords: &[f64],
    geom_lengths: &[u32],
    geom_counts: &[u32],
    pitch: f64,
    spot_radius: f64,
    margin: f64,
) -> FeatureFillOut {
    let fills = fill_offset_features(
        kinds,
        scalars,
        geom_coords,
        geom_lengths,
        geom_counts,
        pitch,
        spot_radius,
        margin,
    );
    let batch = pack_feature_fills(&fills);
    FeatureFillOut {
        chain_coords: batch.chain_coords,
        chain_lengths: batch.chain_lengths,
        chain_counts: batch.chain_counts,
        ring_counts: batch.ring_counts,
    }
}

