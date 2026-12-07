import { qrSvgPath } from "../../lib/qr-svg.ts";

export function pairingQr(origin: string, code: string) {
  const url = new URL(origin);
  // Loopback points at the device scanning the code, not at this computer.
  if (url.hostname === "127.0.0.1") return null;
  // Fragments stay in the browser; the HTTP request does not contain the code.
  url.hash = `pair=${code}`;
  return qrSvgPath(url.toString());
}
