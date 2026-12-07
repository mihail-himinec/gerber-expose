import { useCallback, useEffect, useRef } from "react";

import { BoardScene3D } from "../../lib/viewer/board3d/BoardScene3D";
import type { ViewCubeLabels } from "../../lib/viewer/board3d/viewCubeHud";
import { engravePathLength } from "../../lib/viewer/camEngravePath";
import { usePanelPref } from "../../lib/ui/panelPrefs";
import { useI18n } from "../../i18n";
import type { BoardViewerProps } from "./viewerTypes";
import { resolveViewerProps } from "./viewerUtils";
import { ViewerViewCube } from "./ViewerViewCube";

export function BoardViewer3D(props: BoardViewerProps) {
  const p = resolveViewerProps(props);
  const { t } = useI18n();
  const [explode] = usePanelPref("viewerExplode");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BoardScene3D | null>(null);
  const propsRef = useRef(p);
  propsRef.current = p;

  const progressRef = useRef(p.camSimProgress);
  const playingRef = useRef(p.camSimPlaying);
  const activeRef = useRef(p.camSimActive);
  const gcodeSegHintRef = useRef(0);
  const lastGcodeLineRef = useRef(-1);
  playingRef.current = p.camSimPlaying;
  activeRef.current = p.camSimActive;

  useEffect(() => {
    const canvas = canvasRef.current;
    const shell = shellRef.current;
    if (!canvas || !shell) {
      return;
    }

    const scene = new BoardScene3D({
      canvas,
      boardScene: propsRef.current.boardScene,
      workArea: propsRef.current.workAreaSource,
      flipHorizontal: propsRef.current.flipHorizontal,
      viewModeBottom: propsRef.current.viewMode === "bottom",
      sourceUnits: propsRef.current.sourceUnits,
      viewCubeLabels: {
        top: t("viewer.viewTop"),
        bottom: t("viewer.viewBottom"),
        front: t("viewer.viewFront"),
        back: t("viewer.viewBack"),
        left: t("viewer.viewLeft"),
        right: t("viewer.viewRight"),
      },
    });
    sceneRef.current = scene;

    const resize = () => {
      const rect = shell.getBoundingClientRect();
      scene.setSize(Math.max(1, Math.floor(rect.width)), Math.max(1, Math.floor(rect.height)));
    };
    resize();
    scene.start();

    const ro = new ResizeObserver(resize);
    ro.observe(shell);

    const onVisibility = () => {
      if (document.hidden) {
        scene.stop();
      } else {
        scene.start();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      ro.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
    // t is for initial labels only; updates go through setViewCubeLabels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onLabels = useCallback((labels: ViewCubeLabels) => {
    sceneRef.current?.setViewCubeLabels(labels);
  }, []);

  // Rebuild PCB meshes when layers/colors change — do NOT refit the camera
  // (layer toggles used to reset zoom/orbit and make the table look like it jumped).
  const viewBoxKey = p.boardScene?.viewBox.join(",") ?? "";
  const viewBoxKeyRef = useRef<string | null>(null);
  // Keep last known machine bed so CAM/layer flicker (null overlay) does not snap the table.
  const lastWorkAreaRef = useRef<[number, number, number, number] | null>(null);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) {
      return;
    }
    scene.setBoardScene(p.boardScene);
    scene.setExplode(explode);
    const prev = viewBoxKeyRef.current;
    viewBoxKeyRef.current = viewBoxKey;
    // Fit + drop sticky table only for a new board, not top↔bottom / layer tweaks.
    if (viewBoxKey && viewBoxKey !== prev) {
      lastWorkAreaRef.current = null;
      scene.clearStickyMachineBed();
      scene.fit();
    }
  }, [p.boardScene, viewBoxKey, explode]);

  useEffect(() => {
    sceneRef.current?.setExplode(explode);
  }, [explode]);

  useEffect(() => {
    if (p.workAreaSource) {
      lastWorkAreaRef.current = p.workAreaSource;
    }
    sceneRef.current?.setWorkArea(p.workAreaSource ?? lastWorkAreaRef.current);
  }, [p.workAreaSource]);

  useEffect(() => {
    sceneRef.current?.setSourceUnits(p.sourceUnits);
  }, [p.sourceUnits]);

  useEffect(() => {
    // Bottom = in-place board flip (X-mirror about centre), not “see-through” layers.
    sceneRef.current?.setFlip(p.flipHorizontal, p.viewMode === "bottom");
  }, [p.flipHorizontal, p.viewMode]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) {
      return;
    }
    const chains = p.camChains ?? [];
    const show =
      (Boolean(p.camOverlayVisible) && !p.camSimActive && !p.liveExecutionActive) ||
      p.camSimActive ||
      p.liveExecutionActive;
    scene.setCam(chains, show);
    if (!p.camSimActive && !p.liveExecutionActive) {
      scene.setBurnProgress(0);
      progressRef.current = 0;
    }
  }, [p.camChains, p.camOverlayVisible, p.camSimActive, p.liveExecutionActive]);

  useEffect(() => {
    if (playingRef.current) {
      return;
    }
    progressRef.current = p.camSimProgress;
  }, [p.camSimProgress]);

  useEffect(() => {
    if (p.camSimActive) {
      progressRef.current = p.camSimProgress;
    } else {
      progressRef.current = 0;
      sceneRef.current?.setBurnProgress(0);
    }
  }, [p.camSimActive, p.camSimProgress]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) {
      return;
    }

    let raf = 0;
    let last = performance.now();
    let lastUiReport = 0;

    const reportUi = (progress: number) => {
      const ui = propsRef.current.camSimUiRef?.current;
      ui?.setProgress?.(progress);
      const map = propsRef.current.gcodeSimMapRef?.current;
      if (!map) {
        return;
      }
      const { line, hint } = map.lineIndexAtProgress(progress, gcodeSegHintRef.current);
      gcodeSegHintRef.current = hint;
      if (line === lastGcodeLineRef.current) {
        return;
      }
      lastGcodeLineRef.current = line;
      ui?.setActiveLine?.(line);
    };

    const applyFrame = (progress01: number) => {
      const cur = propsRef.current;
      const chains = cur.camChains ?? [];
      const totalLen = engravePathLength(chains);
      const traveled = Math.max(0, Math.min(1, progress01)) * totalLen;
      scene.setBurnProgress(traveled);

      if (cur.liveExecutionActive) {
        const fromPath = scene.headAtProgress(traveled);
        if (fromPath) {
          scene.setHeadXY(fromPath[0], fromPath[1]);
        } else if (cur.headMarkerSource) {
          scene.setHeadXY(cur.headMarkerSource[0], -cur.headMarkerSource[1]);
        } else {
          scene.setHeadXY(null, null);
        }
        return;
      }

      if (cur.camSimActive && cur.camSimShowHead) {
        const fromPath = scene.headAtProgress(traveled);
        if (fromPath) {
          scene.setHeadXY(fromPath[0], fromPath[1]);
        } else {
          scene.setHeadXY(null, null);
        }
      } else if (cur.headMarkerSource) {
        scene.setHeadXY(cur.headMarkerSource[0], -cur.headMarkerSource[1]);
      } else {
        scene.setHeadXY(null, null);
      }
    };

    const tick = (now: number) => {
      const cur = propsRef.current;
      raf = requestAnimationFrame(tick);

      if (cur.liveExecutionActive) {
        const progress = cur.liveExecutionProgressRef?.current ?? 0;
        progressRef.current = progress;
        applyFrame(progress);
        return;
      }

      if (!cur.camSimActive) {
        applyFrame(0);
        return;
      }

      if (playingRef.current) {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const dur = cur.camSimDurationSec;
        const speed = Math.max(0.01, cur.camSimSpeed ?? 1);
        let delta: number;
        if (dur > 0 && Number.isFinite(dur)) {
          delta = (dt * speed) / dur;
        } else {
          const len = cur.camSimLengthMm ?? 0;
          const feed = cur.camSimFeedRate ?? 0;
          if (len > 0 && feed > 0) {
            delta = ((feed / 60) * speed * dt) / len;
          } else {
            delta = 0.004 * speed;
          }
        }
        let next = progressRef.current + delta;
        if (next >= 1) {
          next = 1;
          progressRef.current = next;
          applyFrame(next);
          reportUi(next);
          cur.onCamSimComplete?.();
          return;
        }
        progressRef.current = next;
        applyFrame(next);
        if (now - lastUiReport >= 100) {
          reportUi(next);
          lastUiReport = now;
        }
        return;
      }

      last = now;
      applyFrame(progressRef.current);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) {
        cancelAnimationFrame(raf);
      }
    };
  }, [p.camSimActive, p.camSimPlaying, p.liveExecutionActive]);

  useEffect(() => {
    p.onRegisterActions?.({
      fitView: () => sceneRef.current?.fit(),
      resetView: () => sceneRef.current?.fit(),
      resetCamSim: () => {
        progressRef.current = 0;
        gcodeSegHintRef.current = 0;
        lastGcodeLineRef.current = -1;
        sceneRef.current?.setBurnProgress(0);
        propsRef.current.camSimUiRef?.current?.setProgress?.(0);
        propsRef.current.camSimUiRef?.current?.setActiveLine?.(0);
      },
    });
  }, [p.onRegisterActions]);

  return (
    <section className="viewer-shell viewer-shell--3d">
      <div ref={shellRef} className="viewer-stage viewer-stage--3d">
        <canvas ref={canvasRef} className="viewer-stage-webgl" />
        <ViewerViewCube onLabels={onLabels} />
      </div>
    </section>
  );
}
