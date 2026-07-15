use std::collections::{HashMap, VecDeque};
use std::io::{self, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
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

/// Tauri event names only allow alphanumeric, `-`, `/`, `:`, `_`.
/// Port names on macOS contain dots (e.g. `/dev/cu.usbmodem14201`) so we
/// replace any disallowed character with `_`.
fn sanitize_event_handle(handle: &str) -> String {
    handle
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '/' || c == ':' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/// Control/status flags for a connection. Deliberately kept OUTSIDE the
/// transport mutex so they can be read and set without ever waiting on serial
/// I/O. A long operation (XModem upload, active stream) holds the transport
/// mutex, but the UI must still be able to poll stream state and set control
/// flags (pause/resume/abort) without blocking — critically, synchronous Tauri
/// commands run on the main thread, so a blocking `lock()` here would freeze
/// the whole webview.
#[derive(Default)]
struct StreamFlags {
    abort: AtomicBool,
    pause: AtomicBool,
    streaming: AtomicBool,
    sent: AtomicUsize,
    total: AtomicUsize,
}

struct ConnectionSlot {
    transport: Box<dyn Transport>,
    flags: Arc<StreamFlags>,
    last_wco: Option<[f64; 3]>,
}

/// Each slot has its own Mutex so I/O on one port never blocks another.
/// The outer HashMaps are only locked briefly for lookup/insert/remove.
/// `flags` mirrors each slot's `Arc<StreamFlags>` so control/status access
/// never contends with in-flight serial I/O on the slot mutex.
pub struct GrblState {
    slots: Mutex<HashMap<String, Arc<Mutex<ConnectionSlot>>>>,
    flags: Mutex<HashMap<String, Arc<StreamFlags>>>,
}

impl Default for GrblState {
    fn default() -> Self {
        Self {
            slots: Mutex::new(HashMap::new()),
            flags: Mutex::new(HashMap::new()),
        }
    }
}

impl GrblState {
    fn get_slot(&self, handle: &str) -> Result<Arc<Mutex<ConnectionSlot>>, String> {
        let map = self.slots.lock().map_err(|_| "lock poisoned".to_string())?;
        map.get(handle)
            .cloned()
            .ok_or_else(|| "Not connected".to_string())
    }

    fn get_flags(&self, handle: &str) -> Result<Arc<StreamFlags>, String> {
        let map = self.flags.lock().map_err(|_| "lock poisoned".to_string())?;
        map.get(handle)
            .cloned()
            .ok_or_else(|| "Not connected".to_string())
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct GrblStatus {
    state: String,
    mpos: Option<[f64; 3]>,
    wpos: Option<[f64; 3]>,
    /// SD-card job progress percent (FluidNC `SD:<percent>`), when running from SD.
    sd: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StreamProgress {
    sent: usize,
    total: usize,
    line: String,
    response: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UploadProgress {
    sent: usize,
    total: usize,
}

/// Snapshot of an in-flight (or just-finished) G-code stream for UI reconnect.
#[derive(Debug, Clone, Serialize)]
pub struct StreamState {
    streaming: bool,
    paused: bool,
    sent: usize,
    total: usize,
}

#[tauri::command]
pub fn grbl_get_stream_state(
    handle: String,
    state: State<'_, GrblState>,
) -> Result<StreamState, String> {
    let flags = state.get_flags(&handle)?;
    Ok(StreamState {
        streaming: flags.streaming.load(Ordering::SeqCst),
        paused: flags.pause.load(Ordering::SeqCst),
        sent: flags.sent.load(Ordering::SeqCst),
        total: flags.total.load(Ordering::SeqCst),
    })
}

#[tauri::command]
pub fn list_serial_ports() -> Result<Vec<String>, String> {
    available_ports()
        .map(|ports| ports.into_iter().map(|port| port.port_name).collect())
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn grbl_connect(
    handle: String,
    port: String,
    baud: u32,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    let mut map = state.slots.lock().map_err(|_| "lock poisoned".to_string())?;

    if map.contains_key(&handle) {
        return Err("Already connected".into());
    }

    let serial = serialport::new(&port, baud)
        .timeout(DEFAULT_IO_TIMEOUT)
        .open()
        .map_err(|err| err.to_string())?;

    let flags = Arc::new(StreamFlags::default());
    state
        .flags
        .lock()
        .map_err(|_| "lock poisoned".to_string())?
        .insert(handle.clone(), Arc::clone(&flags));

    map.insert(
        handle,
        Arc::new(Mutex::new(ConnectionSlot {
            transport: Box::new(SerialTransport { port: serial }),
            flags,
            last_wco: None,
        })),
    );
    Ok(())
}

#[tauri::command]
pub fn grbl_connect_tcp(
    handle: String,
    host: String,
    port: u16,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    let mut map = state.slots.lock().map_err(|_| "lock poisoned".to_string())?;

    if map.contains_key(&handle) {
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

    let flags = Arc::new(StreamFlags::default());
    state
        .flags
        .lock()
        .map_err(|_| "lock poisoned".to_string())?
        .insert(handle.clone(), Arc::clone(&flags));

    map.insert(
        handle,
        Arc::new(Mutex::new(ConnectionSlot {
            transport: Box::new(TcpTransport { stream }),
            flags,
            last_wco: None,
        })),
    );
    Ok(())
}

#[tauri::command]
pub fn grbl_disconnect(handle: String, state: State<'_, GrblState>) -> Result<(), String> {
    let mut map = state.slots.lock().map_err(|_| "lock poisoned".to_string())?;
    map.remove(&handle);
    if let Ok(mut flags) = state.flags.lock() {
        flags.remove(&handle);
    }
    Ok(())
}

#[tauri::command]
pub fn grbl_is_connected(handle: String, state: State<'_, GrblState>) -> Result<bool, String> {
    let map = state.slots.lock().map_err(|_| "lock poisoned".to_string())?;
    Ok(map.contains_key(&handle))
}

/// How long a user-initiated command will wait for the port before giving up.
/// Long enough to ride out a status poll (a few ms), short enough that it never
/// hangs behind a big upload — the caller can retry.
const PORT_WAIT_TIMEOUT: Duration = Duration::from_secs(5);

/// Acquire the slot lock, waiting up to `timeout` by polling `try_lock`. Used by
/// user-initiated async commands (which run off the main thread, so waiting is
/// safe) so they queue behind a brief status poll instead of failing with
/// "Port busy", yet never block forever behind a long operation like an upload.
fn lock_slot_wait(
    slot: &Arc<Mutex<ConnectionSlot>>,
    timeout: Duration,
) -> Result<std::sync::MutexGuard<'_, ConnectionSlot>, String> {
    let deadline = Instant::now() + timeout;
    loop {
        match slot.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(std::sync::TryLockError::WouldBlock) => {
                if Instant::now() >= deadline {
                    return Err("Port busy".into());
                }
                thread::sleep(Duration::from_millis(20));
            }
            Err(_) => return Err("lock poisoned".into()),
        }
    }
}

#[tauri::command]
pub async fn grbl_send(
    handle: String,
    line: String,
    wait_for_ok: bool,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<String, String> {
    let slot = state.get_slot(&handle)?;
    let event_name = format!("grbl-line:{}", sanitize_event_handle(&handle));
    spawn_blocking(move || {
        let mut guard = lock_slot_wait(&slot, PORT_WAIT_TIMEOUT)?;
        drain_input(guard.transport.as_mut(), 30);
        write_line(guard.transport.as_mut(), &line)?;
        let _ = app.emit(&event_name, format!("> {}", line));
        if !wait_for_ok {
            return Ok(String::new());
        }
        read_until_ok_or_error(guard.transport.as_mut(), &app, &event_name)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn grbl_soft_reset(
    handle: String,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    // Critical action: run off the main thread and wait for the port instead
    // of failing with "Port busy" when a status poll briefly holds it.
    let slot = state.get_slot(&handle)?;
    let event_name = format!("grbl-line:{}", sanitize_event_handle(&handle));
    spawn_blocking(move || {
        let mut guard = lock_slot_wait(&slot, PORT_WAIT_TIMEOUT)?;
        write_realtime(guard.transport.as_mut(), 0x18)?;
        recover_after_soft_reset(guard.transport.as_mut(), Some(&app), &event_name)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn grbl_query_status(
    handle: String,
    state: State<'_, GrblState>,
) -> Result<GrblStatus, String> {
    let slot = state.get_slot(&handle)?;
    let flags = state.get_flags(&handle)?;
    // Skip the poll entirely while streaming (Rust injects `?` and status
    // arrives via line events) — checked lock-free so we never contend with
    // the stream loop that owns the port.
    if flags.streaming.load(Ordering::SeqCst) {
        return Err("Status query skipped during stream".into());
    }
    spawn_blocking(move || {
        // A routine poll must never wait for the port: if a user command or
        // upload holds it, just skip this tick (the next poll is 500ms away).
        let mut guard = match slot.try_lock() {
            Ok(g) => g,
            Err(std::sync::TryLockError::WouldBlock) => {
                return Err("Port busy".into());
            }
            Err(_) => return Err("lock poisoned".into()),
        };
        query_status_blocking(&mut guard)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn grbl_stream_gcode(
    handle: String,
    gcode: String,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    let slot = state.get_slot(&handle)?;

    let flags = {
        let guard = slot.lock().map_err(|_| "lock poisoned".to_string())?;
        if guard.flags.streaming.load(Ordering::SeqCst) {
            return Err("Stream already in progress".into());
        }
        guard.flags.abort.store(false, Ordering::SeqCst);
        guard.flags.pause.store(false, Ordering::SeqCst);
        guard.flags.streaming.store(true, Ordering::SeqCst);
        guard.flags.sent.store(0, Ordering::SeqCst);
        guard.flags.total.store(0, Ordering::SeqCst);
        Arc::clone(&guard.flags)
    };

    let lines: Vec<String> = gcode
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with(';'))
        .map(str::to_string)
        .collect();

    let total = lines.len();
    flags.total.store(total, Ordering::SeqCst);
    let handle_clone = handle.clone();
    let loop_flags = Arc::clone(&flags);

    spawn_blocking(move || {
        let result = stream_lines(lines, total, &handle_clone, app, slot, loop_flags);
        flags.streaming.store(false, Ordering::SeqCst);
        result
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn grbl_abort_stream(
    handle: String,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    let flags = state.get_flags(&handle)?;
    let was_streaming = flags.streaming.load(Ordering::SeqCst);
    // Set flags first (lock-free): an active stream loop will observe `abort`
    // and perform the soft-reset + recovery itself, so we never need the
    // transport lock in that path.
    flags.abort.store(true, Ordering::SeqCst);
    flags.pause.store(false, Ordering::SeqCst);

    if was_streaming {
        return Ok(());
    }

    // No stream loop is running (e.g. aborting an SD-card job), so send the
    // soft reset ourselves. Stop is a critical action — run off the main thread
    // and wait for the port (the 500ms status poll releases it in a few ms)
    // instead of failing with "Port busy".
    let slot = state.get_slot(&handle)?;
    let event_name = format!("grbl-line:{}", sanitize_event_handle(&handle));
    spawn_blocking(move || {
        let mut guard = lock_slot_wait(&slot, PORT_WAIT_TIMEOUT)?;
        write_realtime(guard.transport.as_mut(), 0x18)?;
        let _ = recover_after_soft_reset(guard.transport.as_mut(), None, &event_name);
        Ok(())
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Feed-hold the active stream (`!`). In laser mode GRBL also disables the beam
/// while held. The streaming loop stops pushing new lines until resume.
#[tauri::command]
pub async fn grbl_pause_stream(
    handle: String,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    // Set the flag lock-free. For an internal stream, the loop applies the
    // feed-hold byte on the flag transition (see `stream_lines`). For an
    // SD-card job (no loop) we deliver `!` ourselves.
    let flags = state.get_flags(&handle)?;
    flags.pause.store(true, Ordering::SeqCst);
    if flags.streaming.load(Ordering::SeqCst) {
        return Ok(());
    }
    deliver_realtime(&state, &handle, 0x21).await
}

/// Resume a feed-held stream (`~`).
#[tauri::command]
pub async fn grbl_resume_stream(
    handle: String,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    let flags = state.get_flags(&handle)?;
    flags.pause.store(false, Ordering::SeqCst);
    if flags.streaming.load(Ordering::SeqCst) {
        return Ok(());
    }
    deliver_realtime(&state, &handle, 0x7e).await
}

/// Reliably deliver a realtime byte to the controller when no stream loop owns
/// the port (SD-card job / idle). Runs off the main thread and waits for the
/// port so a status poll cannot cause the byte to be dropped.
async fn deliver_realtime(state: &GrblState, handle: &str, byte: u8) -> Result<(), String> {
    let slot = state.get_slot(handle)?;
    spawn_blocking(move || {
        let mut guard = lock_slot_wait(&slot, PORT_WAIT_TIMEOUT)?;
        write_realtime(guard.transport.as_mut(), byte)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn grbl_send_collect(
    handle: String,
    line: String,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<Vec<String>, String> {
    let slot = state.get_slot(&handle)?;
    let event_name = format!("grbl-line:{}", sanitize_event_handle(&handle));
    spawn_blocking(move || {
        let mut guard = lock_slot_wait(&slot, PORT_WAIT_TIMEOUT)?;
        drain_input(guard.transport.as_mut(), 30);
        write_line(guard.transport.as_mut(), &line)?;
        let _ = app.emit(&event_name, format!("> {}", line));
        read_until_ok_or_error_collect(guard.transport.as_mut(), &app, &event_name)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn grbl_realtime(handle: String, byte: u8, state: State<'_, GrblState>) -> Result<(), String> {
    let slot = state.get_slot(&handle)?;
    let mut guard = match slot.try_lock() {
        Ok(g) => g,
        Err(std::sync::TryLockError::WouldBlock) => {
            return Err("Port busy".into());
        }
        Err(_) => return Err("lock poisoned".into()),
    };
    write_realtime(guard.transport.as_mut(), byte)
}

/// Character-counting streamer: keep GRBL's RX buffer filled with as many lines
/// as fit in `RX_BUFFER_LIMIT`, then free space as each `ok`/`error` arrives.
/// The slot mutex is held only for short writes/reads so realtime control
/// (`!` pause, `~` resume, `?` status) can interleave at any time.
fn stream_lines(
    lines: Vec<String>,
    total: usize,
    handle: &str,
    app: AppHandle,
    slot: Arc<Mutex<ConnectionSlot>>,
    flags: Arc<StreamFlags>,
) -> Result<(), String> {
    let abort = &flags.abort;
    let pause = &flags.pause;
    let stream_sent = &flags.sent;
    // Track the pause byte we've applied so a pause/resume request set on the
    // lock-free flag is delivered to the controller from inside this loop
    // (which owns the port), even if the command couldn't get the lock.
    let mut applied_pause = false;
    const ACK_TIMEOUT: Duration = Duration::from_secs(10);
    // Cap progress events to ~20 Hz so a fast job cannot flood the IPC bridge.
    const PROGRESS_INTERVAL: Duration = Duration::from_millis(50);

    let line_event = format!("grbl-line:{}", sanitize_event_handle(handle));
    let progress_event = format!("grbl-stream-progress:{}", sanitize_event_handle(handle));

    let mut next = 0usize;
    let mut completed = 0usize;
    let mut inflight: VecDeque<(usize, String)> = VecDeque::new();
    let mut buffered = 0usize;
    let mut last_data = Instant::now();
    let mut last_progress = Instant::now() - PROGRESS_INTERVAL;
    let mut last_status_ask = Instant::now() - Duration::from_millis(500);

    // Soft-reset stop leaves FluidNC in Alarm; unlock before the next job or
    // every line fails with error:9 (G-code locked out during alarm).
    {
        let mut guard = slot.lock().map_err(|_| "lock poisoned".to_string())?;
        if let Ok(status) = query_status_blocking(&mut guard) {
            if status.state.eq_ignore_ascii_case("Alarm") {
                let _ = app.emit(
                    &line_event,
                    "Alarm after previous stop — unlocking ($X)".to_string(),
                );
                recover_after_soft_reset(guard.transport.as_mut(), Some(&app), &line_event)?;
            }
        }
    }

    while completed < total {
        if abort.load(Ordering::SeqCst) {
            let mut guard = slot.lock().map_err(|_| "lock poisoned".to_string())?;
            let _ = write_realtime(guard.transport.as_mut(), 0x18);
            // FluidNC stays in Alarm after soft reset; unlock so the next start
            // does not fail with error:9.
            let _ = recover_after_soft_reset(guard.transport.as_mut(), Some(&app), &line_event);
            return Err("Stream aborted".into());
        }

        // Apply pause/resume requested via the lock-free flag. `!`/`~` are only
        // written on a transition so we don't spam the controller.
        let want_pause = pause.load(Ordering::SeqCst);
        if want_pause != applied_pause {
            if let Ok(mut guard) = slot.lock() {
                let _ = write_realtime(guard.transport.as_mut(), if want_pause { 0x21 } else { 0x7e });
                applied_pause = want_pause;
            }
        }

        // Realtime `?` — response is a `<...>` line handled below (not an `ok`).
        if last_status_ask.elapsed() >= Duration::from_millis(400) {
            if let Ok(mut guard) = slot.lock() {
                let _ = write_realtime(guard.transport.as_mut(), b'?');
                last_status_ask = Instant::now();
            }
        }

        if !pause.load(Ordering::SeqCst) {
            while next < total {
                let bytes = lines[next].len() + 1;
                if !inflight.is_empty() && buffered + bytes > RX_BUFFER_LIMIT {
                    break;
                }
                {
                    let mut guard = slot.lock().map_err(|_| "lock poisoned".to_string())?;
                    write_stream_line(guard.transport.as_mut(), &lines[next])?;
                }
                // Do NOT emit every line to the UI during streaming — thousands of
                // IPC events + console canvas paints freeze the webview. Progress
                // events (throttled below) carry the latest line for the status bar.
                buffered += bytes;
                inflight.push_back((bytes, lines[next].clone()));
                next += 1;
            }
        }

        let line = {
            let mut guard = slot.lock().map_err(|_| "lock poisoned".to_string())?;
            match read_line(guard.transport.as_mut(), Duration::from_millis(80))? {
                Some(l) => l,
                None => {
                    if pause.load(Ordering::SeqCst) {
                        last_data = Instant::now();
                    } else if last_data.elapsed() > ACK_TIMEOUT {
                        return Err("GRBL response timeout".into());
                    }
                    continue;
                }
            }
        };

        if line.is_empty() {
            continue;
        }

        last_data = Instant::now();

        // Status reports from realtime `?` — forward to the UI, do not treat as acks.
        if line.contains('<') && line.contains('>') {
            let _ = app.emit(&line_event, line.clone());
            continue;
        }

        if line.starts_with("error:") {
            let _ = app.emit(&line_event, line.clone());
            let mut guard = slot.lock().map_err(|_| "lock poisoned".to_string())?;
            let _ = write_realtime(guard.transport.as_mut(), 0x18);
            let _ = recover_after_soft_reset(guard.transport.as_mut(), Some(&app), &line_event);
            return Err(line);
        }

        if line.starts_with("ok") {
            if let Some((bytes, text)) = inflight.pop_front() {
                buffered = buffered.saturating_sub(bytes);
                completed += 1;
                stream_sent.store(completed, Ordering::SeqCst);
                // Throttle progress to ~20 Hz, but always emit the final line so
                // the UI settles on 100%. Plain "ok" acks are never emitted as
                // console lines (they are the bulk of the traffic).
                if completed == total || last_progress.elapsed() >= PROGRESS_INTERVAL {
                    last_progress = Instant::now();
                    let progress = StreamProgress {
                        sent: completed,
                        total,
                        line: text,
                        response: Some(if line.len() > 2 { line } else { "ok".into() }),
                    };
                    let _ = app.emit(&progress_event, progress);
                }
            }
        } else {
            // Non-ack lines (alarms, `[...]` pushes, `<...>` status) are rare and
            // informative, so surface them to the console.
            let _ = app.emit(&line_event, line.clone());
        }
    }

    Ok(())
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
///
/// Deliberately does NOT flush: on a serial port `flush()` maps to `tcdrain`,
/// which blocks until every byte has physically left the wire (~2.4 ms per line
/// at 115200 baud). Draining after every line serializes transmission with our
/// read/processing so the wire sits idle between lines, GRBL's planner starves
/// and the machine decelerates to a stop between segments (moving far slower
/// than the commanded feed). Writing to the OS TX buffer and letting it
/// transmit in the background keeps GRBL's RX buffer full; the `ok` handshake
/// still guarantees every line was received before the job completes.
fn write_stream_line(transport: &mut dyn Transport, line: &str) -> Result<(), String> {
    let payload = format!("{line}\n");
    transport
        .write_all(payload.as_bytes())
        .map_err(|err| err.to_string())
}

fn write_realtime(transport: &mut dyn Transport, byte: u8) -> Result<(), String> {
    transport.write_all(&[byte]).map_err(|err| err.to_string())?;
    transport.flush().map_err(|err| err.to_string())
}

/// After a soft reset (0x18), FluidNC/GRBL enters Alarm and rejects G-code with
/// error:9 until unlocked. Wait for the welcome banner, then send `$X`.
fn recover_after_soft_reset(
    transport: &mut dyn Transport,
    app: Option<&AppHandle>,
    line_event: &str,
) -> Result<(), String> {
    thread::sleep(Duration::from_millis(300));
    drain_input(transport, 900);

    if let Some(app) = app {
        let _ = app.emit(line_event, "> $X".to_string());
    }
    write_line(transport, "$X")?;
    match app {
        Some(app) => match read_until_ok_or_error(transport, app, line_event) {
            Ok(_) => Ok(()),
            Err(err) => {
                // Already unlocked / idle is fine; do not fail abort/reset paths —
                // the next stream start also checks Alarm.
                let _ = app.emit(line_event, format!("unlock after reset: {err}"));
                Ok(())
            }
        },
        None => {
            // Drain until ok/error without UI events.
            let mut timeouts = 0u32;
            loop {
                let line = match read_line(transport, LINE_READ_TIMEOUT)? {
                    Some(l) => l,
                    None => {
                        timeouts += 1;
                        if timeouts >= MAX_EMPTY_READS {
                            return Ok(());
                        }
                        continue;
                    }
                };
                timeouts = 0;
                if line.is_empty() {
                    continue;
                }
                if line.starts_with("ok") || line.starts_with("error:") {
                    return Ok(());
                }
            }
        }
    }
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

fn query_status_blocking(slot: &mut ConnectionSlot) -> Result<GrblStatus, String> {
    drain_input(slot.transport.as_mut(), 50);
    write_realtime(slot.transport.as_mut(), b'?')?;

    for _ in 0..STATUS_READ_ATTEMPTS {
        let line = match read_line(slot.transport.as_mut(), Duration::from_millis(250))? {
            Some(l) => l,
            None => continue,
        };
        if line.contains('<') {
            let status = parse_status(&line, &mut slot.last_wco);
            if !status.state.is_empty() && status.state != "Unknown" {
                return Ok(status);
            }
        }
    }

    Err("GRBL status query timeout".into())
}

fn read_until_ok_or_error(
    transport: &mut dyn Transport,
    app: &AppHandle,
    event_name: &str,
) -> Result<String, String> {
    let lines = read_until_ok_or_error_collect(transport, app, event_name)?;
    Ok(lines
        .last()
        .cloned()
        .unwrap_or_else(|| "ok".to_string()))
}

fn read_until_ok_or_error_collect(
    transport: &mut dyn Transport,
    app: &AppHandle,
    event_name: &str,
) -> Result<Vec<String>, String> {
    let mut collected = Vec::new();
    let mut timeouts = 0u32;

    loop {
        let maybe_line = read_line(transport, LINE_READ_TIMEOUT)?;
        let line = match maybe_line {
            Some(l) => l,
            None => {
                timeouts += 1;
                if timeouts >= MAX_EMPTY_READS {
                    return Err("GRBL response timeout".into());
                }
                continue;
            }
        };

        timeouts = 0;

        if line.is_empty() {
            collected.push(line);
            continue;
        }

        let _ = app.emit(event_name, line.clone());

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

/// Read a single line from the transport.
/// Returns `Ok(Some(line))` when a line terminator was received (line may be empty),
/// `Ok(None)` when a timeout occurred without reading any data.
fn read_line(transport: &mut dyn Transport, timeout: Duration) -> Result<Option<String>, String> {
    let previous_timeout = transport.timeout();
    transport.set_timeout(timeout).map_err(|err| err.to_string())?;

    let mut collected = String::new();
    let mut buffer = [0u8; 1];
    let mut got_data = false;

    loop {
        match transport.read(&mut buffer) {
            Ok(0) => break,
            Ok(_) => {
                got_data = true;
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

    if got_data {
        Ok(Some(collected.trim_end().to_string()))
    } else {
        Ok(None)
    }
}

fn parse_status(raw: &str, wco_cache: &mut Option<[f64; 3]>) -> GrblStatus {
    let start = raw.find('<').unwrap_or(0);
    let end = raw.rfind('>').map(|index| index + 1).unwrap_or(raw.len());
    let slice = &raw[start..end];
    let trimmed = slice.trim_matches(|c| c == '<' || c == '>');
    let mut parts = trimmed.split('|');
    let state = parts.next().unwrap_or("Unknown").to_string();

    let mut mpos = None;
    let mut wpos = None;
    let mut wco = None;
    let mut sd = None;

    for part in parts {
        if let Some(values) = part.strip_prefix("MPos:") {
            mpos = parse_coords(values);
        } else if let Some(values) = part.strip_prefix("WPos:") {
            wpos = parse_coords(values);
        } else if let Some(values) = part.strip_prefix("WCO:") {
            wco = parse_coords(values);
        } else if let Some(values) = part.strip_prefix("SD:") {
            sd = values
                .split(',')
                .next()
                .and_then(|v| v.trim().parse::<f64>().ok());
        }
    }

    if let Some(offset) = wco {
        *wco_cache = Some(offset);
    }
    if wpos.is_none() {
        if let Some(m) = mpos {
            let offset = wco.or(*wco_cache);
            if let Some(o) = offset {
                wpos = Some([m[0] - o[0], m[1] - o[1], m[2] - o[2]]);
            }
        }
    }

    GrblStatus { state, mpos, wpos, sd }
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

// ─── XModem-CRC sender (128-byte blocks) ────────────────────────────────────

const XMODEM_SOH: u8 = 0x01;
const XMODEM_EOT: u8 = 0x04;
const XMODEM_ACK: u8 = 0x06;
const XMODEM_NAK: u8 = 0x15;
const XMODEM_CAN: u8 = 0x18;
const XMODEM_CTRLZ: u8 = 0x1A;
const XMODEM_BLOCK_SIZE: usize = 128;
const XMODEM_MAX_RETRIES: u32 = 10;
const XMODEM_BYTE_TIMEOUT: Duration = Duration::from_secs(3);

fn crc16_ccitt(data: &[u8]) -> u16 {
    let mut crc: u16 = 0;
    for &byte in data {
        crc ^= (byte as u16) << 8;
        for _ in 0..8 {
            if crc & 0x8000 != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

fn xmodem_read_byte(transport: &mut dyn Transport, timeout: Duration) -> Result<Option<u8>, String> {
    let prev = transport.timeout();
    transport.set_timeout(timeout).map_err(|e| e.to_string())?;
    let mut buf = [0u8; 1];
    let result = match transport.read(&mut buf) {
        Ok(1) => Ok(Some(buf[0])),
        Ok(_) => Ok(None),
        Err(e) if is_timeout(&e) => Ok(None),
        Err(e) => Err(e.to_string()),
    };
    transport.set_timeout(prev).map_err(|e| e.to_string())?;
    result
}

/// Send `data` to the controller via XModem-CRC (128-byte blocks).
/// The caller must have already sent `$Xmodem/Receive=<path>\n` and
/// drained the command echo/ok. Progress (bytes sent / total) is emitted on
/// `progress_event`, throttled to ~10 Hz plus a final 100% event.
fn xmodem_send(
    transport: &mut dyn Transport,
    data: &[u8],
    app: &AppHandle,
    progress_event: &str,
) -> Result<(), String> {
    // Wait for the receiver to send 'C' (CRC mode handshake).
    let mut got_c = false;
    for _ in 0..60 {
        match xmodem_read_byte(transport, Duration::from_secs(1))? {
            Some(b'C') => { got_c = true; break; }
            Some(XMODEM_NAK) => {
                return Err("XModem: receiver requested checksum mode, only CRC is supported".into());
            }
            Some(XMODEM_CAN) => {
                return Err("XModem: receiver cancelled transfer".into());
            }
            _ => continue,
        }
    }
    if !got_c {
        return Err("XModem: timeout waiting for receiver 'C' handshake".into());
    }

    let total_blocks = (data.len() + XMODEM_BLOCK_SIZE - 1) / XMODEM_BLOCK_SIZE;
    let total = data.len();
    let mut seq: u8 = 1;
    let mut last_progress = Instant::now() - Duration::from_millis(200);

    for block_idx in 0..total_blocks.max(1) {
        let start = block_idx * XMODEM_BLOCK_SIZE;
        let end = (start + XMODEM_BLOCK_SIZE).min(data.len());
        let mut block = [XMODEM_CTRLZ; XMODEM_BLOCK_SIZE];
        if start < data.len() {
            block[..end - start].copy_from_slice(&data[start..end]);
        }

        let crc = crc16_ccitt(&block);

        let mut packet = Vec::with_capacity(3 + XMODEM_BLOCK_SIZE + 2);
        packet.push(XMODEM_SOH);
        packet.push(seq);
        packet.push(!seq);
        packet.extend_from_slice(&block);
        packet.push((crc >> 8) as u8);
        packet.push((crc & 0xFF) as u8);

        let mut retries = 0;
        loop {
            transport.write_all(&packet).map_err(|e| e.to_string())?;
            transport.flush().map_err(|e| e.to_string())?;

            match xmodem_read_byte(transport, XMODEM_BYTE_TIMEOUT)? {
                Some(XMODEM_ACK) => break,
                Some(XMODEM_CAN) => {
                    return Err("XModem: receiver cancelled transfer".into());
                }
                Some(XMODEM_NAK) | None => {
                    retries += 1;
                    if retries >= XMODEM_MAX_RETRIES {
                        transport.write_all(&[XMODEM_CAN, XMODEM_CAN, XMODEM_CAN])
                            .map_err(|e| e.to_string())?;
                        return Err(format!(
                            "XModem: block {} failed after {} retries",
                            seq, XMODEM_MAX_RETRIES
                        ));
                    }
                }
                Some(other) => {
                    retries += 1;
                    if retries >= XMODEM_MAX_RETRIES {
                        return Err(format!("XModem: unexpected byte 0x{:02X}", other));
                    }
                }
            }
        }

        seq = seq.wrapping_add(1);

        let sent = end.min(total);
        if last_progress.elapsed() >= Duration::from_millis(100) || block_idx + 1 == total_blocks {
            last_progress = Instant::now();
            let _ = app.emit(progress_event, UploadProgress { sent, total });
        }
    }

    // Send EOT, wait for ACK
    for _ in 0..XMODEM_MAX_RETRIES {
        transport.write_all(&[XMODEM_EOT]).map_err(|e| e.to_string())?;
        transport.flush().map_err(|e| e.to_string())?;
        match xmodem_read_byte(transport, XMODEM_BYTE_TIMEOUT)? {
            Some(XMODEM_ACK) => return Ok(()),
            Some(XMODEM_NAK) => continue,
            _ => continue,
        }
    }

    Err("XModem: EOT not acknowledged".into())
}

#[tauri::command]
pub async fn grbl_upload_localfs(
    handle: String,
    filename: String,
    data: Vec<u8>,
    app: AppHandle,
    state: State<'_, GrblState>,
) -> Result<(), String> {
    let slot = state.get_slot(&handle)?;
    let event_name = format!("grbl-line:{}", sanitize_event_handle(&handle));
    let progress_event = format!("grbl-upload-progress:{}", sanitize_event_handle(&handle));
    spawn_blocking(move || {
        let mut guard = slot.lock().map_err(|_| "lock poisoned".to_string())?;
        let transport = guard.transport.as_mut();

        drain_input(transport, 30);

        let dest = if filename.starts_with('/') {
            filename.clone()
        } else {
            format!("/localfs/{}", filename)
        };

        write_line(transport, &format!("$Xmodem/Receive={}", dest))?;
        let _ = app.emit(&event_name, format!("> $Xmodem/Receive={}", dest));

        let drain_deadline = Instant::now() + Duration::from_millis(500);
        while Instant::now() < drain_deadline {
            match read_line(transport, Duration::from_millis(200))? {
                Some(line) => {
                    let _ = app.emit(&event_name, line.clone());
                    if line.starts_with("error:") {
                        return Err(format!("XModem command rejected: {}", line));
                    }
                }
                None => break,
            }
        }

        xmodem_send(transport, &data, &app, &progress_event)?;

        let _ = app.emit(&event_name, format!("Upload complete: {}", dest));

        for _ in 0..20 {
            match read_line(transport, Duration::from_millis(200))? {
                Some(line) if !line.is_empty() => {
                    let _ = app.emit(&event_name, line);
                }
                _ => break,
            }
        }

        Ok(())
    })
    .await
    .map_err(|err| err.to_string())?
}
