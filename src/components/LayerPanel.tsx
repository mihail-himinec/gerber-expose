import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { layerColor, layerTypeLabel, resolveLayerColor } from "../lib/gerber/layerColors";
import type { Layer } from "../lib/gerber/types";
import { usePanelPref } from "../lib/ui/panelPrefs";
import { useI18n } from "../i18n";

interface LayerPanelProps {
  layers: Layer[];
  visibleLayerIds: Set<string>;
  selectedLayerId: string | null;
  exposureLayerId: string | null;
  layerOpacities: Record<string, number>;
  layerColors: Record<string, string>;
  onToggleVisibility: (layerId: string) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  onSelectLayer: (layerId: string) => void;
  onOpacityChange: (layerId: string, opacity: number) => void;
  onColorChange: (layerId: string, color: string) => void;
  onColorReset: (layerId: string) => void;
}

export function LayerPanel({
  layers,
  visibleLayerIds,
  selectedLayerId,
  exposureLayerId,
  layerOpacities,
  layerColors,
  onToggleVisibility,
  onShowAll,
  onHideAll,
  onSelectLayer,
  onOpacityChange,
  onColorChange,
  onColorReset,
}: LayerPanelProps) {
  const { t } = useI18n();
  const [open, setOpen] = usePanelPref("layersOpen");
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
      if (
        target.closest(".layer-row") ||
        target.closest(".layer-row__opacity") ||
        target.closest(".layer-row__swatch")
      ) {
        return;
      }
      setSettingsLayerId(null);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [settingsLayerId]);

  const groups = useMemo(() => {
    const top: Layer[] = [];
    const bottom: Layer[] = [];
    const other: Layer[] = [];
    for (const layer of layers) {
      if (layer.side === "top") {
        top.push(layer);
      } else if (layer.side === "bottom") {
        bottom.push(layer);
      } else {
        other.push(layer);
      }
    }
    return [
      { id: "top", label: t("layers.groupTop"), items: top },
      { id: "bottom", label: t("layers.groupBottom"), items: bottom },
      { id: "other", label: t("layers.groupOther"), items: other },
    ].filter((group) => group.items.length > 0);
  }, [layers, t]);

  const showGroupHeaders = groups.length > 1;
  const visibleCount = useMemo(
    () => layers.reduce((count, layer) => count + (visibleLayerIds.has(layer.id) ? 1 : 0), 0),
    [layers, visibleLayerIds],
  );

  return (
    <section className={`layers-panel${open ? " layers-panel--open" : " layers-panel--collapsed"}`}>
      <header className="layers-panel__header">
        <button
          type="button"
          className="layers-panel__toggle"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          title={open ? t("layers.collapse") : t("layers.expand")}
        >
          <span className="layers-panel__heading">
            <span className="layers-panel__title">{t("panels.layers")}</span>
            <span
              className="layers-panel__count"
              title={t("layers.visibleSummary", { visible: visibleCount, total: layers.length })}
            >
              {visibleCount}/{layers.length}
            </span>
          </span>
          <svg
            className="layers-panel__chevron"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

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
        </div>
      </header>

      {open ? (
        <div className="layers-panel__list" role="list">
          {groups.map((group) => (
            <section className="layer-group" key={group.id} aria-label={group.label}>
              {showGroupHeaders ? (
                <div className="layer-group__header">
                  <span className="layer-group__label">{group.label}</span>
                  <span className="layer-group__count">{group.items.length}</span>
                </div>
              ) : null}
              <div className="layer-group__rows">
                {group.items.map((layer) => (
                  <LayerRow
                    key={layer.id}
                    layer={layer}
                    visible={visibleLayerIds.has(layer.id)}
                    selected={selectedLayerId === layer.id}
                    exposure={exposureLayerId === layer.id}
                    color={resolveLayerColor(layer, layerColors)}
                    defaultColor={layerColor(layer)}
                    colorCustom={Boolean(layerColors[layer.id])}
                    opacity={layerOpacities[layer.id] ?? 100}
                    settingsOpen={settingsLayerId === layer.id}
                    onToggleVisibility={() => onToggleVisibility(layer.id)}
                    onSelect={() => onSelectLayer(layer.id)}
                    onToggleSettings={() =>
                      setSettingsLayerId((current) => (current === layer.id ? null : layer.id))
                    }
                    onOpacityChange={(opacity) => onOpacityChange(layer.id, opacity)}
                    onColorChange={(color) => onColorChange(layer.id, color)}
                    onColorReset={() => onColorReset(layer.id)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function LayerRow({
  layer,
  visible,
  selected,
  exposure,
  color,
  defaultColor,
  colorCustom,
  opacity,
  settingsOpen,
  onToggleVisibility,
  onSelect,
  onToggleSettings,
  onOpacityChange,
  onColorChange,
  onColorReset,
}: {
  layer: Layer;
  visible: boolean;
  selected: boolean;
  exposure: boolean;
  color: string;
  defaultColor: string;
  colorCustom: boolean;
  opacity: number;
  settingsOpen: boolean;
  onToggleVisibility: () => void;
  onSelect: () => void;
  onToggleSettings: () => void;
  onOpacityChange: (opacity: number) => void;
  onColorChange: (color: string) => void;
  onColorReset: () => void;
}) {
  const { t } = useI18n();

  const className = [
    "layer-row",
    selected ? "layer-row--selected" : "",
    visible ? "" : "layer-row--hidden",
    settingsOpen ? "layer-row--settings-open" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className} role="listitem">
      <div
        className="layer-row__main"
        onClick={onSelect}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect();
          }
        }}
        role="button"
        tabIndex={0}
        aria-pressed={selected}
      >
        <button
          type="button"
          className="layer-row__eye"
          onClick={(event) => {
            event.stopPropagation();
            onToggleVisibility();
          }}
          title={visible ? t("layers.hideLayer") : t("layers.showLayer")}
          aria-label={visible ? t("layers.hideLayer") : t("layers.showLayer")}
          aria-pressed={visible}
        >
          {visible ? <IconEye /> : <IconEyeOff muted />}
        </button>

        <label
          className={`layer-row__swatch${colorCustom ? " layer-row__swatch--custom" : ""}`}
          style={{ backgroundColor: color }}
          title={t("layers.layerColor")}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <input
            type="color"
            className="layer-row__swatch-input"
            value={color}
            aria-label={t("layers.layerColorFor", { filename: layer.filename })}
            onChange={(event) => onColorChange(event.target.value)}
          />
        </label>

        <div className="layer-row__meta">
          <div className="layer-row__type">
            <span className="layer-row__type-label">{layerTypeLabel(layer.type, t)}</span>
            {exposure ? <span className="layer-row__badge">{t("layers.gcodeBadge")}</span> : null}
          </div>
          <div className="layer-row__file" title={layer.filename}>
            {layer.filename}
          </div>
        </div>

        <button
          type="button"
          className={`layer-row__settings${settingsOpen ? " is-active" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggleSettings();
          }}
          title={t("layers.layerSettings")}
          aria-label={t("layers.layerSettings")}
          aria-expanded={settingsOpen}
        >
          <IconSettings />
        </button>
      </div>

      {settingsOpen ? (
        <div
          className="layer-row__opacity"
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <label
            className="layer-row__color"
            style={{ backgroundColor: color }}
            title={t("layers.layerColor")}
          >
            <input
              type="color"
              className="layer-row__swatch-input"
              value={color}
              aria-label={t("layers.layerColorFor", { filename: layer.filename })}
              onChange={(event) => onColorChange(event.target.value)}
            />
          </label>
          <input
            type="range"
            className="layer-row__slider"
            min={0}
            max={100}
            step={1}
            value={opacity}
            aria-label={t("layers.layerOpacityFor", { filename: layer.filename })}
            onChange={(event) => onOpacityChange(Number(event.target.value))}
          />
          <span className="layer-row__opacity-value">{opacity}%</span>
          {colorCustom ? (
            <button
              type="button"
              className="layer-row__color-reset"
              title={t("layers.resetColor")}
              aria-label={t("layers.resetColor")}
              onClick={onColorReset}
              style={{ "--layer-default-color": defaultColor } as CSSProperties}
            >
              <span className="layer-row__color-reset-swatch" aria-hidden />
              {t("layers.reset")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function IconEye() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function IconEyeOff({ muted = false }: { muted?: boolean }) {
  return (
    <svg
      width="15"
      height="15"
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
