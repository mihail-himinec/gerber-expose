import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { GcodeJob } from "../lib/cam/gcode";
import type { SdCardEntry, SdCardInfo } from "../lib/machine/driver";
import { getGcodeFile, type StoredGcodeFileMeta } from "../lib/gcode/storage";
import { confirmDialog } from "../lib/ui/confirmDialog";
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
  canEmergencyStop: boolean;
  emergencyStopDisabled: boolean;
  connected: boolean;
  connecting: boolean;
  connectDisabled: boolean;
  profileName: string;
  onConnectToggle: () => void;
  runJob: (job: GcodeJob) => Promise<void>;
  onPauseResume: () => void;
  onStop: () => void;
  onEmergencyStop: () => void;
}

export interface MachineSdBinding {
  listFiles: (path?: string) => Promise<SdCardInfo>;
  runFile: (path: string) => Promise<void>;
  deleteFile: (path: string) => Promise<void>;
  uploadFile: (
    name: string,
    content: string,
    onProgress?: (progress: { sent: number; total: number }) => void,
  ) => Promise<void>;
  canPause: boolean;
  onPauseResume: () => void;
  onStop: () => void;
}

/** localStorage key holding the filename of the last-launched SD job. */
const SD_ACTIVE_STORAGE_KEY = "machine.sdActiveFile";
/** Placeholder name for an SD job restored after reload with no known filename. */
const SD_ACTIVE_PLACEHOLDER = "\u0000sd-job";

interface MachineFilesPanelProps {
  files: StoredGcodeFileMeta[];
  selectedId: string | null;
  /** True while streaming / command blocks file select & delete. */
  disabled?: boolean;
  jobBinding?: MachineJobBinding | null;
  sdBinding?: MachineSdBinding | null;
  /** Passed separately so sdBinding stays referentially stable. */
  sdGrblState?: string | null;
  /** True while the controller reports an SD-card job (survives UI reload). */
  sdControllerActive?: boolean;
  /** Pending SD upload — panel handles the full flow. */
  pendingSdUpload?: { name: string; gcode: string; andRun: boolean } | null;
  onSdUploadDone?: () => void;
  onSdStatus?: (status: string | null) => void;
  /** Upload fill progress (0..1), or null when not uploading. */
  onSdProgress?: (progress: number | null) => void;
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
  sdGrblState = null,
  sdControllerActive = false,
  pendingSdUpload = null,
  onSdUploadDone,
  onSdStatus,
  onSdProgress,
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
  const [sdStatus, setSdStatus] = useState<string | null>(null);
  const [sdProgress, setSdProgress] = useState<number | null>(null);
  const [sdError, setSdError] = useState<string | null>(null);
  const [sdSortKey, setSdSortKey] = useState<SdSortKey>("name");
  const [sdSortDir, setSdSortDir] = useState<SortDir>("asc");
  const [sdRunning, setSdRunning] = useState<string | null>(null);
  const [sdActiveFile, setSdActiveFile] = useState<string | null>(null);
  const sdLoadedRef = useRef(false);

  // While a job runs the controller only handles realtime commands, so a
  // `$SD/List` would hang. Keep showing the cached list and skip reloads.
  const sdJobBusy =
    disabled ||
    sdControllerActive ||
    sdGrblState === "run" ||
    sdGrblState === "hold" ||
    sdActiveFile !== null;
  const sdJobBusyRef = useRef(sdJobBusy);
  sdJobBusyRef.current = sdJobBusy;

  const loadSdFiles = useCallback(async () => {
    if (!sdBinding || sdJobBusyRef.current) return;
    setSdLoading(true);
    setSdError(null);
    try {
      const info = await sdBinding.listFiles();
      setSdFiles(info.files);
      setSdInfo({ free: info.freeBytes, used: info.usedBytes, total: info.totalBytes });
      sdLoadedRef.current = true;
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
    // Wait for the first status report (sdGrblState !== null) before auto-listing.
    // Right after a reload the controller may still be running a job; listing then
    // would jam the port and time out. Once a status arrives, sdJobBusy is accurate.
    if (
      tab === "sd" &&
      sdBinding &&
      !sdLoadedRef.current &&
      !sdJobBusy &&
      sdGrblState !== null
    ) {
      void loadSdFiles();
    }
  }, [tab, sdBinding, loadSdFiles, sdJobBusy, sdGrblState]);

  const sdUploadBusyRef = useRef(false);
  useEffect(() => {
    if (!pendingSdUpload || !sdBinding || sdUploadBusyRef.current) return;
    sdUploadBusyRef.current = true;

    setTab("sd");

    const upload = pendingSdUpload;
    void (async () => {
      try {
        setSdLoading(true);
        setSdError(null);

        const step = (key: string, params?: Record<string, string | number>) => {
          const msg = t(key, params);
          setSdStatus(msg);
          onSdStatus?.(msg);
        };

        step("machine.sdStepListing");
        const info = await sdBinding.listFiles();
        setSdFiles(info.files);
        setSdInfo({ free: info.freeBytes, used: info.usedBytes, total: info.totalBytes });
        sdLoadedRef.current = true;

        step("machine.sdStepUploading", { name: upload.name });
        setSdProgress(0);
        onSdProgress?.(0);
        await sdBinding.uploadFile(upload.name, upload.gcode, ({ sent, total }) => {
          const p = total > 0 ? sent / total : null;
          setSdProgress(p);
          onSdProgress?.(p);
        });
        setSdProgress(null);
        onSdProgress?.(null);

        await new Promise((r) => setTimeout(r, 500));

        step("machine.sdStepRefreshing");
        const updated = await sdBinding.listFiles();
        setSdFiles(updated.files);
        setSdInfo({ free: updated.freeBytes, used: updated.usedBytes, total: updated.totalBytes });

        if (upload.andRun) {
          step("machine.sdStepRunning", { name: upload.name });
          await new Promise((r) => setTimeout(r, 500));
          await sdBinding.runFile(upload.name);
          setSdActiveFile(upload.name);
        }

        setSdStatus(null);
        onSdStatus?.(null);
      } catch (err) {
        setSdError(err instanceof Error ? err.message : String(err));
        setSdStatus(null);
        onSdStatus?.(null);
      } finally {
        setSdLoading(false);
        setSdProgress(null);
        onSdProgress?.(null);
        sdUploadBusyRef.current = false;
        onSdUploadDone?.();
      }
    })();
  }, [pendingSdUpload, sdBinding]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!sdBinding) {
      sdLoadedRef.current = false;
      setSdActiveFile(null);
    }
  }, [sdBinding]);

  const sdWasRunningRef = useRef(false);
  useEffect(() => {
    if (!sdActiveFile) {
      sdWasRunningRef.current = false;
      return;
    }
    // The controller's `SD:` field (sdControllerActive) is the authoritative
    // "job running" signal; sdGrblState is included so freshly-launched jobs
    // are tracked before the first SD-bearing status report arrives.
    const running = sdControllerActive || sdGrblState === "run" || sdGrblState === "hold";
    if (running) {
      sdWasRunningRef.current = true;
    } else if (sdWasRunningRef.current) {
      setSdActiveFile(null);
      sdWasRunningRef.current = false;
    }
  }, [sdGrblState, sdActiveFile, sdControllerActive]);

  // Persist the active SD job so its controls survive a webview reload.
  useEffect(() => {
    try {
      if (sdActiveFile && sdActiveFile !== SD_ACTIVE_PLACEHOLDER) {
        localStorage.setItem(SD_ACTIVE_STORAGE_KEY, sdActiveFile);
      } else if (!sdActiveFile) {
        localStorage.removeItem(SD_ACTIVE_STORAGE_KEY);
      }
    } catch {
      /* storage unavailable — controls still work, just no name recovery */
    }
  }, [sdActiveFile]);

  // On reload the controller keeps running the SD job while our in-memory
  // tracking is gone. As soon as it reports an SD job again, restore the
  // tracked file (name is best-effort; Pause/Resume/Stop are file-agnostic).
  const sdRestoredRef = useRef(false);
  useEffect(() => {
    if (!sdControllerActive || sdRestoredRef.current) {
      return;
    }
    sdRestoredRef.current = true;
    setTab("sd");
    setSdActiveFile((prev) => {
      if (prev) {
        return prev;
      }
      try {
        return localStorage.getItem(SD_ACTIVE_STORAGE_KEY) || SD_ACTIVE_PLACEHOLDER;
      } catch {
        return SD_ACTIVE_PLACEHOLDER;
      }
    });
  }, [sdControllerActive]);

  const sortedSd = useMemo(() => {
    const next = [...sdFiles];
    next.sort((a, b) => {
      const cmp = compareSdEntries(a, b, sdSortKey);
      return sdSortDir === "asc" ? cmp : -cmp;
    });
    return next;
  }, [sdFiles, sdSortKey, sdSortDir]);

  // After a reload the file list can't be fetched while the job runs, so
  // synthesize a row for the active SD job (kept at the top) so its controls
  // are always reachable.
  const sdRows = useMemo(() => {
    const rows = [...sortedSd];
    if (sdActiveFile && !rows.some((e) => e.name === sdActiveFile)) {
      rows.unshift({ name: sdActiveFile, size: 0, isDir: false });
    }
    return rows;
  }, [sortedSd, sdActiveFile]);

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
    setSdActiveFile(name);
    try {
      await sdBinding.runFile(name);
    } finally {
      setSdRunning(null);
    }
  }

  async function handleSdDelete(name: string) {
    if (!sdBinding) return;
    if (!(await confirmDialog(t("machine.sdDeleteConfirm", { name })))) return;
    setSdError(null);
    try {
      await sdBinding.deleteFile(name);
      await loadSdFiles();
    } catch (err) {
      setSdError(err instanceof Error ? err.message : String(err));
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
            <p className="machine-jobs__empty-hint">
              <span className="cam-panel__spinner" aria-hidden />
              {sdStatus || t("machine.sdLoading")}
              {sdProgress !== null ? ` — ${Math.round(sdProgress * 100)}%` : null}
            </p>
            {sdProgress !== null ? (
              <div className="sd-upload-bar">
                <div
                  className="sd-upload-bar__fill"
                  style={{ width: `${Math.round(sdProgress * 100)}%` }}
                />
              </div>
            ) : null}
          </div>
        ) : sdError && !sdActiveFile ? (
          <div className="machine-jobs__empty">
            <p className="machine-jobs__empty-title">{t("machine.sdError")}</p>
            <p className="machine-jobs__empty-hint">{sdError}</p>
            <button type="button" className="machine-jobs__reload" onClick={() => void loadSdFiles()}>
              {t("machine.sdRetry")}
            </button>
          </div>
        ) : sdRows.length === 0 ? (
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
                        disabled={sdJobBusy}
                      >
                        {t("machine.sdRefresh")}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sdRows.map((entry) => {
                    const isThisActive = sdActiveFile === entry.name;
                    // The active job always shows controls, even for a restored
                    // synthetic row whose name doesn't match a G-code extension.
                    const isGcode =
                      isThisActive || (!entry.isDir && /\.(nc|gcode|gc|g|ngc|tap|cnc)$/i.test(entry.name));
                    const anyBusy = sdGrblState === "run" || sdGrblState === "hold" || sdActiveFile !== null;
                    // A launched SD job stays "active" (Pause/Stop shown) until the
                    // completion effect clears sdActiveFile — do not depend on the
                    // momentary GRBL state, which lags and can flicker after launch.
                    const isRunning = isThisActive || sdRunning === entry.name;
                    const sdHeld = sdGrblState === "hold";
                    const displayName =
                      entry.name === SD_ACTIVE_PLACEHOLDER ? t("machine.sdActiveJob") : entry.name;
                    return (
                      <tr key={entry.name} className="machine-jobs__row">
                        <td className="machine-jobs__td machine-jobs__td--name">
                          <span className="machine-jobs__name">
                            {entry.isDir ? `📁 ${displayName}` : displayName}
                          </span>
                        </td>
                        <td className="machine-jobs__td machine-jobs__td--lines">
                          {entry.isDir || entry.name === SD_ACTIVE_PLACEHOLDER
                            ? "—"
                            : formatFileSize(entry.size)}
                        </td>
                        <td className="machine-jobs__td machine-jobs__td--actions">
                          <div className="machine-jobs__actions">
                            {isGcode ? (
                              <>
                                {isRunning && sdHeld ? (
                                  <JobActionButton
                                    label={t("machine.resume")}
                                    icon={jobIcons.play}
                                    primary
                                    onClick={sdBinding.onPauseResume}
                                  />
                                ) : isRunning && sdBinding.canPause ? (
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
                                    disabled={anyBusy || sdRunning !== null}
                                  />
                                )}
                                {isRunning ? (
                                  <JobActionButton
                                    label={t("machine.stop")}
                                    icon={jobIcons.stop}
                                    danger
                                    onClick={sdBinding.onStop}
                                  />
                                ) : null}
                              </>
                            ) : null}
                            {!entry.isDir && !isRunning ? (
                              <JobActionButton
                                label={t("machine.filesDelete")}
                                icon={jobIcons.trash}
                                danger
                                onClick={() => void handleSdDelete(entry.name)}
                                disabled={anyBusy}
                              />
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
