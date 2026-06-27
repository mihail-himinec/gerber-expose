use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::Serialize;
use serialport::{available_ports, SerialPort};
use tauri::{AppHandle, Emitter, State};

struct GrblConnection {
    port: Option<Box<dyn SerialPort>>,
}

impl Default for GrblState {
    fn default() -> Self {
        Self {
            connection: Arc::new(Mutex::new(GrblConnection { port: None })),
            abort_stream: Arc::new(AtomicBool::new(false)),
        }
    }
}

pub struct GrblState {
    connection: Arc<Mutex<GrblConnection>>,
    abort_stream: Arc<AtomicBool>,
}

impl GrblState {
    fn connection(&self) -> Arc<Mutex<GrblConnection>> {
        self.connection.clone()
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct GrblStatus {
    state: String,
    mpos: Option<[f64; 3]>,
    wpos: Option<[f64; 3]>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StreamProgress {
    sent: usize,
    total: usize,
    line: String,
    response: Option<String>,
}

#[tauri::command]
pub fn list_serial_ports() -> Result<Vec<String>, String> {
    available_ports()
        .map(|ports| ports.into_iter().map(|port| port.port_name).collect())
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn grbl_connect(port: String, baud: u32, state: State<'_, GrblState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;

    if connection.port.is_some() {
        return Err("Already connected".into());
    }

    let serial = serialport::new(port, baud)
        .timeout(Duration::from_millis(250))
        .open()
        .map_err(|err| err.to_string())?;

    connection.port = Some(serial);
    Ok(())
}

#[tauri::command]
pub fn grbl_disconnect(state: State<'_, GrblState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    connection.port = None;
    Ok(())
}

#[tauri::command]
pub fn grbl_is_connected(state: State<'_, GrblState>) -> Result<bool, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    Ok(connection.port.is_some())
}

#[tauri::command]
pub fn grbl_send(
    line: String,
    wait_for_ok: bool,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<String, String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    let port = connection
        .port
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?
        .as_mut();

    write_line(port, &line)?;
    let _ = app.emit("grbl-line", format!("> {}", line));

    if !wait_for_ok {
        return Ok(String::new());
    }

    read_until_ok_or_error(port, &app)
}

#[tauri::command]
pub fn grbl_soft_reset(state: State<'_, GrblState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    let port = connection
        .port
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?;

    port.write_all(&[0x18]).map_err(|err| err.to_string())?;
    port.flush().map_err(|err| err.to_string())?;
    thread::sleep(Duration::from_millis(500));
    Ok(())
}

#[tauri::command]
pub fn grbl_query_status(state: State<'_, GrblState>) -> Result<GrblStatus, String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    let port = connection
        .port
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?
        .as_mut();

    write_line(port, "?")?;
    let response = read_line(port, Duration::from_millis(500))?;
    Ok(parse_status(&response))
}

#[tauri::command]
pub async fn grbl_stream_gcode(
    gcode: String,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    state.abort_stream.store(false, Ordering::SeqCst);

    let lines: Vec<String> = gcode
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with(';'))
        .map(str::to_string)
        .collect();

    let total = lines.len();
    let connection = state.connection();
    let abort = Arc::clone(&state.abort_stream);

    tauri::async_runtime::spawn_blocking(move || {
        stream_lines(lines, total, app, connection, abort)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn grbl_abort_stream(state: State<'_, GrblState>) -> Result<(), String> {
    state.abort_stream.store(true, Ordering::SeqCst);
    Ok(())
}

fn stream_lines(
    lines: Vec<String>,
    total: usize,
    app: AppHandle,
    connection: Arc<Mutex<GrblConnection>>,
    abort: Arc<AtomicBool>,
) -> Result<(), String> {
    for (index, line) in lines.into_iter().enumerate() {
        if abort.load(Ordering::SeqCst) {
            return Err("Stream aborted".into());
        }

        let response = {
            let mut guard = connection.lock().map_err(|_| "lock poisoned".to_string())?;
            let port = guard
                .port
                .as_mut()
                .ok_or_else(|| "Not connected".to_string())?
                .as_mut();

            write_line(port, &line)?;
            let _ = app.emit("grbl-line", format!("> {}", line));
            read_until_ok_or_error(port, &app)?
        };

        let progress = StreamProgress {
            sent: index + 1,
            total,
            line,
            response: Some(response),
        };
        let _ = app.emit("grbl-stream-progress", progress);
    }

    Ok(())
}

fn write_line(port: &mut dyn SerialPort, line: &str) -> Result<(), String> {
    let payload = format!("{line}\r\n");
    port.write_all(payload.as_bytes())
        .map_err(|err| err.to_string())?;
    port.flush().map_err(|err| err.to_string())
}

fn read_until_ok_or_error(port: &mut dyn SerialPort, app: &AppHandle) -> Result<String, String> {
    loop {
        let line = read_line(port, Duration::from_millis(5000))?;
        if line.is_empty() {
            continue;
        }

        let _ = app.emit("grbl-line", line.clone());

        if line.starts_with("ok") || line.starts_with("error:") {
            return Ok(line);
        }
    }
}

fn read_line(port: &mut dyn SerialPort, timeout: Duration) -> Result<String, String> {
    let previous_timeout = port.timeout();
    port.set_timeout(timeout).map_err(|err| err.to_string())?;

    let mut collected = String::new();
    let mut buffer = [0u8; 1];

    loop {
        match port.read(&mut buffer) {
            Ok(0) => break,
            Ok(_) => {
                let ch = buffer[0] as char;
                if ch == '\r' {
                    continue;
                }
                if ch == '\n' {
                    break;
                }
                collected.push(ch);
            }
            Err(err) if err.kind() == std::io::ErrorKind::TimedOut => break,
            Err(err) => return Err(err.to_string()),
        }
    }

    port.set_timeout(previous_timeout)
        .map_err(|err| err.to_string())?;

    Ok(collected.trim().to_string())
}

fn parse_status(raw: &str) -> GrblStatus {
    let trimmed = raw.trim_matches(|c| c == '<' || c == '>');
    let mut parts = trimmed.split('|');
    let state = parts.next().unwrap_or("Unknown").to_string();

    let mut mpos = None;
    let mut wpos = None;

    for part in parts {
        if let Some(values) = part.strip_prefix("MPos:") {
            mpos = parse_coords(values);
        } else if let Some(values) = part.strip_prefix("WPos:") {
            wpos = parse_coords(values);
        }
    }

    GrblStatus { state, mpos, wpos }
}

fn parse_coords(raw: &str) -> Option<[f64; 3]> {
    let values: Vec<f64> = raw
        .split(',')
        .filter_map(|value| value.trim().parse().ok())
        .collect();

    if values.len() >= 3 {
        Some([values[0], values[1], values[2]])
    } else {
        None
    }
}
