import { isTauri } from "@tauri-apps/api/core";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";

import type { TranslateFn } from "../../i18n/types";
import { listBuiltInPatterns } from "../patterns";
import type { SampleProject } from "../gerber/loadSamples";
import type { RecentProjectMeta } from "../project/recentProjects";

export interface NativeMenuActions {
  openGerbers: () => void;
  openProject: () => void;
  saveProject: () => void;
  newProject: () => void;
  openRecent: (id: string) => void;
  loadSample: (id: string) => void;
  openAppSettings: () => void;
  openHelp: () => void;
}

export interface NativeMenuState {
  t: TranslateFn;
  loading: boolean;
  hasProject: boolean;
  recentProjects: RecentProjectMeta[];
  samples: SampleProject[];
  actions: NativeMenuActions;
}

let syncGeneration = 0;

function isMacPlatform(): boolean {
  return /mac|iphone|ipad|ipod/i.test(navigator.platform) || /Mac OS X/.test(navigator.userAgent);
}

async function buildSamplesSubmenu(state: NativeMenuState): Promise<Submenu> {
  const { t, loading, samples, actions } = state;
  const fileSamples = samples.filter((sample) => sample.kind === "file");
  const patterns = listBuiltInPatterns();
  const items: Array<Submenu | MenuItem> = [];

  if (patterns.length > 0) {
    items.push(
      await Submenu.new({
        text: t("patterns.testPatterns"),
        items: await Promise.all(
          patterns.map((pattern) =>
            MenuItem.new({
              id: `sample-${pattern.id}`,
              text: t(pattern.titleKey),
              enabled: !loading,
              action: () => actions.loadSample(pattern.id),
            }),
          ),
        ),
      }),
    );
  }

  if (fileSamples.length > 0) {
    items.push(
      await Submenu.new({
        text: t("patterns.examples"),
        items: await Promise.all(
          fileSamples.map((sample) =>
            MenuItem.new({
              id: `sample-${sample.id}`,
              text: sample.title,
              enabled: !loading,
              action: () => actions.loadSample(sample.id),
            }),
          ),
        ),
      }),
    );
  }

  if (items.length === 0) {
    items.push(
      await MenuItem.new({
        id: "samples-empty",
        text: t("toolbar.recentEmpty"),
        enabled: false,
      }),
    );
  }

  return Submenu.new({
    text: t("toolbar.samplesMenu"),
    enabled: !loading && items.length > 0,
    items,
  });
}

async function buildRecentSubmenu(state: NativeMenuState): Promise<Submenu> {
  const { t, loading, recentProjects, actions } = state;
  const items =
    recentProjects.length === 0
      ? [
          await MenuItem.new({
            id: "recent-empty",
            text: t("toolbar.recentEmpty"),
            enabled: false,
          }),
        ]
      : await Promise.all(
          recentProjects.map((recent) =>
            MenuItem.new({
              id: `recent-${recent.id}`,
              text: recent.name,
              enabled: !loading,
              action: () => actions.openRecent(recent.id),
            }),
          ),
        );

  return Submenu.new({
    text: t("toolbar.openRecent"),
    enabled: !loading,
    items,
  });
}

async function buildFileSubmenu(state: NativeMenuState): Promise<Submenu> {
  const { t, loading, hasProject, actions } = state;

  return Submenu.new({
    text: t("toolbar.fileMenu"),
    items: [
      await MenuItem.new({
        id: "open-gerbers",
        text: t("toolbar.open"),
        accelerator: "CmdOrCtrl+O",
        enabled: !loading,
        action: () => actions.openGerbers(),
      }),
      await MenuItem.new({
        id: "open-project",
        text: t("toolbar.openProject"),
        accelerator: "CmdOrCtrl+Shift+O",
        enabled: !loading,
        action: () => actions.openProject(),
      }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await MenuItem.new({
        id: "save-project",
        text: t("toolbar.saveProject"),
        accelerator: "CmdOrCtrl+S",
        enabled: !loading && hasProject,
        action: () => actions.saveProject(),
      }),
      await MenuItem.new({
        id: "new-project",
        text: t("toolbar.newProject"),
        accelerator: "CmdOrCtrl+N",
        enabled: !loading && hasProject,
        action: () => actions.newProject(),
      }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await buildRecentSubmenu(state),
      await buildSamplesSubmenu(state),
    ],
  });
}

async function buildSettingsSubmenu(state: NativeMenuState): Promise<Submenu> {
  const { t, loading, actions } = state;
  return Submenu.new({
    text: t("toolbar.settingsMenu"),
    items: [
      await MenuItem.new({
        id: "app-help",
        text: t("toolbar.help"),
        accelerator: "F1",
        enabled: !loading,
        action: () => actions.openHelp(),
      }),
      await MenuItem.new({
        id: "app-settings",
        text: t("toolbar.appSettings"),
        accelerator: "CmdOrCtrl+,",
        enabled: !loading,
        action: () => actions.openAppSettings(),
      }),
    ],
  });
}

async function buildAppSubmenu(state: NativeMenuState): Promise<Submenu> {
  const { t, loading, actions } = state;
  return Submenu.new({
    text: "Gerber Expose",
    items: [
      await PredefinedMenuItem.new({
        item: {
          About: {
            name: "Gerber Expose",
            version: "0.1.0",
            copyright: "Mihail Himinec",
          },
        },
      }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await MenuItem.new({
        id: "app-help-mac",
        text: t("toolbar.help"),
        accelerator: "F1",
        enabled: !loading,
        action: () => actions.openHelp(),
      }),
      await MenuItem.new({
        id: "app-settings-mac",
        text: t("toolbar.appSettings"),
        accelerator: "CmdOrCtrl+,",
        enabled: !loading,
        action: () => actions.openAppSettings(),
      }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await PredefinedMenuItem.new({ item: "Services" }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await PredefinedMenuItem.new({ item: "Hide" }),
      await PredefinedMenuItem.new({ item: "HideOthers" }),
      await PredefinedMenuItem.new({ item: "ShowAll" }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await PredefinedMenuItem.new({ item: "Quit" }),
    ],
  });
}

/** Install / refresh the desktop app menu. No-op outside Tauri. */
export async function syncNativeAppMenu(state: NativeMenuState): Promise<void> {
  if (!isTauri()) {
    return;
  }

  const generation = ++syncGeneration;
  const mac = isMacPlatform();
  const fileSubmenu = await buildFileSubmenu(state);
  if (generation !== syncGeneration) {
    return;
  }

  const items = mac
    ? [await buildAppSubmenu(state), fileSubmenu]
    : [fileSubmenu, await buildSettingsSubmenu(state)];

  if (generation !== syncGeneration) {
    return;
  }

  const menu = await Menu.new({ items });
  if (generation !== syncGeneration) {
    return;
  }

  await menu.setAsAppMenu();
}
