mod grbl;

use grbl::GrblState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage(GrblState::default())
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
