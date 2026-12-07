import { useEffect, useMemo } from "react";

import { useI18n } from "../../i18n";
import type { ViewCubeLabels } from "../../lib/viewer/board3d/viewCubeHud";

interface ViewerViewCubeProps {
  onLabels: (labels: ViewCubeLabels) => void;
}

/** Keeps view-cube face labels in sync with the locale (cube itself is WebGL). */
export function ViewerViewCube({ onLabels }: ViewerViewCubeProps) {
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

  return null;
}
