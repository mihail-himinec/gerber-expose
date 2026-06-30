const USB_PORT_RE = /usb(modem|serial)|wchusbserial|ttyusb|ttyacm|serial/i;
const IGNORED_PORT_RE = /bluetooth-incoming|debug-console|modem/i;

export function isLikelyGrblPort(port: string): boolean {
  if (IGNORED_PORT_RE.test(port)) {
    return false;
  }
  return USB_PORT_RE.test(port);
}

export function pickDefaultSerialPort(ports: string[]): string {
  const usbPort = ports.find(isLikelyGrblPort);
  if (usbPort) {
    return usbPort;
  }
  const nonIgnored = ports.find((port) => !IGNORED_PORT_RE.test(port));
  return nonIgnored ?? "";
}

export function hasLikelyGrblPort(ports: string[]): boolean {
  return ports.some(isLikelyGrblPort);
}
