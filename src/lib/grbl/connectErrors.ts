import type { TranslateFn } from "../../i18n/types";

export function mapGrblConnectError(err: unknown, t: TranslateFn): string {
  if (!(err instanceof Error)) {
    return t("machine.connectError");
  }

  const message = err.message.trim();
  const lower = message.toLowerCase();

  if (lower.includes("grbl status") || lower.includes("response timeout")) {
    return t("machine.connectNoResponse");
  }

  if (
    lower.includes("no such file") ||
    lower.includes("not found") ||
    lower.includes("could not find")
  ) {
    return t("machine.connectNoDevice");
  }

  if (lower.includes("busy") || lower.includes("access denied") || lower.includes("permission")) {
    return t("machine.connectPortOpenFailed", { detail: message });
  }

  return t("machine.connectPortOpenFailed", { detail: message });
}
