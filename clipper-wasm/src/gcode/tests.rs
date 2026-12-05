//! G-code kernel unit tests.

use super::exposure::exposure_program;
use super::frame::frame_program;
use super::laser_drill::laser_drill_program;
use super::mill::{mill_drill_program, mill_outline_program};

        #[test]
    fn exposure_program_matches_grbl_modal_feed_and_skips_a_short_chain() {
        let coords = vec![
            0.0, 0.0, 1.0, 0.0, 1.0, 2.0, 5.0, 5.0, 10.0, 0.0, 10.0, 1.0,
        ];
        let job = exposure_program(
            &coords,
            &[3, 1, 2],
            0,
            false,
            1000.0,
            800.0,
            3000.0,
            8000.0,
            false,
            0.0,
            0.0,
            false,
            0.0,
            0.0,
            "G21\nG90\nG94",
            3,
        );
        assert_eq!(
            job.gcode,
            "\
G21
G90
G94
M3 S0
G0 X0.000 Y0.000 F8000
M3 S800
G1 X1.000 Y0.000 F3000
G1 X1.000 Y2.000
M3 S0
G0 X10.000 Y0.000 F8000
M3 S800
G1 X10.000 Y1.000 F3000
M3 S0
M5
G0 X0.000 Y0.000"
        );
        assert_eq!(job.line_count, 15);
        assert_eq!(job.segment_count, 3);
        assert_eq!(job.chain_count, 2);
        assert_eq!(job.min_x, 0.0);
        assert_eq!(job.max_x, 10.0);
        assert_eq!(job.max_y, 2.0);
        assert_eq!(job.anchor_x, 0.0);
        assert_eq!(job.place_x, 0.0);
    }

    #[test]
    fn exposure_program_shifts_to_an_absolute_outline_and_keeps_a_rounded_minus() {
        let job = exposure_program(
            &[0.0, 0.0, 1.0, 0.0],
            &[2],
            0,
            true,
            1000.0,
            800.0,
            1000.0,
            1000.0,
            true,
            5.0,
            6.0,
            true,
            -1.0,
            -2.0,
            "",
            0,
        );
        assert_eq!(
            job.gcode,
            "\
M4 S0
G0 X6.000 Y8.000 F1000
M4 S800
G1 X7.000 Y8.000
M4 S0
M5
G0 X5.000 Y6.000"
        );
        assert!((job.anchor_x + 1.0).abs() < 1e-12);
        assert!((job.anchor_y + 2.0).abs() < 1e-12);
        assert_eq!(job.place_x, 5.0);
        assert_eq!(job.place_y, 6.0);
        assert!((job.min_x - 6.0).abs() < 1e-12);
        assert!((job.min_y - 8.0).abs() < 1e-12);
        assert!((job.max_x - 7.0).abs() < 1e-12);

        let rounded = exposure_program(
            &[0.0, -0.0004, 1.0, 0.0],
            &[2],
            0,
            false,
            3.0,
            1.0,
            1000.0,
            1000.0,
            false,
            0.0,
            0.0,
            true,
            0.0,
            0.0,
            "",
            0,
        );
        assert!(
            rounded.gcode.contains("G0 X0.000 Y-0.000 F1000\nM3 S1\n"),
            "{}",
            rounded.gcode
        );
    }

    #[test]
    fn exposure_program_uses_klipper_pin_and_rounds_spindle_like_js() {
        let job = exposure_program(
            &[0.0, 0.0, 1.0, 0.0],
            &[2],
            1,
            false,
            3.0,
            1.0,
            3000.5,
            8000.0,
            false,
            0.0,
            0.0,
            false,
            0.0,
            0.0,
            "G21",
            1,
        );
        assert_eq!(
            job.gcode,
            "\
G21
SET_PIN PIN=laser VALUE=0.000
G0 X0.000 Y0.000 F8000
SET_PIN PIN=laser VALUE=0.333
G1 X1.000 Y0.000 F3000.5
SET_PIN PIN=laser VALUE=0.000
SET_PIN PIN=laser VALUE=0.000
G0 X0.000 Y0.000"
        );
        assert_eq!(job.line_count, 8);
        assert_eq!(job.segment_count, 1);
    }

    #[test]
    fn mill_outline_pecks_and_pins_the_toolpath_in_current_mode() {
        let job = mill_outline_program(
            &[0.0, 0.0, 10.0, 0.0, 10.0, 4.0, 1.0, 1.0, -0.0004, 2.0, 3.0, 2.0],
            &[3, 1, 2],
            2.0,
            1.2,
            0.5,
            120.4,
            1199.6,
            11999.5,
            false,
            0.0,
            0.0,
            false,
            0.0,
            0.0,
            "G21\nG90",
            2,
        );
        assert_eq!(
            job.gcode,
            "\
G21
G90
M3 S12000
G0 Z2.000
G0 X0.000 Y0.000
G1 Z-0.500 F120
G1 X10.000 Y0.000 F1200
G1 X10.000 Y4.000 F1200
G0 Z2.000
G0 X0.000 Y2.000
G1 Z-0.500 F120
G1 X3.000 Y2.000 F1200
G0 Z2.000
G0 X0.000 Y0.000
G1 Z-1.000 F120
G1 X10.000 Y0.000 F1200
G1 X10.000 Y4.000 F1200
G0 Z2.000
G0 X0.000 Y2.000
G1 Z-1.000 F120
G1 X3.000 Y2.000 F1200
G0 Z2.000
G0 X0.000 Y0.000
G1 Z-1.200 F120
G1 X10.000 Y0.000 F1200
G1 X10.000 Y4.000 F1200
G0 Z2.000
G0 X0.000 Y2.000
G1 Z-1.200 F120
G1 X3.000 Y2.000 F1200
G0 Z2.000
M5
G0 Z2.000
G0 X0.000 Y0.000"
        );
        assert_eq!(job.line_count, 34);
        assert_eq!(job.segment_count, 3);
        assert_eq!(job.chain_count, 2);
        assert!((job.min_x - 0.0).abs() < 1e-12);
        assert!((job.max_x - 10.0004).abs() < 1e-9);
        assert!((job.max_y - 4.0).abs() < 1e-12);
        assert!((job.anchor_x + 0.0004).abs() < 1e-12);
        assert_eq!(job.place_x, 0.0);
        assert_eq!(job.place_y, 0.0);
    }

    #[test]
    fn mill_outline_absolute_uses_the_artwork_corner() {
        let job = mill_outline_program(
            &[2.0, 3.0, 6.0, 3.0, 6.0, 8.0],
            &[3],
            1.0,
            0.4,
            2.0,
            100.0,
            800.0,
            10000.0,
            true,
            5.0,
            7.0,
            true,
            -1.0,
            -2.0,
            "",
            0,
        );
        assert_eq!(
            job.gcode,
            "\
M3 S10000
G0 Z1.000
G0 X8.000 Y12.000
G1 Z-0.400 F100
G1 X12.000 Y12.000 F800
G1 X12.000 Y17.000 F800
G0 Z1.000
M5
G0 Z1.000
G0 X5.000 Y7.000"
        );
        assert_eq!(job.line_count, 10);
        assert_eq!(job.segment_count, 2);
        assert_eq!(job.chain_count, 1);
        assert!((job.anchor_x + 1.0).abs() < 1e-12);
        assert!((job.anchor_y + 2.0).abs() < 1e-12);
        assert_eq!(job.place_x, 5.0);
        assert_eq!(job.place_y, 7.0);
        assert!((job.min_x - 8.0).abs() < 1e-12);
        assert!((job.max_y - 17.0).abs() < 1e-12);
    }

    #[test]
    fn mill_drill_pecks_a_fit_hole_helixes_a_wide_one_and_slots() {
        let job = mill_drill_program(
            &[
                0.0, 0.0, 0.3, 0.0, 0.0, 4.0, 1.0, 1.2, 0.0, 0.0, 8.0, 2.0, 0.4, 11.0, 2.0, 1.0,
                1.0, 0.4, 1.01, 1.0,
            ],
            &[0, 0, 1, 1],
            2.0,
            0.5,
            0.2,
            80.2,
            0.8,
            9000.0,
            true,
            1.0,
            2.0,
            true,
            -1.0,
            0.0,
            "G21",
            1,
        );
        let reference = include_str!("../mill_drill_ref.txt");
        assert_eq!(job.gcode, reference.trim_end_matches('\n'));
        assert_eq!(job.line_count, 233);
        assert_eq!(job.segment_count, 4);
        assert_eq!(job.chain_count, 4);
        assert!((job.min_x - 1.7).abs() < 1e-12);
        assert!((job.min_y - 1.7).abs() < 1e-12);
        assert!((job.max_x - 13.4).abs() < 1e-12);
        assert!((job.max_y - 4.4).abs() < 1e-12);
        assert!((job.anchor_x + 1.0).abs() < 1e-12);
        assert_eq!(job.anchor_y, 0.0);
        assert_eq!(job.place_x, 1.0);
        assert_eq!(job.place_y, 2.0);
    }

    #[test]
    fn laser_drill_dwells_circles_and_slots_like_js() {
        let job = laser_drill_program(
            &[
                0.0, 0.0, 0.04, 0.0, 0.0, 5.0, 1.0, 0.5, 0.0, 0.0, 8.0, 2.0, 0.2, 11.0, 2.0, 1.0,
                3.0, 0.2, 1.01, 3.0,
            ],
            &[0, 0, 1, 1],
            0,
            false,
            3.0,
            1.0,
            3000.5,
            8000.0,
            80.4,
            0.1,
            true,
            1.0,
            2.0,
            true,
            -1.0,
            0.0,
            "G21",
            1,
        );
        assert_eq!(
            job.gcode,
            "\
G21
M3 S0
G0 X2.000 Y2.000 F8000
M3 S1
G4 P0.080
M3 S0
G0 X7.000 Y3.000
M3 S1
G1 X7.476 Y3.155 F3000.5
G1 X7.405 Y3.294
G1 X7.294 Y3.405
G1 X7.155 Y3.476
G1 X7.000 Y3.500
G1 X6.845 Y3.476
G1 X6.706 Y3.405
G1 X6.595 Y3.294
G1 X6.524 Y3.155
G1 X6.500 Y3.000
G1 X6.524 Y2.845
G1 X6.595 Y2.706
G1 X6.706 Y2.595
G1 X6.845 Y2.524
G1 X7.000 Y2.500
G1 X7.155 Y2.524
G1 X7.294 Y2.595
G1 X7.405 Y2.706
G1 X7.476 Y2.845
G1 X7.500 Y3.000
M3 S0
G0 X10.000 Y4.000 F8000
M3 S1
G1 X13.000 Y4.000 F3000.5
M3 S0
G0 X3.000 Y5.000 F8000
M3 S1
G1 X3.141 Y5.141 F3000.5
G1 X3.000 Y5.200
G1 X2.859 Y5.141
G1 X2.800 Y5.000
G1 X2.859 Y4.859
G1 X3.000 Y4.800
G1 X3.141 Y4.859
G1 X3.200 Y5.000
M3 S0
M5
G0 X1.000 Y2.000"
        );
        assert_eq!(job.line_count, 46);
        assert_eq!(job.segment_count, 29);
        assert_eq!(job.chain_count, 4);
        assert!((job.min_x - 1.96).abs() < 1e-12);
        assert!((job.max_x - 13.2).abs() < 1e-12);
        assert!((job.max_y - 5.2).abs() < 1e-12);
        assert!((job.anchor_x + 1.0).abs() < 1e-12);
        assert_eq!(job.place_x, 1.0);
        assert_eq!(job.place_y, 2.0);

        let klipper = laser_drill_program(
            &[0.0, 0.0, 0.2, 0.0, 0.0],
            &[0],
            1,
            true,
            1000.0,
            500.0,
            3000.0,
            8000.0,
            1.0,
            0.05,
            false,
            0.0,
            0.0,
            false,
            0.0,
            0.0,
            "",
            0,
        );
        assert_eq!(
            klipper.gcode,
            "\
SET_PIN PIN=laser VALUE=0.000
G0 X0.200 Y0.200 F8000
SET_PIN PIN=laser VALUE=0.500
G1 X0.385 Y0.277 F3000
G1 X0.341 Y0.341
G1 X0.277 Y0.385
G1 X0.200 Y0.400
G1 X0.123 Y0.385
G1 X0.059 Y0.341
G1 X0.015 Y0.277
G1 X0.000 Y0.200
G1 X0.015 Y0.123
G1 X0.059 Y0.059
G1 X0.123 Y0.015
G1 X0.200 Y0.000
G1 X0.277 Y0.015
G1 X0.341 Y0.059
G1 X0.385 Y0.123
G1 X0.400 Y0.200
SET_PIN PIN=laser VALUE=0.000
SET_PIN PIN=laser VALUE=0.000
G0 X0.000 Y0.000"
        );
        assert_eq!(klipper.line_count, 22);
        assert_eq!(klipper.segment_count, 16);
        assert!((klipper.anchor_x + 0.2).abs() < 1e-12);
        assert!((klipper.max_x - 0.4).abs() < 1e-12);

        let dynamic = laser_drill_program(
            &[-0.0004, 1.0, 0.02, 0.0, 0.0],
            &[0],
            0,
            true,
            1000.0,
            800.0,
            3000.0,
            8000.0,
            120.0,
            0.1,
            false,
            0.0,
            0.0,
            false,
            0.0,
            0.0,
            "G90",
            1,
        );
        assert_eq!(
            dynamic.gcode,
            "\
G90
M4 S0
G0 X0.020 Y0.020 F8000
M4 S800
G4 P0.120
M4 S0
M5
G0 X0.000 Y0.000"
        );
        assert_eq!(dynamic.line_count, 8);
        assert_eq!(dynamic.segment_count, 0);
        assert_eq!(dynamic.chain_count, 1);
        assert!((dynamic.anchor_x + 0.0204).abs() < 1e-12);
        assert!((dynamic.anchor_y - 0.98).abs() < 1e-12);
        assert!(dynamic.max_y > 0.039 && dynamic.max_y < 0.041);
    }

    #[test]
    fn frame_program_walks_the_box_with_the_beam_off() {
        assert_eq!(
            frame_program(0.0, -0.0004, 10.0, 4.5, 3000.5, 0),
            "\
G21
G90
M3 S0
G0 X0.000 Y-0.000 F3000.5
G1 X10.000 Y-0.000 F3000.5
G1 X10.000 Y4.500 F3000.5
G1 X0.000 Y4.500 F3000.5
G1 X0.000 Y-0.000 F3000.5
M5
G0 X0.000 Y-0.000"
        );
        assert_eq!(
            frame_program(1.0, 2.0, 3.0, 4.0, 3000.0, 1),
            "\
G21
G90
SET_PIN PIN=laser VALUE=0.000
G0 X1.000 Y2.000 F3000
G1 X3.000 Y2.000 F3000
G1 X3.000 Y4.000 F3000
G1 X1.000 Y4.000 F3000
G1 X1.000 Y2.000 F3000
SET_PIN PIN=laser VALUE=0.000
G0 X1.000 Y2.000"
        );
    }
