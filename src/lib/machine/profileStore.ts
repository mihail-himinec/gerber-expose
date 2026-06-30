import {
  createMachineProfile,
  DEFAULT_GRBL_NETWORK_PORT,
  type MachineProfile,
  type MachineProfilesData,
} from "./profile";

const STORAGE_KEY = "gerber-expose.machine-profiles";

function createDefaultData(): MachineProfilesData {
  const profile = createMachineProfile({ name: "MKS GRBL", firmware: "grbl" });
  return {
    version: 2,
    activeId: profile.id,
    profiles: [profile],
  };
}

function normalizeProfile(raw: Record<string, unknown>): MachineProfile | null {
  if (typeof raw.id !== "string" || typeof raw.name !== "string") {
    return null;
  }

  const firmware = raw.firmware === "moonraker" ? "moonraker" : "grbl";
  const connection =
    raw.connection === "network" ? "network" : firmware === "moonraker" ? "network" : "serial";

  return {
    id: raw.id,
    name: raw.name,
    firmware,
    connection,
    port: typeof raw.port === "string" ? raw.port : "",
    hostUrl: typeof raw.hostUrl === "string" ? raw.hostUrl : "",
    networkPort:
      typeof raw.networkPort === "number" ? raw.networkPort : DEFAULT_GRBL_NETWORK_PORT,
    baud: typeof raw.baud === "number" ? raw.baud : 115200,
    workWidthMm: typeof raw.workWidthMm === "number" ? raw.workWidthMm : 300,
    workHeightMm: typeof raw.workHeightMm === "number" ? raw.workHeightMm : 200,
  };
}

function normalizeData(raw: unknown): MachineProfilesData {
  if (!raw || typeof raw !== "object") {
    return createDefaultData();
  }

  const data = raw as Partial<MachineProfilesData>;
  const profiles = Array.isArray(data.profiles)
    ? data.profiles
        .map((item) =>
          item && typeof item === "object"
            ? normalizeProfile(item as unknown as Record<string, unknown>)
            : null,
        )
        .filter((item): item is MachineProfile => item !== null)
    : [];

  if (profiles.length === 0) {
    return createDefaultData();
  }

  const activeId =
    typeof data.activeId === "string" && profiles.some((p) => p.id === data.activeId)
      ? data.activeId
      : profiles[0].id;

  return { version: 2, activeId, profiles };
}

export function loadMachineProfiles(): MachineProfilesData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultData();
    }
    return normalizeData(JSON.parse(raw));
  } catch {
    return createDefaultData();
  }
}

export function saveMachineProfiles(data: MachineProfilesData): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function getActiveProfile(data: MachineProfilesData): MachineProfile {
  return data.profiles.find((profile) => profile.id === data.activeId) ?? data.profiles[0];
}

export function setActiveProfile(data: MachineProfilesData, id: string): MachineProfilesData {
  if (!data.profiles.some((profile) => profile.id === id)) {
    return data;
  }
  return { ...data, activeId: id };
}

export function upsertProfile(
  data: MachineProfilesData,
  profile: MachineProfile,
): MachineProfilesData {
  const index = data.profiles.findIndex((item) => item.id === profile.id);
  const profiles =
    index === -1
      ? [...data.profiles, profile]
      : data.profiles.map((item, i) => (i === index ? profile : item));
  return { ...data, profiles };
}

export function addProfile(
  data: MachineProfilesData,
  partial?: Partial<MachineProfile>,
): MachineProfilesData {
  const profile = createMachineProfile({
    name: partial?.name ?? `Profile ${data.profiles.length + 1}`,
    ...partial,
  });
  return {
    activeId: profile.id,
    profiles: [...data.profiles, profile],
    version: 2,
  };
}

export function removeProfile(data: MachineProfilesData, id: string): MachineProfilesData {
  if (data.profiles.length <= 1) {
    return data;
  }
  const profiles = data.profiles.filter((profile) => profile.id !== id);
  const activeId = data.activeId === id ? profiles[0].id : data.activeId;
  return { ...data, profiles, activeId };
}

export function duplicateProfile(
  data: MachineProfilesData,
  id: string,
  copySuffix = "copy",
): MachineProfilesData {
  const source = data.profiles.find((profile) => profile.id === id);
  if (!source) {
    return data;
  }
  return addProfile(data, {
    name: `${source.name} (${copySuffix})`,
    firmware: source.firmware,
    connection: source.connection,
    port: source.port,
    hostUrl: source.hostUrl,
    networkPort: source.networkPort,
    baud: source.baud,
    workWidthMm: source.workWidthMm,
    workHeightMm: source.workHeightMm,
  });
}
