import { useI18n } from "../i18n";
import type { GerberLoadPhase } from "../lib/gerber/loadGerber";

export type LoadingPhase = GerberLoadPhase | "preparing" | "fetchingSamples";

const FILE_LOAD_STEPS: GerberLoadPhase[] = ["reading", "plotting", "rendering"];
const SAMPLE_LOAD_STEPS: LoadingPhase[] = ["fetchingSamples", ...FILE_LOAD_STEPS];

interface LoadingSplashProps {
  phase: LoadingPhase;
  fileCount?: number;
  sampleLoad?: boolean;
}

function phaseIndex(steps: LoadingPhase[], phase: LoadingPhase): number {
  if (phase === "preparing") {
    return 0;
  }
  const index = steps.indexOf(phase);
  return index >= 0 ? index : steps.length - 1;
}

export function LoadingSplash({ phase, fileCount, sampleLoad = false }: LoadingSplashProps) {
  const { t } = useI18n();
  const steps = sampleLoad ? SAMPLE_LOAD_STEPS : FILE_LOAD_STEPS;
  const activeIndex = phaseIndex(steps, phase);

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

        <ol className="load-splash__steps">
          {steps.map((step, index) => {
            const done = index < activeIndex;
            const active = index === activeIndex;
            return (
              <li
                key={step}
                className={`load-splash__step${
                  done ? " load-splash__step--done" : active ? " load-splash__step--active" : ""
                }`}
              >
                <span className="load-splash__step-marker" aria-hidden="true">
                  {done ? "✓" : active ? "●" : "○"}
                </span>
                <span>{t(`load.${step}`)}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
