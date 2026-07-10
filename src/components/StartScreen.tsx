import { useEffect, useMemo, useState } from "react";

import type { SampleProject } from "../lib/gerber/loadSamples";
import { sampleDisplayName } from "../lib/gerber/sampleMenu";
import {
  getCachedSampleThumbnail,
  loadSampleThumbnail,
  seedSampleThumbnail,
} from "../lib/gerber/sampleThumbnails";
import type { RecentProjectMeta } from "../lib/project/recentProjects";
import { useI18n } from "../i18n";

type StartSideTab = "recent" | "samples";

interface StartScreenProps {
  loading: boolean;
  samples: SampleProject[];
  recentProjects: RecentProjectMeta[];
  onFiles: (files: FileList | null) => void;
  onLoadSample: (sampleId: string) => void;
  onOpenRecent: (id: string) => void;
  onRemoveRecent: (id: string) => void;
  onOpenProject: () => void;
}

function formatRelative(timestamp: number, locale: string): string {
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const ranges: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
  ];
  for (const [unit, secondsInUnit] of ranges) {
    if (Math.abs(seconds) >= secondsInUnit) {
      return rtf.format(Math.round(seconds / secondsInUnit), unit);
    }
  }
  return rtf.format(Math.round(seconds), "second");
}

function sampleIdFromRecent(recent: RecentProjectMeta): string | null {
  if (recent.kind !== "sample") {
    return null;
  }
  return recent.id.startsWith("sample:") ? recent.id.slice("sample:".length) : recent.id;
}

export function StartScreen({
  loading,
  samples,
  recentProjects,
  onFiles,
  onLoadSample,
  onOpenRecent,
  onRemoveRecent,
  onOpenProject,
}: StartScreenProps) {
  const { t, locale } = useI18n();
  const [dragOver, setDragOver] = useState(false);
  const [sideTab, setSideTab] = useState<StartSideTab>(() =>
    recentProjects.length > 0 || samples.length === 0 ? "recent" : "samples",
  );
  const [sampleThumbs, setSampleThumbs] = useState<Record<string, string>>({});

  const patternSamples = useMemo(
    () => samples.filter((sample) => sample.kind === "pattern"),
    [samples],
  );
  const fileSamples = useMemo(
    () => samples.filter((sample) => sample.kind === "file"),
    [samples],
  );
  const sampleIds = useMemo(() => samples.map((sample) => sample.id), [samples]);

  // Prefer thumbnails already captured when the sample was opened as a recent project.
  useEffect(() => {
    const seeded: Record<string, string> = {};
    for (const recent of recentProjects) {
      const sampleId = sampleIdFromRecent(recent);
      if (!sampleId || !recent.thumbnail) {
        continue;
      }
      seedSampleThumbnail(sampleId, recent.thumbnail);
      seeded[sampleId] = recent.thumbnail;
    }
    if (Object.keys(seeded).length === 0) {
      return;
    }
    setSampleThumbs((prev) => ({ ...seeded, ...prev }));
  }, [recentProjects]);

  // Lazily render missing sample previews while the Samples tab is open.
  useEffect(() => {
    if (sideTab !== "samples" || sampleIds.length === 0) {
      return;
    }

    let cancelled = false;

    void (async () => {
      for (const sampleId of sampleIds) {
        if (cancelled) {
          return;
        }
        const cached = getCachedSampleThumbnail(sampleId);
        if (cached) {
          setSampleThumbs((prev) => (prev[sampleId] ? prev : { ...prev, [sampleId]: cached }));
          continue;
        }
        if (cached === null) {
          continue;
        }
        const thumb = await loadSampleThumbnail(sampleId);
        if (cancelled || !thumb) {
          continue;
        }
        setSampleThumbs((prev) => ({ ...prev, [sampleId]: thumb }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sideTab, sampleIds]);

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

      <div className="start-layout">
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

          <div className="start-actions">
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

            <button
              type="button"
              className="start-link-btn"
              onClick={onOpenProject}
              disabled={loading}
            >
              <IconProject />
              <span>{t("start.openProject")}</span>
            </button>
          </div>
        </div>

        <div className="start-recents">
          <div className="start-side-tabs" role="tablist" aria-label={t("start.sideTabs")}>
            <button
              type="button"
              role="tab"
              id="start-tab-recent"
              className={`start-side-tabs__btn${sideTab === "recent" ? " start-side-tabs__btn--active" : ""}`}
              aria-selected={sideTab === "recent"}
              aria-controls="start-panel-recent"
              onClick={() => setSideTab("recent")}
            >
              {t("start.recentTitle")}
            </button>
            {samples.length > 0 ? (
              <button
                type="button"
                role="tab"
                id="start-tab-samples"
                className={`start-side-tabs__btn${sideTab === "samples" ? " start-side-tabs__btn--active" : ""}`}
                aria-selected={sideTab === "samples"}
                aria-controls="start-panel-samples"
                onClick={() => setSideTab("samples")}
              >
                {t("toolbar.samplesMenu")}
              </button>
            ) : null}
          </div>

          {sideTab === "recent" ? (
            <div
              className="start-side-panel"
              role="tabpanel"
              id="start-panel-recent"
              aria-labelledby="start-tab-recent"
            >
              {recentProjects.length === 0 ? (
                <div className="start-recents__empty">
                  <p>{t("start.recentEmpty")}</p>
                  <span>{t("start.recentEmptyHint")}</span>
                </div>
              ) : (
                <ul className="start-recents__grid">
                  {recentProjects.map((recent) => (
                    <li key={recent.id}>
                      <button
                        type="button"
                        className="recent-card"
                        onClick={() => onOpenRecent(recent.id)}
                        disabled={loading}
                      >
                        <div className="recent-card__thumb">
                          {recent.thumbnail ? (
                            <img src={recent.thumbnail} alt="" loading="lazy" />
                          ) : (
                            <div className="recent-card__thumb-fallback" aria-hidden>
                              <IconBoard />
                            </div>
                          )}
                          {recent.kind === "sample" ? (
                            <span className="recent-card__badge">{t("start.sampleBadge")}</span>
                          ) : null}
                        </div>
                        <div className="recent-card__body">
                          <span className="recent-card__name" title={recent.name}>
                            {recent.name}
                          </span>
                          <span className="recent-card__meta">
                            {t("start.layers", { count: recent.layerCount })} ·{" "}
                            {formatRelative(recent.updatedAt, locale)}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        className="recent-card__remove"
                        aria-label={t("start.removeRecent")}
                        title={t("start.removeRecent")}
                        onClick={() => onRemoveRecent(recent.id)}
                      >
                        <IconClose />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div
              className="start-side-panel"
              role="tabpanel"
              id="start-panel-samples"
              aria-labelledby="start-tab-samples"
            >
              <div className="start-samples">
                {patternSamples.length > 0 ? (
                  <div className="start-samples__group">
                    <span className="start-samples__group-label">{t("patterns.testPatterns")}</span>
                    <ul className="start-samples__list">
                      {patternSamples.map((sample) => (
                        <li key={sample.id}>
                          <SampleCard
                            label={sampleDisplayName(sample, t)}
                            kindLabel={t("start.patternBadge")}
                            thumbnail={sampleThumbs[sample.id]}
                            disabled={loading}
                            onOpen={() => onLoadSample(sample.id)}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {fileSamples.length > 0 ? (
                  <div className="start-samples__group">
                    <span className="start-samples__group-label">{t("patterns.examples")}</span>
                    <ul className="start-samples__list">
                      {fileSamples.map((sample) => (
                        <li key={sample.id}>
                          <SampleCard
                            label={sampleDisplayName(sample, t)}
                            kindLabel={t("start.sampleBadge")}
                            thumbnail={sampleThumbs[sample.id]}
                            disabled={loading}
                            onOpen={() => onLoadSample(sample.id)}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function SampleCard({
  label,
  kindLabel,
  thumbnail,
  disabled,
  onOpen,
}: {
  label: string;
  kindLabel: string;
  thumbnail?: string;
  disabled: boolean;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="sample-card" disabled={disabled} onClick={onOpen}>
      <div className="sample-card__thumb" aria-hidden>
        {thumbnail ? <img src={thumbnail} alt="" loading="lazy" /> : <IconBeaker />}
      </div>
      <div className="sample-card__body">
        <span className="sample-card__name" title={label}>
          {label}
        </span>
        <span className="sample-card__meta">{kindLabel}</span>
      </div>
    </button>
  );
}

function IconProject() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

function IconBeaker() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M9 3h6M10 3v6L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" strokeLinejoin="round" />
    </svg>
  );
}

function IconBoard() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8" cy="8" r="1.2" />
      <circle cx="16" cy="16" r="1.2" />
      <path d="M8 8h6a2 2 0 0 1 2 2v6" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
    </svg>
  );
}
