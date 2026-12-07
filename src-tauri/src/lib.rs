mod grbl;
#[cfg(target_os = "macos")]
mod macos_titlebar;

use grbl::GrblState;
use tauri::Manager;

#[cfg(target_os = "macos")]
fn center_traffic_lights_for(window: &tauri::WebviewWindow) {
    if let Ok(ns_window) = window.ns_window() {
        macos_titlebar::center_traffic_lights(ns_window);
    }
}

/// AppKit resets traffic lights on every zoom/resize frame — re-pin immediately.
#[cfg(target_os = "macos")]
fn schedule_traffic_lights_settle(
    window: &tauri::WebviewWindow,
    generation: &std::sync::Arc<std::sync::atomic::AtomicU64>,
) {
    use std::sync::atomic::Ordering;

    let token = generation.fetch_add(1, Ordering::SeqCst) + 1;
    let delayed = window.clone();
    let generation = std::sync::Arc::clone(generation);
    std::thread::spawn(move || {
        for gap_ms in [80u64, 200] {
            std::thread::sleep(std::time::Duration::from_millis(gap_ms));
            if generation.load(Ordering::SeqCst) != token {
                return;
            }
            let window = delayed.clone();
            let _ = delayed.run_on_main_thread(move || {
                center_traffic_lights_for(&window);
            });
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage(GrblState::default())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window("main") {
                let generation = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
                center_traffic_lights_for(&window);
                schedule_traffic_lights_settle(&window, &generation);
                let tracked = window.clone();
                let generation_ev = std::sync::Arc::clone(&generation);
                window.on_window_event(move |event| {
                    if matches!(
                        event,
                        tauri::WindowEvent::Resized(_)
                            | tauri::WindowEvent::ScaleFactorChanged { .. }
                    ) {
                        // Every animation frame — otherwise lights drop until zoom ends.
                        center_traffic_lights_for(&tracked);
                        schedule_traffic_lights_settle(&tracked, &generation_ev);
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            grbl::list_serial_ports,
            grbl::grbl_connect,
            grbl::grbl_connect_tcp,
            grbl::grbl_disconnect,
            grbl::grbl_is_connected,
            grbl::grbl_send,
            grbl::grbl_soft_reset,
            grbl::grbl_query_status,
            grbl::grbl_stream_gcode,
            grbl::grbl_get_stream_state,
            grbl::grbl_abort_stream,
            grbl::grbl_pause_stream,
            grbl::grbl_resume_stream,
            grbl::grbl_send_collect,
            grbl::grbl_realtime,
            grbl::grbl_upload_localfs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
