use std::collections::VecDeque;
use std::io::{self, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use serialport::{available_ports, SerialPort};
use tauri::{async_runtime::spawn_blocking, AppHandle, Emitter, State};

const LINE_READ_TIMEOUT: Duration = Duration::from_millis(400);
const MAX_EMPTY_READS: u32 = 8;
const STATUS_READ_ATTEMPTS: u32 = 12;
const DEFAULT_IO_TIMEOUT: Duration = Duration::from_millis(250);
const TCP_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// GRBL serial RX buffer is 128 bytes; keep one byte of headroom. The streamer
/// keeps this buffer full (character-counting) so the planner never starves.
const RX_BUFFER_LIMIT: usize = 127;

/// Transport-agnostic byte stream to a GRBL controller.
///
/// The GRBL protocol (line framing, realtime bytes, `?` status, streaming) is
/// identical regardless of the physical link, so every helper below operates on
/// `&mut dyn Transport`. Add a new link (e.g. Bluetooth, WebSocket) by
/// implementing this trait and wiring a `grbl_connect_*` command.
trait Transport: Send {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize>;
    fn write_all(&mut self, buf: &[u8]) -> io::Result<()>;
    fn flush(&mut self) -> io::Result<()>;
    fn set_timeout(&mut self, timeout: Duration) -> io::Result<()>;
    fn timeout(&self) -> Duration;
}

struct SerialTransport {
    port: Box<dyn SerialPort>,
}

impl Transport for SerialTransport {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.port.read(buf)
    }

    fn write_all(&mut self, buf: &[u8]) -> io::Result<()> {
        self.port.write_all(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        Write::flush(&mut self.port)
    }

    fn set_timeout(&mut self, timeout: Duration) -> io::Result<()> {
        self.port
            .set_timeout(timeout)
            .map_err(|err| io::Error::new(io::ErrorKind::Other, err))
    }

    fn timeout(&self) -> Duration {
        self.port.timeout()
    }
}

/// GRBL over Wi-Fi: a raw TCP socket to an ESP8266/ESP32 bridge (telnet, port 23
/// by default). Reads use a socket read timeout so blocking helpers stay bounded.
struct TcpTransport {
    stream: TcpStream,
}

impl Transport for TcpTransport {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.stream.read(buf)
    }

    fn write_all(&mut self, buf: &[u8]) -> io::Result<()> {
        self.stream.write_all(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.stream.flush()
    }

    fn set_timeout(&mut self, timeout: Duration) -> io::Result<()> {
        self.stream.set_read_timeout(Some(timeout))
    }

    fn timeout(&self) -> Duration {
        // The socket already tracks its read timeout; no need to mirror it.
        self.stream
            .read_timeout()
            .ok()
            .flatten()
            .unwrap_or(DEFAULT_IO_TIMEOUT)
    }
}

/// True when the I/O error represents an elapsed read timeout. Serial ports
/// surface `TimedOut`, while non-blocking TCP sockets surface `WouldBlock`.
fn is_timeout(err: &io::Error) -> bool {
    matches!(
        err.kind(),
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
    )
}

struct GrblConnection {
    transport: Option<Box<dyn Transport>>,
}

impl Default for GrblState {
    fn default() -> Self {
        Self {
            connection: Arc::new(Mutex::new(GrblConnection { transport: None })),
            abort_stream: Arc::new(AtomicBool::new(false)),
            pause_stream: Arc::new(AtomicBool::new(false)),
        }
    }
}

pub struct GrblState {
    connection: Arc<Mutex<GrblConnection>>,
    abort_stream: Arc<AtomicBool>,
    pause_stream: Arc<AtomicBool>,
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

    if connection.transport.is_some() {
        return Err("Already connected".into());
    }

    let serial = serialport::new(port, baud)
        .timeout(DEFAULT_IO_TIMEOUT)
        .open()
        .map_err(|err| err.to_string())?;

    connection.transport = Some(Box::new(SerialTransport { port: serial }));
    reset_wco_cache();
    Ok(())
}

#[tauri::command]
pub fn grbl_connect_tcp(host: String, port: u16, state: State<'_, GrblState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;

    if connection.transport.is_some() {
        return Err("Already connected".into());
    }

    let addr = format!("{host}:{port}");
    let socket_addr = addr
        .to_socket_addrs()
        .map_err(|err| format!("Invalid address {addr}: {err}"))?
        .next()
        .ok_or_else(|| format!("Could not resolve {addr}"))?;

    let stream = TcpStream::connect_timeout(&socket_addr, TCP_CONNECT_TIMEOUT)
        .map_err(|err| format!("TCP connect to {addr} failed: {err}"))?;
    stream
        .set_read_timeout(Some(DEFAULT_IO_TIMEOUT))
        .map_err(|err| err.to_string())?;
    let _ = stream.set_nodelay(true);

    connection.transport = Some(Box::new(TcpTransport { stream }));
    reset_wco_cache();
    Ok(())
}

#[tauri::command]
pub fn grbl_disconnect(state: State<'_, GrblState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    connection.transport = None;
    Ok(())
}

#[tauri::command]
pub fn grbl_is_connected(state: State<'_, GrblState>) -> Result<bool, String> {
    let connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    Ok(connection.transport.is_some())
}

#[tauri::command]
pub async fn grbl_send(
    line: String,
    wait_for_ok: bool,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<String, String> {
    let connection = state.connection();
    spawn_blocking(move || grbl_send_blocking(line, wait_for_ok, app, connection))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn grbl_soft_reset(state: State<'_, GrblState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    let transport = connection
        .transport
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?;

    write_realtime(transport.as_mut(), 0x18)?;
    thread::sleep(Duration::from_millis(500));
    Ok(())
}

#[tauri::command]
pub async fn grbl_query_status(state: State<'_, GrblState>) -> Result<GrblStatus, String> {
    let connection = state.connection();
    spawn_blocking(move || {
        let mut guard = connection.lock().map_err(|_| "lock poisoned".to_string())?;
        let transport = guard
            .transport
            .as_mut()
            .ok_or_else(|| "Not connected".to_string())?;
        query_status_blocking(transport.as_mut())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn grbl_stream_gcode(
    gcode: String,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    state.abort_stream.store(false, Ordering::SeqCst);
    state.pause_stream.store(false, Ordering::SeqCst);

    let lines: Vec<String> = gcode
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with(';'))
        .map(str::to_string)
        .collect();

    let total = lines.len();
    let connection = state.connection();
    let abort = Arc::clone(&state.abort_stream);
    let pause = Arc::clone(&state.pause_stream);

    spawn_blocking(move || stream_lines(lines, total, app, connection, abort, pause))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn grbl_abort_stream(state: State<'_, GrblState>) -> Result<(), String> {
    state.abort_stream.store(true, Ordering::SeqCst);
    state.pause_stream.store(false, Ordering::SeqCst);

    // Soft-reset clears any feed-hold and guarantees motion + laser are off,
    // so Stop is always a safe full halt regardless of run/paused state.
    soft_reset(&state.connection);
    Ok(())
}

/// Feed-hold the active stream (`!`). In laser mode GRBL also disables the beam
/// while held. The streaming loop stops pushing new lines until resume.
#[tauri::command]
pub fn grbl_pause_stream(state: State<'_, GrblState>) -> Result<(), String> {
    state.pause_stream.store(true, Ordering::SeqCst);
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    let transport = connection
        .transport
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?;
    write_realtime(transport.as_mut(), 0x21)
}

/// Resume a feed-held stream (`~`).
#[tauri::command]
pub fn grbl_resume_stream(state: State<'_, GrblState>) -> Result<(), String> {
    state.pause_stream.store(false, Ordering::SeqCst);
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    let transport = connection
        .transport
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?;
    write_realtime(transport.as_mut(), 0x7e)
}

#[tauri::command]
pub async fn grbl_send_collect(
    line: String,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<Vec<String>, String> {
    let connection = state.connection();
    spawn_blocking(move || grbl_send_collect_blocking(line, app, connection))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn grbl_realtime(byte: u8, state: State<'_, GrblState>) -> Result<(), String> {
    let mut connection = state
        .connection
        .lock()
        .map_err(|_| "lock poisoned".to_string())?;
    let transport = connection
        .transport
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?;

    write_realtime(transport.as_mut(), byte)
}

fn grbl_send_blocking(
    line: String,
    wait_for_ok: bool,
    app: AppHandle,
    connection: Arc<Mutex<GrblConnection>>,
) -> Result<String, String> {
    let mut guard = connection.lock().map_err(|_| "lock poisoned".to_string())?;
    let transport = guard
        .transport
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?
        .as_mut();

    drain_input(transport, 30);
    write_line(transport, &line)?;
    let _ = app.emit("grbl-line", format!("> {}", line));

    if !wait_for_ok {
        return Ok(String::new());
    }

    read_until_ok_or_error(transport, &app)
}

fn grbl_send_collect_blocking(
    line: String,
    app: AppHandle,
    connection: Arc<Mutex<GrblConnection>>,
) -> Result<Vec<String>, String> {
    let mut guard = connection.lock().map_err(|_| "lock poisoned".to_string())?;
    let transport = guard
        .transport
        .as_mut()
        .ok_or_else(|| "Not connected".to_string())?
        .as_mut();

    drain_input(transport, 30);
    write_line(transport, &line)?;
    let _ = app.emit("grbl-line", format!("> {}", line));
    read_until_ok_or_error_collect(transport, &app)
}

/// Character-counting streamer: keep GRBL's RX buffer filled with as many lines
/// as fit in `RX_BUFFER_LIMIT`, then free space as each `ok`/`error` arrives.
/// The connection lock is held only for short writes/reads so realtime control
/// (`!` pause, `~` resume, `?` status) can interleave at any time.
fn stream_lines(
    lines: Vec<String>,
    total: usize,
    app: AppHandle,
    connection: Arc<Mutex<GrblConnection>>,
    abort: Arc<AtomicBool>,
    pause: Arc<AtomicBool>,
) -> Result<(), String> {
    const ACK_TIMEOUT: Duration = Duration::from_secs(10);

    let mut next = 0usize; // index of the next line to send
    let mut completed = 0usize; // lines acknowledged with ok
    // Bytes (and text) of lines sent but not yet acknowledged, oldest first.
    let mut inflight: VecDeque<(usize, String)> = VecDeque::new();
    let mut buffered = 0usize;
    let mut last_data = Instant::now();

    while completed < total {
        if abort.load(Ordering::SeqCst) {
            soft_reset(&connection);
            return Err("Stream aborted".into());
        }

        // Fill the RX buffer with as many lines as fit. While paused we stop
        // feeding new lines (feed-hold pauses motion) but keep draining acks.
        if !pause.load(Ordering::SeqCst) {
            while next < total {
                let bytes = lines[next].len() + 1; // line + '\n'
                // Leave room unless nothing is in flight (avoid deadlock on a
                // single oversized line).
                if !inflight.is_empty() && buffered + bytes > RX_BUFFER_LIMIT {
                    break;
                }
                {
                    let mut guard =
                        connection.lock().map_err(|_| "lock poisoned".to_string())?;
                    let transport = guard
                        .transport
                        .as_mut()
                        .ok_or_else(|| "Not connected".to_string())?
                        .as_mut();
                    write_stream_line(transport, &lines[next])?;
                    let _ = app.emit("grbl-line", format!("> {}", lines[next]));
                }
                buffered += bytes;
                inflight.push_back((bytes, lines[next].clone()));
                next += 1;
            }
        }

        // Drain one response (short, lock-released read).
        let line = {
            let mut guard = connection.lock().map_err(|_| "lock poisoned".to_string())?;
            let transport = guard
                .transport
                .as_mut()
                .ok_or_else(|| "Not connected".to_string())?
                .as_mut();
            read_line(transport, Duration::from_millis(80))?
        };

        if line.is_empty() {
            // GRBL withholds acks while feed-held; don't time out then.
            if pause.load(Ordering::SeqCst) {
                last_data = Instant::now();
            } else if last_data.elapsed() > ACK_TIMEOUT {
                return Err("GRBL response timeout".into());
            }
            continue;
        }

        last_data = Instant::now();
        let _ = app.emit("grbl-line", line.clone());

        if line.starts_with("error:") {
            soft_reset(&connection); // halt motion still buffered in GRBL
            return Err(line);
        }

        if line.starts_with("ok") {
            if let Some((bytes, text)) = inflight.pop_front() {
                buffered = buffered.saturating_sub(bytes);
                completed += 1;
                let progress = StreamProgress {
                    sent: completed,
                    total,
                    line: text,
                    response: Some(if line.len() > 2 { line } else { "ok".into() }),
                };
                let _ = app.emit("grbl-stream-progress", progress);
            }
        }
        // Other lines (status reports, pushes) are forwarded but not counted.
    }

    Ok(())
}

/// Best-effort realtime soft-reset (0x18) to halt buffered motion + laser.
fn soft_reset(connection: &Arc<Mutex<GrblConnection>>) {
    if let Ok(mut guard) = connection.lock() {
        if let Some(transport) = guard.transport.as_mut() {
            let _ = write_realtime(transport.as_mut(), 0x18);
        }
    }
}

fn write_line(transport: &mut dyn Transport, line: &str) -> Result<(), String> {
    let payload = format!("{line}\r\n");
    transport
        .write_all(payload.as_bytes())
        .map_err(|err| err.to_string())?;
    transport.flush().map_err(|err| err.to_string())
}

/// Streaming write — terminates with a single `\n` so the byte count matches
/// `RX_BUFFER_LIMIT` accounting exactly (GRBL counts every received byte).
fn write_stream_line(transport: &mut dyn Transport, line: &str) -> Result<(), String> {
    let payload = format!("{line}\n");
    transport
        .write_all(payload.as_bytes())
        .map_err(|err| err.to_string())?;
    transport.flush().map_err(|err| err.to_string())
}

fn write_realtime(transport: &mut dyn Transport, byte: u8) -> Result<(), String> {
    transport.write_all(&[byte]).map_err(|err| err.to_string())?;
    transport.flush().map_err(|err| err.to_string())
}

fn drain_input(transport: &mut dyn Transport, max_ms: u64) {
    let deadline = Instant::now() + Duration::from_millis(max_ms);
    let mut buffer = [0u8; 64];

    while Instant::now() < deadline {
        match transport.read(&mut buffer) {
            Ok(0) => break,
            Ok(_) => continue,
            Err(err) if is_timeout(&err) => break,
            Err(_) => break,
        }
    }
}

fn query_status_blocking(transport: &mut dyn Transport) -> Result<GrblStatus, String> {
    drain_input(transport, 50);
    write_realtime(transport, b'?')?;

    for _ in 0..STATUS_READ_ATTEMPTS {
        let line = read_line(transport, Duration::from_millis(250))?;
        if line.contains('<') {
            let status = parse_status(&line);
            if !status.state.is_empty() && status.state != "Unknown" {
                return Ok(status);
            }
        }
    }

    Err("GRBL status query timeout".into())
}

fn read_until_ok_or_error(transport: &mut dyn Transport, app: &AppHandle) -> Result<String, String> {
    let lines = read_until_ok_or_error_collect(transport, app)?;
    Ok(lines
        .last()
        .cloned()
        .unwrap_or_else(|| "ok".to_string()))
}

fn read_until_ok_or_error_collect(
    transport: &mut dyn Transport,
    app: &AppHandle,
) -> Result<Vec<String>, String> {
    let mut collected = Vec::new();
    let mut empty_reads = 0u32;

    loop {
        let line = read_line(transport, LINE_READ_TIMEOUT)?;
        if line.is_empty() {
            empty_reads += 1;
            if empty_reads >= MAX_EMPTY_READS {
                return Err("GRBL response timeout".into());
            }
            continue;
        }

        empty_reads = 0;
        let _ = app.emit("grbl-line", line.clone());

        if line.starts_with("ok") {
            if line.len() > 2 {
                collected.push(line);
            }
            return Ok(collected);
        }

        if line.starts_with("error:") {
            return Err(line);
        }

        collected.push(line);
    }
}

fn read_line(transport: &mut dyn Transport, timeout: Duration) -> Result<String, String> {
    let previous_timeout = transport.timeout();
    transport.set_timeout(timeout).map_err(|err| err.to_string())?;

    let mut collected = String::new();
    let mut buffer = [0u8; 1];

    loop {
        match transport.read(&mut buffer) {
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
            Err(err) if is_timeout(&err) => break,
            Err(err) => return Err(err.to_string()),
        }
    }

    transport
        .set_timeout(previous_timeout)
        .map_err(|err| err.to_string())?;

    Ok(collected.trim().to_string())
}

fn parse_status(raw: &str) -> GrblStatus {
    let start = raw.find('<').unwrap_or(0);
    let end = raw.rfind('>').map(|index| index + 1).unwrap_or(raw.len());
    let slice = &raw[start..end];
    let trimmed = slice.trim_matches(|c| c == '<' || c == '>');
    let mut parts = trimmed.split('|');
    let state = parts.next().unwrap_or("Unknown").to_string();

    let mut mpos = None;
    let mut wpos = None;
    let mut wco = None;

    for part in parts {
        if let Some(values) = part.strip_prefix("MPos:") {
            mpos = parse_coords(values);
        } else if let Some(values) = part.strip_prefix("WPos:") {
            wpos = parse_coords(values);
        } else if let Some(values) = part.strip_prefix("WCO:") {
            wco = parse_coords(values);
        }
    }

    // GRBL ($10=1) reports MPos plus WCO (the latter only intermittently). Cache
    // the last WCO so we can derive WPos = MPos − WCO on reports that omit it.
    if let Some(offset) = wco {
        if let Ok(mut cached) = LAST_WCO.lock() {
            *cached = Some(offset);
        }
    }
    if wpos.is_none() {
        if let Some(m) = mpos {
            let offset = wco.or_else(|| LAST_WCO.lock().ok().and_then(|cached| *cached));
            if let Some(o) = offset {
                wpos = Some([m[0] - o[0], m[1] - o[1], m[2] - o[2]]);
            }
        }
    }

    GrblStatus { state, mpos, wpos }
}

/// Last work-coordinate offset (WCO) seen on the active connection, used to
/// derive WPos when GRBL reports only MPos.
static LAST_WCO: Mutex<Option<[f64; 3]>> = Mutex::new(None);

fn reset_wco_cache() {
    if let Ok(mut cached) = LAST_WCO.lock() {
        *cached = None;
    }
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
