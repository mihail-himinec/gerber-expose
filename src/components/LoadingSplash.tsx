import { useI18n } from "../i18n";
import type { GerberLoadPhase } from "../lib/gerber/loadGerber";

export type LoadingPhase = GerberLoadPhase | "preparing" | "fetchingSamples";

interface LoadingSplashProps {
  phase: LoadingPhase;
  fileCount?: number;
  sampleLoad?: boolean;
}

export function LoadingSplash({ phase, fileCount }: LoadingSplashProps) {
  const { t } = useI18n();

  return (
    <div
      className="load-splash"
      role="dialog"
      aria-modal="true"
      aria-busy="true"
      aria-labelledby="load-splash-title"
      aria-describedby="load-splash-phase"
    >
      <div className="load-splash__card">
        <span className="load-splash__spinner" aria-hidden="true" />

        <h2 id="load-splash-title" className="load-splash__title">
          {t("load.title")}
        </h2>

        <p id="load-splash-phase" className="load-splash__phase">
          {t(`load.${phase}`)}
          {fileCount && phase === "reading"
            ? ` · ${t("load.fileCount", { count: fileCount })}`
            : null}
        </p>
      </div>
    </div>
  );
}
