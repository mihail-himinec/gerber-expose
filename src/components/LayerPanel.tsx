import { useEffect, useState } from "react";

import { layerColor, layerTypeLabel } from "../lib/gerber/layerColors";
import type { Layer } from "../lib/gerber/types";
import { useI18n } from "../i18n";
import { SidebarCollapseButton } from "./PanelDockContext";

interface LayerPanelProps {
  layers: Layer[];
  visibleLayerIds: Set<string>;
  selectedLayerId: string | null;
  exposureLayerId: string | null;
  layerOpacities: Record<string, number>;
  onToggleVisibility: (layerId: string) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  onSelectLayer: (layerId: string) => void;
  onOpacityChange: (layerId: string, opacity: number) => void;
}

export function LayerPanel({
  layers,
  visibleLayerIds,
  selectedLayerId,
  exposureLayerId,
  layerOpacities,
  onToggleVisibility,
  onShowAll,
  onHideAll,
  onSelectLayer,
  onOpacityChange,
}: LayerPanelProps) {
  const { t } = useI18n();
  const [settingsLayerId, setSettingsLayerId] = useState<string | null>(null);

  useEffect(() => {
    if (!settingsLayerId) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      if (target.closest(".layer-opacity-popover") || target.closest(".layer-item__settings")) {
        return;
      }
      setSettingsLayerId(null);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [settingsLayerId]);

  return (
    <section className="layers-panel">
      <header className="layers-panel__header">
        <span className="layers-panel__title">
          {t("panels.layersCount", { count: layers.length })}
        </span>
        <div className="layers-panel__actions">
          <button
            type="button"
            className="layers-icon-btn"
            onClick={onShowAll}
            title={t("layers.showAll")}
            aria-label={t("layers.showAll")}
          >
            <IconEye />
          </button>
          <button
            type="button"
            className="layers-icon-btn"
            onClick={onHideAll}
            title={t("layers.hideAll")}
            aria-label={t("layers.hideAll")}
          >
            <IconEyeOff />
          </button>
          <SidebarCollapseButton />
        </div>
      </header>

      <div className="layers-panel__list">
        <div className="layers-panel__items">
          {layers.map((layer) => (
            <LayerRow
              key={layer.id}
              layer={layer}
              visible={visibleLayerIds.has(layer.id)}
              selected={selectedLayerId === layer.id}
              exposure={exposureLayerId === layer.id}
              color={layerColor(layer)}
              opacity={layerOpacities[layer.id] ?? 100}
              settingsOpen={settingsLayerId === layer.id}
              onToggleVisibility={() => onToggleVisibility(layer.id)}
              onSelect={() => onSelectLayer(layer.id)}
              onToggleSettings={() =>
                setSettingsLayerId((current) => (current === layer.id ? null : layer.id))
              }
              onOpacityChange={(opacity) => onOpacityChange(layer.id, opacity)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function LayerRow({
  layer,
  visible,
  selected,
  exposure,
  color,
  opacity,
  settingsOpen,
  onToggleVisibility,
  onSelect,
  onToggleSettings,
  onOpacityChange,
}: {
  layer: Layer;
  visible: boolean;
  selected: boolean;
  exposure: boolean;
  color: string;
  opacity: number;
  settingsOpen: boolean;
  onToggleVisibility: () => void;
  onSelect: () => void;
  onToggleSettings: () => void;
  onOpacityChange: (opacity: number) => void;
}) {
  const { t } = useI18n();

  return (
    <div className={`layer-item-row ${settingsOpen ? "layer-item-row--settings-open" : ""}`}>
      <div
        className={`layer-item ${selected ? "layer-item--selected" : ""} ${visible ? "" : "layer-item--hidden"}`}
        onClick={onSelect}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect();
          }
        }}
        role="button"
        tabIndex={0}
      >
        <button
          type="button"
          className={`layer-item__settings ${settingsOpen ? "active" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSettings();
          }}
          title={t("layers.layerOpacity")}
          aria-label={t("layers.layerOpacity")}
          aria-expanded={settingsOpen}
        >
          <IconSettings />
        </button>
        <button
          type="button"
          className="layer-item__eye"
          onClick={(event) => {
            event.stopPropagation();
            onToggleVisibility();
          }}
          title={visible ? t("layers.hideLayer") : t("layers.showLayer")}
          aria-label={visible ? t("layers.hideLayer") : t("layers.showLayer")}
        >
          {visible ? <IconEye /> : <IconEyeOff muted />}
        </button>
        <span
          className="layer-item__swatch"
          style={{ backgroundColor: color }}
          aria-hidden
        />
        <div className="layer-item__text">
          <div className="layer-item__type">
            {layerTypeLabel(layer.type, t)}
            {exposure ? <span className="layer-item__exposure-badge">{t("layers.gcodeBadge")}</span> : null}
          </div>
          <div className="layer-item__file">{layer.filename}</div>
        </div>
      </div>

      {settingsOpen ? (
        <div
          className="layer-opacity-popover"
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span className="layer-opacity-popover__value">{opacity}%</span>
          <div className="layer-opacity-popover__track">
            <input
              type="range"
              className="layer-opacity-popover__slider"
              min={0}
              max={100}
              step={1}
              value={opacity}
              aria-label={t("layers.layerOpacityFor", { filename: layer.filename })}
              onChange={(event) => onOpacityChange(Number(event.target.value))}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function IconEye() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function IconEyeOff({ muted = false }: { muted?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={muted ? "icon-muted" : undefined}
      aria-hidden
    >
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

function IconSettings() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
