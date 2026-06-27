import type { TranslateFn } from "../../i18n/types";

export type BoardViewMode = "top" | "bottom" | "layers";

export function viewModeLabel(mode: BoardViewMode, t: TranslateFn): string {
  return t(`viewMode.${mode}`);
}
