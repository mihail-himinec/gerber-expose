import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface GrblStatus {
  state: string;
  mpos?: [number, number, number];
  wpos?: [number, number, number];
  /** SD-card job progress percent (FluidNC `SD:<percent>`); null when not running from SD. */
  sd?: number | null;
}

export interface StreamProgress {
  sent: number;
  total: number;
  line: string;
  response?: string;
}

export interface StreamState {
  streaming: boolean;
  paused: boolean;
  sent: number;
  total: number;
}

export interface UploadProgress {
  sent: number;
  total: number;
}

export async function listSerialPorts(): Promise<string[]> {
  return invoke<string[]>("list_serial_ports");
}

/**
 * Tauri event names only allow alphanumeric, `-`, `/`, `:`, `_`.
 * Port names on macOS contain dots so we replace disallowed chars with `_`.
 */
function sanitizeEventHandle(handle: string): string {
  return handle.replace(/[^a-zA-Z0-9\-/:_]/g, "_");
}

export async function grblConnect(handle: string, port: string, baud = 115200): Promise<void> {
  await invoke("grbl_connect", { handle, port, baud });
}

/** GRBL over Wi-Fi via a TCP/telnet bridge (ESP8266/ESP32, default port 23). */
export async function grblConnectTcp(handle: string, host: string, port = 23): Promise<void> {
  await invoke("grbl_connect_tcp", { handle, host, port });
}

export async function grblDisconnect(handle: string): Promise<void> {
  await invoke("grbl_disconnect", { handle });
}

export async function grblIsConnected(handle: string): Promise<boolean> {
  return invoke<boolean>("grbl_is_connected", { handle });
}

export async function grblSend(handle: string, line: string, waitForOk = true): Promise<string> {
  return invoke<string>("grbl_send", { handle, line, waitForOk });
}

export async function grblSendCollect(handle: string, line: string): Promise<string[]> {
  return invoke<string[]>("grbl_send_collect", { handle, line });
}

/** GRBL real-time command byte (e.g. 0x85 jog cancel). */
export async function grblRealtime(handle: string, byte: number): Promise<void> {
  await invoke("grbl_realtime", { handle, byte });
}

export async function onGrblUploadProgress(
  handle: string,
  callback: (progress: UploadProgress) => void,
): Promise<UnlistenFn> {
  return listen<UploadProgress>(
    `grbl-upload-progress:${sanitizeEventHandle(handle)}`,
    (event) => {
      callback(event.payload);
    },
  );
}

/** Upload a file to the controller's localfs via XModem. */
export async function grblUploadLocalfs(
  handle: string,
  filename: string,
  data: Uint8Array,
  onProgress?: (progress: UploadProgress) => void,
): Promise<void> {
  const unlisten = onProgress ? await onGrblUploadProgress(handle, onProgress) : null;
  try {
    await invoke("grbl_upload_localfs", { handle, filename, data: Array.from(data) });
  } finally {
    await unlisten?.();
  }
}

export async function grblJogCancel(handle: string): Promise<void> {
  await grblRealtime(handle, 0x85);
}

export async function grblSoftReset(handle: string): Promise<void> {
  await invoke("grbl_soft_reset", { handle });
}

export async function grblUnlock(handle: string): Promise<string> {
  return grblSend(handle, "$X");
}

export async function grblQueryStatus(handle: string): Promise<GrblStatus> {
  return invoke<GrblStatus>("grbl_query_status", { handle });
}

export async function grblGetStreamState(handle: string): Promise<StreamState> {
  return invoke<StreamState>("grbl_get_stream_state", { handle });
}

export async function onGrblStreamProgress(
  handle: string,
  callback: (progress: StreamProgress) => void,
): Promise<UnlistenFn> {
  return listen<StreamProgress>(
    `grbl-stream-progress:${sanitizeEventHandle(handle)}`,
    (event) => {
      callback(event.payload);
    },
  );
}

export async function grblStreamGcode(
  handle: string,
  gcode: string,
  onProgress: (progress: StreamProgress) => void,
): Promise<void> {
  const unlisten = await onGrblStreamProgress(handle, onProgress);

  try {
    await invoke("grbl_stream_gcode", { handle, gcode });
  } finally {
    await unlisten();
  }
}

export async function grblAbortStream(handle: string): Promise<void> {
  await invoke("grbl_abort_stream", { handle });
}

/** Feed-hold the running stream (`!`). Laser is disabled while held. */
export async function grblPauseStream(handle: string): Promise<void> {
  await invoke("grbl_pause_stream", { handle });
}

/** Resume a feed-held stream (`~`). */
export async function grblResumeStream(handle: string): Promise<void> {
  await invoke("grbl_resume_stream", { handle });
}

type LineCallback = (line: string) => void;

interface LineChannel {
  callbacks: Set<LineCallback>;
  unlisten: UnlistenFn | null;
  ready: Promise<void>;
}

const lineChannels = new Map<string, LineChannel>();

function lineEventName(handle: string): string {
  return `grbl-line:${sanitizeEventHandle(handle)}`;
}

/** One native Tauri listener per handle; fan-out to subscribers. */
export function onGrblLine(handle: string, callback: LineCallback): Promise<UnlistenFn> {
  const key = sanitizeEventHandle(handle);
  let channel = lineChannels.get(key);

  if (!channel) {
    const callbacks = new Set<LineCallback>();
    let unlisten: UnlistenFn | null = null;
    const ready = listen<string>(lineEventName(handle), (event) => {
      for (const cb of callbacks) {
        cb(event.payload);
      }
    }).then((fn) => {
      unlisten = fn;
    });

    channel = { callbacks, unlisten, ready };
    lineChannels.set(key, channel);
  }

  channel.callbacks.add(callback);

  return channel.ready.then(() => {
    return () => {
      channel!.callbacks.delete(callback);
      if (channel!.callbacks.size === 0 && channel!.unlisten) {
        void channel!.unlisten();
        lineChannels.delete(key);
      }
    };
  });
}
