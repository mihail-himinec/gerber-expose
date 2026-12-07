//! Board kernel unit tests.

use super::flatten::*;
use super::geom::*;
use super::hatch::*;
use super::feature_fill::*;
use super::offset_rings::*;
use super::pours::*;
use super::topology::*;

    
    fn square() -> Island {
        Island {
            contours: vec![Contour {
                pts: vec![(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)],
            }],
            even_odd: false,
            stroke_footprint: false,
        }
    }

    #[test]
    fn hatch_of_a_square_is_ten_scanlines_plus_outline() {
        let output = plan_hatch(&[square()], 1.0, 0.0, 0.0, false);
        let hatch = output.mesh_segments.len() / 4;
        assert_eq!(hatch, 10, "scanlines");
        assert_eq!(output.ring_count, 1);
        assert_eq!(output.trace_regions, 1);
        assert_eq!(output.chain_lengths.len(), 11);
        // First scanline runs left to right along y = 0.
        assert!((output.mesh_segments[0] - 0.0).abs() < 1e-6);
        assert!((output.mesh_segments[1] - 0.0).abs() < 1e-6);
        assert!((output.mesh_segments[2] - 10.0).abs() < 1e-6);
        // Second row is reversed.
        assert!(output.mesh_segments[4] > output.mesh_segments[6]);
    }

    #[test]
    fn kerf_inset_shortens_the_scanlines() {
        let output = plan_hatch(&[square()], 1.0, 0.0, 1.0, false);
        let length = output.mesh_segments[2] - output.mesh_segments[0];
        assert!(
            length.abs() < 8.2 && length.abs() > 7.5,
            "length {length}"
        );
    }

    #[test]
    fn silk_stroke_keeps_the_outline_and_skips_hatch() {
        let mut island = square();
        island.stroke_footprint = true;
        let output = plan_hatch(&[island], 1.0, 0.0, 0.5, true);
        assert!(output.mesh_segments.is_empty());
        assert_eq!(output.ring_count, 1);
        assert_eq!(output.trace_regions, 1);
    }

    fn polygon_area_flat(coords: &[f64], lengths: &[u32]) -> f64 {
        let mut total = 0.0;
        let mut cursor = 0usize;
        for &len in lengths {
            let n = len as usize;
            let mut sum = 0.0;
            for i in 0..n {
                let x1 = coords[cursor + i * 2];
                let y1 = coords[cursor + i * 2 + 1];
                let j = (i + 1) % n;
                let x2 = coords[cursor + j * 2];
                let y2 = coords[cursor + j * 2 + 1];
                sum += x1 * y2 - x2 * y1;
            }
            total += sum.abs() / 2.0;
            cursor += n * 2;
        }
        total
    }

    #[test]
    fn open_stroke_becomes_one_trace_island() {
        let build = buffer_trace_islands(&[0.0, 0.0, 10.0, 0.0], &[2], 1.0, &[0]);
        assert_eq!(build.island_counts, vec![1]);
        assert_eq!(build.even_odd, vec![0]);
        let area = polygon_area_flat(&build.coords, &build.lengths);
        let expected = 20.0 + std::f64::consts::PI;
        assert!((area - expected).abs() < 0.8, "area {area}");
    }

    #[test]
    fn closed_strokes_group_into_one_even_odd_island() {
        let mut coords = vec![0.0, 0.0, 4.0, 0.0, 4.0, 4.0, 0.0, 0.0];
        coords.extend([10.0, 0.0, 14.0, 0.0, 14.0, 4.0, 10.0, 0.0]);
        let build = buffer_trace_islands(&coords, &[4, 4], 0.2, &[1, 1]);
        assert_eq!(build.island_counts.len(), 1);
        assert_eq!(build.even_odd, vec![1]);
        assert!(build.island_counts[0] >= 2);
    }

    #[test]
    fn footprint_unions_overlapping_squares() {
        let coords = vec![
            0.0, 0.0, 10.0, 0.0, 10.0, 10.0, 0.0, 10.0, 5.0, 5.0, 15.0, 5.0, 15.0, 15.0, 5.0,
            15.0,
        ];
        let (out_coords, out_lengths) = resolve_island_unions(&coords, &[4, 4], &[2], &[0]);
        let area = polygon_area_flat(&out_coords, &out_lengths);
        assert!((area - 175.0).abs() < 0.05, "area {area}");
    }

    fn square_pts(x: f64, y: f64, size: f64) -> Vec<f64> {
        vec![
            x,
            y,
            x + size,
            y,
            x + size,
            y + size,
            x,
            y + size,
        ]
    }

    #[test]
    fn layer_keeps_graphic_order_and_does_not_merge_strokes() {
        let mut coords = vec![0.0, 0.0, 10.0, 0.0];
        coords.extend(square_pts(0.0, 2.0, 4.0));
        coords.extend([20.0, 0.0, 30.0, 0.0]);
        // stroke, fill pad, stroke
        let build = flatten_layer_items(
            &coords,
            &[2, 4, 2],
            &[0, 1, 0],
            &[1, 1, 1],
            &[1.0, 0.0, 0.5],
            &[0, 0],
            &[0, 0, 0],
            &[0, 2, 0],
        );
        assert_eq!(build.island_counts.len(), 3);
        assert_eq!(build.sources, vec![0, 2, 0]);
        assert_eq!(build.even_odd, vec![0, 0, 0]);
        let first = polygon_area_flat(&build.coords, &build.lengths[..1]);
        let capsule = 20.0 + std::f64::consts::PI;
        assert!((first - capsule).abs() < 0.8, "first {first}");
    }

    #[test]
    fn closed_strokes_stay_inside_their_graphic() {
        let mut coords = vec![0.0, 0.0, 4.0, 0.0, 4.0, 4.0, 0.0, 0.0];
        coords.extend([20.0, 0.0, 24.0, 0.0, 24.0, 4.0, 20.0, 0.0]);
        let build = flatten_layer_items(
            &coords,
            &[4, 4],
            &[0, 0],
            &[1, 1],
            &[0.2, 0.2],
            &[1, 1],
            &[0, 0],
            &[0, 0],
        );
        assert_eq!(build.island_counts.len(), 2, "graphics must not merge");
        assert_eq!(build.sources, vec![0, 0]);
    }

    #[test]
    fn polarity_pour_precedes_the_stroke() {
        let mut coords = square_pts(0.0, 0.0, 10.0);
        coords.extend(square_pts(3.0, 3.0, 4.0));
        coords.extend([0.0, 20.0, 8.0, 20.0]);
        let build = flatten_layer_items(
            &coords,
            &[4, 4, 2],
            &[2, 3, 0],
            &[1, 1, 1],
            &[0.0, 0.0, 1.0],
            &[0],
            &[0, 0, 0],
            &[1, 1, 0],
        );
        assert_eq!(build.sources, vec![SOURCE_POUR, SOURCE_TRACE]);
        assert_eq!(build.island_counts[0], 2, "outer and hole");
        assert_eq!(build.even_odd[0], 1);
    }

    #[test]
    fn offset_rings_inset_a_square_and_keep_islands_apart() {
        let mut coords = square_pts(0.0, 0.0, 10.0);
        coords.extend(square_pts(20.0, 0.0, 3.0));
        let build = offset_islands(&coords, &[4, 4], &[1, 1], 1.0, 0.0, 0.2);
        assert_eq!(build.ring_counts.len(), 2);
        assert!(build.ring_counts[0] >= 4, "wide square rings {}", build.ring_counts[0]);
        assert!(
            build.ring_counts[0] > build.ring_counts[1],
            "wide {} vs narrow {}",
            build.ring_counts[0],
            build.ring_counts[1]
        );
        let first_len = build.ring_lengths[0] as usize;
        let mut min_x = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        for i in 0..first_len {
            let x = build.ring_coords[i * 2];
            min_x = min_x.min(x);
            max_x = max_x.max(x);
        }
        assert!(min_x > 0.05 && max_x < 9.95, "first ring {min_x}..{max_x}");
    }

    #[test]
    fn corridor_of_an_open_stroke_is_a_capsule() {
        let build = buffer_corridor_chains(&[0.0, 0.0, 10.0, 0.0], &[2], &[1.0], &[0]);
        assert_eq!(build.counts, vec![1]);
        let area = polygon_area_flat(&build.coords, &build.lengths);
        let expected = 20.0 + std::f64::consts::PI;
        assert!((area - expected).abs() < 0.8, "area {area}");
    }

    #[test]
    fn overlapping_footprints_become_one_component() {
        let mut coords = square_pts(0.0, 0.0, 10.0);
        coords.extend(square_pts(5.0, 5.0, 10.0));
        let build = connect_footprint_items(&coords, &[4, 4], &[1, 1], 0.0, 0.0);
        assert_eq!(build.item_counts, vec![2]);
        assert_eq!(build.item_indices, vec![0, 1]);
        let area = polygon_area_flat(&build.coords, &build.lengths);
        assert!((area - 175.0).abs() < 0.05, "area {area}");
    }

    #[test]
    fn separate_footprints_stay_separate() {
        let mut coords = square_pts(0.0, 0.0, 10.0);
        coords.extend(square_pts(30.0, 0.0, 10.0));
        let build = connect_footprint_items(&coords, &[4, 4], &[1, 1], 0.0, 0.0);
        assert_eq!(build.item_counts, vec![1, 1]);
        assert_eq!(build.item_indices, vec![0, 1]);
        assert_eq!(build.contour_counts, vec![1, 1]);
    }

    #[test]
    fn isolation_passes_grow_outward() {
        let (coords, lengths) = isolation_pass_rings(&square_pts(0.0, 0.0, 10.0), &[4], 1.0, 1.0, 2);
        assert_eq!(lengths.len(), 2, "one ring per pass");
        let mut max_first = f64::NEG_INFINITY;
        let n = lengths[0] as usize;
        for i in 0..n {
            max_first = max_first.max(coords[i * 2]);
        }
        let mut max_second = f64::NEG_INFINITY;
        let start = n;
        for i in 0..lengths[1] as usize {
            max_second = max_second.max(coords[(start + i) * 2]);
        }
        assert!(max_first > 10.5 && max_first < 11.5, "first {max_first}");
        assert!(max_second > max_first + 0.5, "second {max_second}");
    }

    #[test]
    fn pour_outline_insets_a_square_and_keeps_a_thin_sliver() {
        let wide = prepare_pour_islands(&square_pts(0.0, 0.0, 10.0), &[4], &[1], &[1], 1.0);
        assert_eq!(wide.resolved_counts, vec![1]);
        assert!(wide.outline_counts[0] >= 1);
        let n = wide.outline_lengths[0] as usize;
        let mut max_x = f64::NEG_INFINITY;
        for i in 0..n {
            max_x = max_x.max(wide.outline_coords[i * 2]);
        }
        assert!(max_x < 9.5, "inset outline {max_x}");

        let rect = vec![0.0, 0.0, 4.0, 0.0, 4.0, 0.2, 0.0, 0.2];
        let thin = prepare_pour_islands(&rect, &[4], &[1], &[1], 1.0);
        assert_eq!(thin.outline_counts, vec![1]);
        let mut min_y = f64::INFINITY;
        let mut max_y = f64::NEG_INFINITY;
        let tn = thin.outline_lengths[0] as usize;
        for i in 0..tn {
            let y = thin.outline_coords[i * 2 + 1];
            min_y = min_y.min(y);
            max_y = max_y.max(y);
        }
        assert!(max_y - min_y < 0.5, "thin span {}", max_y - min_y);
    }

    #[test]
    fn centerline_offset_grows_a_closed_square_and_keeps_a_zero_delta() {
        let (coords, lengths) =
            offset_centerline_passes(&square_pts(0.0, 0.0, 10.0), &[4], &[1.0], &[1]);
        assert_eq!(lengths.len(), 1);
        let mut max_x = f64::NEG_INFINITY;
        for i in 0..lengths[0] as usize {
            max_x = max_x.max(coords[i * 2]);
        }
        assert!(max_x > 10.5 && max_x < 11.5, "grown {max_x}");

        let raw = vec![0.00001, 0.0, 10.0, 0.0, 10.0, 10.0];
        let (copied, copied_lengths) = offset_centerline_passes(&raw, &[3], &[0.0], &[1]);
        assert_eq!(copied_lengths, vec![3]);
        assert!(
            (copied[0] - 0.00001).abs() < 1e-12,
            "zero delta must not snap to the integer grid"
        );
    }

    #[test]
    fn open_offset_picks_the_left_side_when_delta_is_positive() {
        let centerline = [(0.0, 0.0), (10.0, 0.0)];
        let left = vec![(5.0, 1.0), (6.0, 1.0)];
        let right = vec![(5.0, -1.0), (6.0, -1.0)];
        let chosen = pick_offset_side(&centerline, &[right.clone(), left.clone()], 1.0);
        assert!((chosen[0].1 - 1.0).abs() < 1e-9);
        let other = pick_offset_side(&centerline, &[left, right], -1.0);
        assert!((other[0].1 + 1.0).abs() < 1e-9);
    }

    #[test]
    fn drill_order_starts_at_the_first_hit_and_keeps_ties() {
        let order = drill_visit_order(
            &[0.0, 10.0, 1.0],
            &[0.0, 0.0, 0.0],
            &[0.4, 0.4, 0.4],
            &[f64::NAN, f64::NAN, f64::NAN],
            &[f64::NAN, f64::NAN, f64::NAN],
        );
        assert_eq!(order, vec![0, 2, 1]);

        let ties = drill_visit_order(
            &[0.0, 1.0, 1.0],
            &[0.0, 1.0, -1.0],
            &[0.4, 0.4, 0.4],
            &[f64::NAN, f64::NAN, f64::NAN],
            &[f64::NAN, f64::NAN, f64::NAN],
        );
        assert_eq!(ties, vec![0, 1, 2]);

        let slots = drill_visit_order(
            &[0.0, 5.0, 100.0],
            &[0.0, 1.0, 0.0],
            &[0.5, 0.4, 0.4],
            &[10.0, f64::NAN, f64::NAN],
            &[0.0, f64::NAN, f64::NAN],
        );
        assert_eq!(slots, vec![0, 1, 2], "slot center is the midpoint");
    }

    #[test]
    fn each_closed_offset_grows_its_own_ring_and_keeps_a_vanished_inset() {
        let mut coords = square_pts(0.0, 0.0, 10.0);
        coords.extend(square_pts(30.0, 0.0, 4.0));
        let (grown, lengths) = offset_each_closed(&coords, &[4, 4], 1.0);
        assert_eq!(lengths.len(), 2);
        let mut max_first = f64::NEG_INFINITY;
        for i in 0..lengths[0] as usize {
            max_first = max_first.max(grown[i * 2]);
        }
        assert!(max_first > 10.5 && max_first < 11.5, "first {max_first}");
        let start = lengths[0] as usize;
        let mut max_second = f64::NEG_INFINITY;
        for i in 0..lengths[1] as usize {
            max_second = max_second.max(grown[(start + i) * 2]);
        }
        assert!(max_second > 33.5 && max_second < 35.5, "second {max_second}");

        let thin = vec![0.0, 0.0, 4.0, 0.0, 4.0, 0.2, 0.0, 0.2];
        let (kept, kept_lengths) = offset_each_closed(&thin, &[4], -1.0);
        assert_eq!(kept_lengths, vec![4]);
        assert!((kept[0] - 0.0).abs() < 1e-9 && (kept[1] - 0.0).abs() < 1e-9);
    }

    #[test]
    fn serpentine_hatch_travels_between_rows_and_bridges_a_narrow_gap() {
        let rect = vec![0.0, 0.0, 10.0, 0.0, 10.0, 2.0, 0.0, 2.0];
        let rows = serpentine_hatch_islands(&rect, &[4], &[1], &[0], &[0.0], 1.0, 0.5);
        assert_eq!(rows.chain_counts, vec![2]);
        assert_eq!(rows.chain_lengths, vec![2, 2]);
        assert!((rows.chain_coords[0] - 0.0).abs() < 1e-9);
        assert!((rows.chain_coords[1] - 0.0).abs() < 1e-9);
        assert!((rows.chain_coords[2] - 10.0).abs() < 1e-9);
        // Second row stays left-to-right. The odd-row reversal does not survive clustering.
        assert!((rows.chain_coords[4] - 0.0).abs() < 1e-9);
        assert!((rows.chain_coords[5] - 1.0).abs() < 1e-9);
        assert_eq!(rows.travel_counts, vec![1]);
        assert!((rows.travel_coords[0] - 10.0).abs() < 1e-9);
        assert!((rows.travel_coords[1] - 0.0).abs() < 1e-9);
        assert!((rows.travel_coords[2] - 0.0).abs() < 1e-9);
        assert!((rows.travel_coords[3] - 1.0).abs() < 1e-9);

        let mut holed = vec![0.0, 0.0, 10.0, 0.0, 10.0, 2.0, 0.0, 2.0];
        holed.extend([3.0, -1.0, 7.0, -1.0, 7.0, 3.0, 3.0, 3.0]);
        let split = serpentine_hatch_islands(&holed, &[4, 4], &[2], &[1], &[0.0], 1.0, 0.5);
        let y0 = chains_at_y(&split, 0.0);
        assert_eq!(y0.len(), 2, "a wide hole stays two chains");
        assert!((y0[0][0].0 - 0.0).abs() < 1e-6 && (y0[0][1].0 - 3.0).abs() < 1e-6);
        assert!((y0[1][0].0 - 7.0).abs() < 1e-6 && (y0[1][1].0 - 10.0).abs() < 1e-6);

        let bridged = serpentine_hatch_islands(&holed, &[4, 4], &[2], &[1], &[0.0], 1.0, 5.0);
        let bridged_y0 = chains_at_y(&bridged, 0.0);
        assert_eq!(bridged_y0.len(), 1);
        assert_eq!(bridged_y0[0].len(), 3);
        assert!((bridged_y0[0][1].0 - 3.0).abs() < 1e-6);
        assert!((bridged_y0[0][2].0 - 10.0).abs() < 1e-6);
    }

    fn chains_at_y(batch: &SerpentineBatch, y: f64) -> Vec<Vec<(f64, f64)>> {
        let mut found = Vec::new();
        let mut cursor = 0usize;
        for &len in &batch.chain_lengths {
            let n = len as usize;
            let y0 = batch.chain_coords[cursor + 1];
            if (y0 - y).abs() < 1e-6 {
                let mut points = Vec::new();
                for k in 0..n {
                    points.push((
                        batch.chain_coords[cursor + k * 2],
                        batch.chain_coords[cursor + k * 2 + 1],
                    ));
                }
                found.push(points);
            }
            cursor += n * 2;
        }
        found
    }

    #[test]
    fn group_order_starts_at_the_first_island_and_keeps_a_tie() {
        let coords = vec![
            0.0, 0.0, 1.0, 0.0, 10.0, 0.0, 11.0, 0.0, 0.0, 5.0, 1.0, 5.0,
        ];
        let (chains, travel) = order_component_groups(&coords, &[2, 2, 2], &[1, 1, 1], &[0, 1, 2]);
        assert_eq!(chains.len(), 3);
        assert_eq!(chains[0].kind, 0);
        assert_eq!(chains[1].kind, 2);
        assert!((chains[1].pts[0].1 - 5.0).abs() < 1e-9);
        assert_eq!(chains[2].kind, 1);
        assert_eq!(travel.len(), 2);
        assert!((travel[0].x2 - 0.0).abs() < 1e-9 && (travel[0].y2 - 5.0).abs() < 1e-9);

        let tie_coords = vec![0.0, 0.0, 0.0, 0.0, 3.0, 4.0, 4.0, 4.0, 0.0, 5.0, 0.0, 6.0];
        let (tied, _) = order_component_groups(&tie_coords, &[2, 2, 2], &[1, 1, 1], &[0, 1, 2]);
        assert_eq!(
            tied.iter().map(|chain| chain.kind).collect::<Vec<_>>(),
            vec![0, 1, 2]
        );

        let lone = vec![5.0, 5.0, 0.0, 0.0, 1.0, 0.0];
        let (kept, no_travel) = order_component_groups(&lone, &[1, 2], &[2], &[2, 0]);
        assert!(no_travel.is_empty());
        assert_eq!(kept.len(), 2);
        assert_eq!(kept[0].pts.len(), 1);
        assert_eq!(kept[0].kind, 2);
    }

    fn feature_chain(fill: &FeatureFill, index: usize) -> &[(f64, f64)] {
        fill.chains[index].as_slice()
    }

    #[test]
    fn thin_trace_is_resampled_and_clipped_and_pads_keep_their_rings() {
        let mut coords = vec![-2.0, 0.0, 2.0, 0.0];
        coords.extend([-0.1, -1.0, 3.0, -1.0, 3.0, 1.0, -0.1, 1.0]);
        let traces = fill_offset_features(
            &[0],
            &[0.5, 0.0, 0.0, 0.0],
            &coords,
            &[2, 4],
            &[2],
            0.5,
            0.05,
            0.0,
        );
        assert_eq!(traces.len(), 1);
        assert_eq!(traces[0].chains.len(), 1);
        let line = feature_chain(&traces[0], 0);
        assert_eq!(line.len(), 9);
        assert!((line[0].0 - 0.0).abs() < 1e-12 && line[0].1.abs() < 1e-12);
        assert!((line[8].0 - 2.0).abs() < 1e-12 && line[8].1.abs() < 1e-12);

        let circle = fill_offset_features(&[1], &[1.0, 2.0, 0.04, 0.0], &[], &[], &[0], 1.0, 0.05, 0.0);
        assert_eq!(circle[0].ring_count, 1);
        assert_eq!(circle[0].chains.len(), 1);
        assert_eq!(circle[0].chains[0].len(), 25);
        let start = circle[0].chains[0][0];
        assert!((start.0 - 1.25).abs() < 1e-12, "cx + spot, got {}", start.0);
        assert!((start.1 - 2.0).abs() < 1e-12);

        let rect = fill_offset_features(
            &[2],
            &[0.0, 0.0, 2.0, 0.875],
            &[],
            &[],
            &[0],
            0.125,
            0.25,
            0.0,
        );
        assert_eq!(rect[0].ring_count, 2);
        assert_eq!(rect[0].chains.len(), 2);
        let outer = &rect[0].chains[0];
        assert!((outer[0].0 - 0.25).abs() < 1e-12 && (outer[0].1 - 0.25).abs() < 1e-12);
        let spine = &rect[0].chains[1];
        assert_eq!(spine.len(), 2);
        assert!((spine[0].0 - 0.375).abs() < 1e-12);
        assert!((spine[0].1 - 0.4375).abs() < 1e-12);
        assert!((spine[1].0 - 1.625).abs() < 1e-12);

        let square = vec![0.0, 0.0, 4.0, 0.0, 4.0, 4.0, 0.0, 4.0];
        let polygon = fill_offset_features(&[3], &[0.0, 0.0, 0.0, 0.0], &square, &[4], &[1], 0.5, 0.1, 0.0);
        assert!(polygon[0].ring_count >= 1);
        assert!(!polygon[0].chains.is_empty());
        let ring = &polygon[0].chains[0];
        assert!(ring.len() >= 4);
        assert!((ring[0].0 - ring[ring.len() - 1].0).abs() < 1e-9);
    }

    #[test]
    fn trace_merge_restarts_so_an_earlier_stroke_can_meet_the_new_end() {
        let coords = vec![
            2.0, 0.0, 3.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 2.0, 0.0,
        ];
        let merged = merge_connected_traces(
            decode_strokes(&coords, &[2, 2, 2], &[0.2, 0.2, 0.2], &[0, 0, 0]),
            0.01,
        );
        assert_eq!(merged.len(), 1);
        assert_eq!(
            merged[0].pts,
            vec![(0.0, 0.0), (1.0, 0.0), (2.0, 0.0), (3.0, 0.0)]
        );

        let split = merge_connected_traces(
            decode_strokes(
                &[0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 2.0, 0.0],
                &[2, 2],
                &[0.2, 0.3],
                &[0, 0],
            ),
            0.01,
        );
        assert_eq!(split.len(), 2);
        assert!((split[0].width - 0.2).abs() < 1e-12);
        assert!((split[1].width - 0.3).abs() < 1e-12);

        let reversed = merge_connected_traces(
            decode_strokes(
                &[0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 1.0, 0.0],
                &[2, 2],
                &[0.2, 0.2],
                &[0, 0],
            ),
            0.01,
        );
        assert_eq!(reversed.len(), 1);
        assert_eq!(reversed[0].pts, vec![(0.0, 0.0), (1.0, 0.0), (2.0, 0.0)]);

        let gap = merge_connected_traces(
            decode_strokes(
                &[0.0, 0.0, 1.0, 0.0, 1.005, 0.0, 2.0, 0.0],
                &[2, 2],
                &[0.2, 0.2],
                &[0, 0],
            ),
            0.01,
        );
        assert_eq!(gap[0].pts.len(), 4);
        assert!((gap[0].pts[2].0 - 1.005).abs() < 1e-12);

        let closed = merge_connected_traces(
            decode_strokes(
                &[0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 1.0, 0.0, 2.0, 0.0],
                &[3, 2],
                &[0.2, 0.2],
                &[1, 0],
            ),
            0.01,
        );
        assert_eq!(closed.len(), 2);
        assert!(closed[0].closed);
        assert_eq!(closed[0].pts.len(), 3);
    }

    #[test]
    fn corridor_clip_drops_the_part_that_leaves_the_polygon() {
        let square = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0)];
        assert!(js_point_inside((5.0, 5.0), &square));
        assert!(!js_point_inside((15.0, 5.0), &square));

        let clipped = clip_chains(&[vec![(1.0, 1.0), (2.0, 1.0), (12.0, 1.0)]], &square);
        assert_eq!(clipped, vec![vec![(1.0, 1.0), (2.0, 1.0)]]);
        assert!(clip_chains(&[vec![(12.0, 1.0), (13.0, 1.0)]], &square).is_empty());
    }
