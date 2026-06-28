import { useState } from "react";

import type { SampleProject } from "../lib/gerber/loadSamples";
import { useI18n } from "../i18n";
import { Menu } from "./ui/Menu";
import { buildSampleMenuItem } from "../lib/gerber/sampleMenu";

interface StartScreenProps {
  loading: boolean;
  samples: SampleProject[];
  onFiles: (files: FileList | null) => void;
  onLoadSample: (sampleId: string) => void;
}

export function StartScreen({ loading, samples, onFiles, onLoadSample }: StartScreenProps) {
  const { t } = useI18n();
  const [dragOver, setDragOver] = useState(false);

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragOver(false);
    onFiles(event.dataTransfer.files);
  }

  return (
    <section
      className={`start-screen ${dragOver ? "drag-over" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <div className="start-screen-grid" aria-hidden />

      <div className="start-dropzone">
        <div className="start-icon" aria-hidden>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 16V4m0 0L8 8m4-4 4 4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <h2>{t("start.title")}</h2>
        <p className="start-hint">{t("start.hint")}</p>
        <p className="start-subhint">{t("start.subhint")}</p>

        <label className="start-button">
          <input
            type="file"
            multiple
            hidden
            accept=".gbr,.gtl,.gbl,.gko,.gts,.gbs,.gto,.gbo,.drl,.GTL,.GBL,.GKO,.GTS,.GBS,.GTO,.GBO,.DRL"
            onChange={(event) => onFiles(event.target.files)}
          />
          {loading ? t("common.loading") : t("start.pickFiles")}
        </label>

        {samples.length > 0 ? (
          <Menu
            align="center"
            triggerClassName="start-link"
            ariaLabel={t("toolbar.samplesMenu")}
            trigger={
              <>
                <span>{t("start.loadSample")}</span>
                <IconChevronDown />
              </>
            }
            items={[buildSampleMenuItem(samples, onLoadSample, loading, t)]}
          />
        ) : null}
      </div>
    </section>
  );
}

function IconChevronDown() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
