export type BoardViewMode = "top" | "bottom" | "layers";

export function viewModeLabel(mode: BoardViewMode): string {
  switch (mode) {
    case "top":
      return "Верх";
    case "bottom":
      return "Низ";
    case "layers":
      return "Слои";
  }
}
