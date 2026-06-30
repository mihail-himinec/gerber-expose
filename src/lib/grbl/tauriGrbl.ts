import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface GrblStatus {
  state: string;
  mpos?: [number, number, number];
  wpos?: [number, number, number];
}

export interface StreamProgress {
  sent: number;
  total: number;
  line: string;
  response?: string;
}

export async function listSerialPorts(): Promise<string[]> {
  return invoke<string[]>("list_serial_ports");
}

export async function grblConnect(port: string, baud = 115200): Promise<void> {
  await invoke("grbl_connect", { port, baud });
}

/** GRBL over Wi-Fi via a TCP/telnet bridge (ESP8266/ESP32, default port 23). */
export async function grblConnectTcp(host: string, port = 23): Promise<void> {
  await invoke("grbl_connect_tcp", { host, port });
}

export async function grblDisconnect(): Promise<void> {
  await invoke("grbl_disconnect");
}

export async function grblIsConnected(): Promise<boolean> {
  return invoke<boolean>("grbl_is_connected");
}

export async function grblSend(line: string, waitForOk = true): Promise<string> {
  return invoke<string>("grbl_send", { line, waitForOk });
}

export async function grblSendCollect(line: string): Promise<string[]> {
  return invoke<string[]>("grbl_send_collect", { line });
}

/** GRBL real-time command byte (e.g. 0x85 jog cancel). */
export async function grblRealtime(byte: number): Promise<void> {
  await invoke("grbl_realtime", { byte });
}

export async function grblJogCancel(): Promise<void> {
  await grblRealtime(0x85);
}

export async function grblSoftReset(): Promise<void> {
  await invoke("grbl_soft_reset");
}

export async function grblUnlock(): Promise<string> {
  return grblSend("$X");
}

export async function grblQueryStatus(): Promise<GrblStatus> {
  return invoke<GrblStatus>("grbl_query_status");
}

export async function grblStreamGcode(
  gcode: string,
  onProgress: (progress: StreamProgress) => void,
): Promise<void> {
  const unlisten = await listen<StreamProgress>("grbl-stream-progress", (event) => {
    onProgress(event.payload);
  });

  try {
    await invoke("grbl_stream_gcode", { gcode });
  } finally {
    await unlisten();
  }
}

export async function grblAbortStream(): Promise<void> {
  await invoke("grbl_abort_stream");
}

/** Feed-hold the running stream (`!`). Laser is disabled while held. */
export async function grblPauseStream(): Promise<void> {
  await invoke("grbl_pause_stream");
}

/** Resume a feed-held stream (`~`). */
export async function grblResumeStream(): Promise<void> {
  await invoke("grbl_resume_stream");
}

export function onGrblLine(callback: (line: string) => void): Promise<UnlistenFn> {
  return listen<string>("grbl-line", (event) => callback(event.payload));
}
