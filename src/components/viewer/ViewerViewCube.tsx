import { useEffect, useMemo } from "react";

import { useI18n } from "../../i18n";
import type { ViewCubeLabels } from "../../lib/viewer/board3d/viewCubeHud";

interface ViewerViewCubeProps {
  onHome: () => void;
  onLabels: (labels: ViewCubeLabels) => void;
}

export function ViewerViewCube({ onHome, onLabels }: ViewerViewCubeProps) {
  const { t } = useI18n();

  const labels = useMemo<ViewCubeLabels>(
    () => ({
      top: t("viewer.viewTop"),
      bottom: t("viewer.viewBottom"),
      front: t("viewer.viewFront"),
      back: t("viewer.viewBack"),
      left: t("viewer.viewLeft"),
      right: t("viewer.viewRight"),
    }),
    [t],
  );

  useEffect(() => {
    onLabels(labels);
  }, [labels, onLabels]);

  return (
    <div className="viewer-nav-gizmo" role="group" aria-label={t("viewer.viewCube")}>
      <button
        type="button"
        className="viewer-nav-gizmo__home"
        title={t("viewer.viewHome")}
        aria-label={t("viewer.viewHome")}
        onClick={() => onHome()}
      >
        <IconHome />
      </button>
    </div>
  );
}

function IconHome() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9 21v-7h6v7" />
    </svg>
  );
}
