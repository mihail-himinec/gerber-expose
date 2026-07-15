import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import type { GcodeJob } from "../lib/cam/gcode";
import type { SdCardEntry, SdCardInfo } from "../lib/machine/driver";
import { getGcodeFile, type StoredGcodeFileMeta } from "../lib/gcode/storage";
import { useI18n } from "../i18n";

type JobsTab = "internal" | "sd";
type SortKey = "name" | "modified" | "lines";
type SortDir = "asc" | "desc";
type SdSortKey = "name" | "size";

export interface MachineJobBinding {
  streaming: boolean;
  paused: boolean;
  canPause: boolean;
  /** Machine cannot accept a new run (offline / busy / no stream). */
  runDisabled: boolean;
  pauseDisabled: boolean;
  stopDisabled: boolean;
  runJob: (job: GcodeJob) => Promise<void>;
  onPauseResume: () => void;
  onStop: () => void;
}

export interface MachineSdBinding {
  listFiles: (path?: string) => Promise<SdCardInfo>;
  runFile: (path: string) => Promise<void>;
  /** Current GRBL state key — "run", "hold", "idle", etc. */
  grblState: string | null;
  canPause: boolean;
  onPauseResume: () => void;
  onStop: () => void;
}

interface MachineFilesPanelProps {
  files: StoredGcodeFileMeta[];
  selectedId: string | null;
  /** True while streaming / command blocks file select & delete. */
  disabled?: boolean;
  jobBinding?: MachineJobBinding | null;
  sdBinding?: MachineSdBinding | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}

const ICON_PROPS = {
  viewBox: "0 0 20 20",
  width: 15,
  height: 15,
  "aria-hidden": true,
} as const;

const jobIcons = {
  play: (
    <svg {...ICON_PROPS}>
      <path d="M6 4.5 15.5 10 6 15.5Z" fill="currentColor" />
    </svg>
  ),
  stop: (
    <svg {...ICON_PROPS}>
      <rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" />
    </svg>
  ),
  pause: (
    <svg {...ICON_PROPS}>
      <rect x="6" y="4.5" width="3" height="11" rx="1" fill="currentColor" />
      <rect x="11" y="4.5" width="3" height="11" rx="1" fill="currentColor" />
    </svg>
  ),
  trash: (
    <svg {...ICON_PROPS}>
      <path
        d="M7.2 5.2V4.4A1.4 1.4 0 0 1 8.6 3h2.8a1.4 1.4 0 0 1 1.4 1.4v.8M4.5 5.2h11M8.2 8.2v5.2M11.8 8.2v5.2M6.2 5.2l.6 9.2a1.4 1.4 0 0 0 1.4 1.3h3.6a1.4 1.4 0 0 0 1.4-1.3l.6-9.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
};

function formatWhen(timestamp: number, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "short",
    }).format(timestamp);
  } catch {
    return new Date(timestamp).toLocaleString();
  }
}

function formatLines(count: number, locale: string): string {
  try {
    return new Intl.NumberFormat(locale).format(count);
  } catch {
    return String(count);
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function compareSdEntries(a: SdCardEntry, b: SdCardEntry, key: SdSortKey): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
  if (key === "size") return a.size - b.size;
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

function JobActionButton({
  label,
  icon,
  onClick,
  disabled,
  danger,
  primary,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  primary?: boolean;
}) {
  const tone = danger
    ? " machine-jobs__action--danger"
    : primary
      ? " machine-jobs__action--primary"
      : "";
  return (
    <button
      type="button"
      className={`machine-jobs__action${tone}`}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      disabled={disabled}
      title={label}
      aria-label={label}
    >
      {icon}
    </button>
  );
}

function compareJobs(a: StoredGcodeFileMeta, b: StoredGcodeFileMeta, key: SortKey): number {
  switch (key) {
    case "name":
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    case "lines":
      return a.lineCount - b.lineCount;
    case "modified":
    default:
      return a.updatedAt - b.updatedAt;
  }
}

export function MachineFilesPanel({
  files,
  selectedId,
  disabled = false,
  jobBinding = null,
  sdBinding = null,
  onSelect,
  onDelete,
}: MachineFilesPanelProps) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<JobsTab>("internal");
  const [runningId, setRunningId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("modified");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const [sdFiles, setSdFiles] = useState<SdCardEntry[]>([]);
  const [sdInfo, setSdInfo] = useState<{ free: number; used: number; total: number } | null>(null);
  const [sdLoading, setSdLoading] = useState(false);
  const [sdError, setSdError] = useState<string | null>(null);
  const [sdSortKey, setSdSortKey] = useState<SdSortKey>("name");
  const [sdSortDir, setSdSortDir] = useState<SortDir>("asc");
  const [sdRunning, setSdRunning] = useState<string | null>(null);

  const loadSdFiles = useCallback(async () => {
    if (!sdBinding) return;
    setSdLoading(true);
    setSdError(null);
    try {
      const info = await sdBinding.listFiles();
      setSdFiles(info.files);
      setSdInfo({ free: info.freeBytes, used: info.usedBytes, total: info.totalBytes });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSdError(msg);
      setSdFiles([]);
      setSdInfo(null);
    } finally {
      setSdLoading(false);
    }
  }, [sdBinding]);

  useEffect(() => {
    if (tab === "sd" && sdBinding) {
      void loadSdFiles();
    }
  }, [tab, sdBinding, loadSdFiles]);

  const sortedSd = useMemo(() => {
    const next = [...sdFiles];
    next.sort((a, b) => {
      const cmp = compareSdEntries(a, b, sdSortKey);
      return sdSortDir === "asc" ? cmp : -cmp;
    });
    return next;
  }, [sdFiles, sdSortKey, sdSortDir]);

  const sorted = useMemo(() => {
    const next = [...files];
    next.sort((a, b) => {
      const cmp = compareJobs(a, b, sortKey);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return next;
  }, [files, sortKey, sortDir]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(key === "name" ? "asc" : "desc");
  }

  async function handleRun(fileId: string) {
    if (!jobBinding || jobBinding.runDisabled) {
      return;
    }
    setRunningId(fileId);
    try {
      const file = await getGcodeFile(fileId);
      if (!file) {
        return;
      }
      onSelect(file.id);
      await jobBinding.runJob(file.job);
    } finally {
      setRunningId(null);
    }
  }

  async function handleSdRun(name: string) {
    if (!sdBinding) return;
    setSdRunning(name);
    try {
      await sdBinding.runFile(name);
    } finally {
      setSdRunning(null);
    }
  }

  function toggleSdSort(key: SdSortKey) {
    if (sdSortKey === key) {
      setSdSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSdSortKey(key);
    setSdSortDir(key === "name" ? "asc" : "desc");
  }

  function sdSortLabel(key: SdSortKey): string {
    const arrow = sdSortKey === key ? (sdSortDir === "asc" ? " ↑" : " ↓") : "";
    const title = key === "name" ? t("machine.filesColName") : t("machine.sdColSize");
    return `${title}${arrow}`;
  }

  function sortLabel(key: SortKey): string {
    const arrow = sortKey === key ? (sortDir === "asc" ? " ↑" : " ↓") : "";
    const title =
      key === "name"
        ? t("machine.filesColName")
        : key === "lines"
          ? t("machine.filesColLines")
          : t("machine.filesColModified");
    return `${title}${arrow}`;
  }

  return (
    <aside className="machine-jobs" aria-label={t("machine.filesTitle")}>
      <header className="machine-jobs__header">
        <h2 className="machine-jobs__title">{t("machine.filesTitle")}</h2>
        <div className="machine-jobs__tabs" role="tablist" aria-label={t("machine.filesSources")}>
          <button
            type="button"
            role="tab"
            className={`machine-jobs__tab${tab === "internal" ? " machine-jobs__tab--active" : ""}`}
            aria-selected={tab === "internal"}
            onClick={() => setTab("internal")}
          >
            {t("machine.filesInternal")}
          </button>
          <button
            type="button"
            role="tab"
            className={`machine-jobs__tab${tab === "sd" ? " machine-jobs__tab--active" : ""}`}
            aria-selected={tab === "sd"}
            onClick={() => setTab("sd")}
          >
            {t("machine.filesSd")}
          </button>
        </div>
      </header>

      {tab === "sd" ? (
        !sdBinding ? (
          <div className="machine-jobs__empty">
            <p className="machine-jobs__empty-title">{t("machine.sdNotAvailable")}</p>
            <p className="machine-jobs__empty-hint">{t("machine.sdNotAvailableHint")}</p>
          </div>
        ) : sdLoading ? (
          <div className="machine-jobs__empty">
            <p className="machine-jobs__empty-hint">{t("machine.sdLoading")}</p>
          </div>
        ) : sdError ? (
          <div className="machine-jobs__empty">
            <p className="machine-jobs__empty-title">{t("machine.sdError")}</p>
            <p className="machine-jobs__empty-hint">{sdError}</p>
            <button type="button" className="machine-jobs__reload" onClick={() => void loadSdFiles()}>
              {t("machine.sdRetry")}
            </button>
          </div>
        ) : sortedSd.length === 0 ? (
          <div className="machine-jobs__empty">
            <p className="machine-jobs__empty-title">{t("machine.sdEmptyTitle")}</p>
            <p className="machine-jobs__empty-hint">{t("machine.sdEmptyHint")}</p>
          </div>
        ) : (
          <>
            <div className="machine-jobs__table-wrap">
              <table className="machine-jobs__table">
                <thead>
                  <tr>
                    <th className="machine-jobs__th machine-jobs__th--name">
                      <button type="button" className="machine-jobs__sort" onClick={() => toggleSdSort("name")}>
                        {sdSortLabel("name")}
                      </button>
                    </th>
                    <th className="machine-jobs__th machine-jobs__th--lines">
                      <button type="button" className="machine-jobs__sort" onClick={() => toggleSdSort("size")}>
                        {sdSortLabel("size")}
                      </button>
                    </th>
                    <th className="machine-jobs__th machine-jobs__th--actions">
                      <button
                        type="button"
                        className="machine-jobs__sort"
                        onClick={() => void loadSdFiles()}
                        title={t("machine.sdRefresh")}
                      >
                        {t("machine.sdRefresh")}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedSd.map((entry) => {
                    const sdRunning_ = sdBinding.grblState === "run" || sdBinding.grblState === "hold";
                    const sdHeld = sdBinding.grblState === "hold";
                    return (
                      <tr key={entry.name} className="machine-jobs__row">
                        <td className="machine-jobs__td machine-jobs__td--name">
                          <span className="machine-jobs__name">
                            {entry.isDir ? `📁 ${entry.name}` : entry.name}
                          </span>
                        </td>
                        <td className="machine-jobs__td machine-jobs__td--lines">
                          {entry.isDir ? "—" : formatFileSize(entry.size)}
                        </td>
                        <td className="machine-jobs__td machine-jobs__td--actions">
                          <div className="machine-jobs__actions">
                            {!entry.isDir ? (
                              <>
                                {sdRunning_ && sdHeld ? (
                                  <JobActionButton
                                    label={t("machine.resume")}
                                    icon={jobIcons.play}
                                    primary
                                    onClick={sdBinding.onPauseResume}
                                  />
                                ) : sdRunning_ && sdBinding.canPause ? (
                                  <JobActionButton
                                    label={t("machine.pause")}
                                    icon={jobIcons.pause}
                                    onClick={sdBinding.onPauseResume}
                                  />
                                ) : (
                                  <JobActionButton
                                    label={t("machine.sdRun")}
                                    icon={jobIcons.play}
                                    primary
                                    onClick={() => void handleSdRun(entry.name)}
                                    disabled={sdRunning_ || sdRunning !== null}
                                  />
                                )}
                                {sdRunning_ ? (
                                  <JobActionButton
                                    label={t("machine.stop")}
                                    icon={jobIcons.stop}
                                    danger
                                    onClick={sdBinding.onStop}
                                  />
                                ) : null}
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {sdInfo ? (
              <div className="machine-jobs__sd-info">
                {t("machine.sdSpace", {
                  free: formatFileSize(sdInfo.free),
                  used: formatFileSize(sdInfo.used),
                  total: formatFileSize(sdInfo.total),
                })}
              </div>
            ) : null}
          </>
        )
      ) : sorted.length === 0 ? (
        <div className="machine-jobs__empty">
          <p className="machine-jobs__empty-title">{t("machine.filesEmptyTitle")}</p>
          <p className="machine-jobs__empty-hint">{t("machine.filesEmptyHint")}</p>
        </div>
      ) : (
        <div className="machine-jobs__table-wrap">
          <table className="machine-jobs__table">
            <thead>
              <tr>
                <th className="machine-jobs__th machine-jobs__th--name">
                  <button type="button" className="machine-jobs__sort" onClick={() => toggleSort("name")}>
                    {sortLabel("name")}
                  </button>
                </th>
                <th className="machine-jobs__th machine-jobs__th--modified">
                  <button
                    type="button"
                    className="machine-jobs__sort"
                    onClick={() => toggleSort("modified")}
                  >
                    {sortLabel("modified")}
                  </button>
                </th>
                <th className="machine-jobs__th machine-jobs__th--lines">
                  <button
                    type="button"
                    className="machine-jobs__sort"
                    onClick={() => toggleSort("lines")}
                  >
                    {sortLabel("lines")}
                  </button>
                </th>
                <th className="machine-jobs__th machine-jobs__th--actions">
                  <span className="machine-jobs__th-label">{t("machine.filesColActions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((file) => {
                const active = file.id === selectedId;
                const isStreamingHere = Boolean(jobBinding?.streaming && active);
                const runBusy = runningId === file.id;
                const subtitle = [file.projectName, file.layerLabel].filter(Boolean).join(" · ");
                return (
                  <tr
                    key={file.id}
                    className={`machine-jobs__row${active ? " machine-jobs__row--active" : ""}${
                      isStreamingHere ? " machine-jobs__row--running" : ""
                    }`}
                    onClick={() => {
                      if (!disabled) {
                        onSelect(file.id);
                      }
                    }}
                    aria-selected={active}
                  >
                    <td className="machine-jobs__td machine-jobs__td--name">
                      <span className="machine-jobs__name">{file.name}</span>
                      {subtitle ? <span className="machine-jobs__sub">{subtitle}</span> : null}
                    </td>
                    <td className="machine-jobs__td machine-jobs__td--modified">
                      {formatWhen(file.updatedAt, locale)}
                    </td>
                    <td className="machine-jobs__td machine-jobs__td--lines">
                      {formatLines(file.lineCount, locale)}
                    </td>
                    <td className="machine-jobs__td machine-jobs__td--actions">
                      <div className="machine-jobs__actions">
                        {jobBinding ? (
                          <>
                            {isStreamingHere && jobBinding.paused ? (
                              <JobActionButton
                                label={t("machine.resume")}
                                icon={jobIcons.play}
                                primary
                                onClick={jobBinding.onPauseResume}
                                disabled={jobBinding.pauseDisabled}
                              />
                            ) : isStreamingHere && jobBinding.canPause ? (
                              <JobActionButton
                                label={t("machine.pause")}
                                icon={jobIcons.pause}
                                onClick={jobBinding.onPauseResume}
                                disabled={jobBinding.pauseDisabled}
                              />
                            ) : (
                              <JobActionButton
                                label={t("machine.runJob")}
                                icon={jobIcons.play}
                                primary
                                onClick={() => void handleRun(file.id)}
                                disabled={
                                  jobBinding.runDisabled ||
                                  runBusy ||
                                  Boolean(jobBinding.streaming)
                                }
                              />
                            )}
                            <JobActionButton
                              label={t("machine.stop")}
                              icon={jobIcons.stop}
                              danger
                              onClick={jobBinding.onStop}
                              disabled={jobBinding.stopDisabled || !isStreamingHere}
                            />
                          </>
                        ) : null}
                        <JobActionButton
                          label={t("machine.filesDelete")}
                          icon={jobIcons.trash}
                          danger
                          onClick={() => onDelete(file.id)}
                          disabled={disabled}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </aside>
  );
}
