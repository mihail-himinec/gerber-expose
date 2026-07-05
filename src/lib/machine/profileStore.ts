import {
  createMachineProfile,
  DEFAULT_GRBL_NETWORK_PORT,
  type MachineProfile,
  type MachineProfilesData,
  type OperationKind,
} from "./profile";

const STORAGE_KEY = "gerber-expose.machine-profiles";

/** Pick the best profile for an operation: prefer the matching tool, else fall back. */
function pickAssignment(
  profiles: MachineProfile[],
  op: OperationKind,
  fallbackId: string,
): string {
  const wantTool = op === "exposure" ? "laser" : "mill";
  const match = profiles.find((p) => p.tool === wantTool);
  return match?.id ?? fallbackId;
}

function deriveAssignments(
  profiles: MachineProfile[],
  fallbackId: string,
  raw?: Partial<Record<OperationKind, unknown>>,
): Record<OperationKind, string> {
  const valid = (id: unknown): id is string =>
    typeof id === "string" && profiles.some((p) => p.id === id);
  return {
    exposure: valid(raw?.exposure) ? (raw!.exposure as string) : pickAssignment(profiles, "exposure", fallbackId),
    drill: valid(raw?.drill) ? (raw!.drill as string) : pickAssignment(profiles, "drill", fallbackId),
    outline: valid(raw?.outline) ? (raw!.outline as string) : pickAssignment(profiles, "outline", fallbackId),
  };
}

function createDefaultData(): MachineProfilesData {
  const profile = createMachineProfile({ name: "MKS GRBL", firmware: "grbl" });
  return {
    version: 2,
    activeId: profile.id,
    assignments: { exposure: profile.id, drill: profile.id, outline: profile.id },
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
  const tool = raw.tool === "mill" ? "mill" : "laser";

  return {
    id: raw.id,
    name: raw.name,
    firmware,
    connection,
    tool,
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

  const assignments = deriveAssignments(profiles, activeId, data.assignments);

  return { version: 2, activeId, assignments, profiles };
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
    version: 2,
    activeId: profile.id,
    assignments: data.assignments,
    profiles: [...data.profiles, profile],
  };
}

export function removeProfile(data: MachineProfilesData, id: string): MachineProfilesData {
  if (data.profiles.length <= 1) {
    return data;
  }
  const profiles = data.profiles.filter((profile) => profile.id !== id);
  const activeId = data.activeId === id ? profiles[0].id : data.activeId;
  const assignments: Record<OperationKind, string> = {
    exposure: data.assignments.exposure === id ? profiles[0].id : data.assignments.exposure,
    drill: data.assignments.drill === id ? profiles[0].id : data.assignments.drill,
    outline: data.assignments.outline === id ? profiles[0].id : data.assignments.outline,
  };
  return { ...data, profiles, activeId, assignments };
}

/** Assign a profile to an operation (exposure/drill). No-op if the id is unknown. */
export function setAssignment(
  data: MachineProfilesData,
  op: OperationKind,
  id: string,
): MachineProfilesData {
  if (!data.profiles.some((profile) => profile.id === id)) {
    return data;
  }
  return { ...data, assignments: { ...data.assignments, [op]: id } };
}

/** Resolve the profile assigned to an operation, falling back to the first profile. */
export function getAssignedProfile(
  data: MachineProfilesData,
  op: OperationKind,
): MachineProfile {
  const id = data.assignments[op];
  return data.profiles.find((profile) => profile.id === id) ?? data.profiles[0];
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
    tool: source.tool,
    port: source.port,
    hostUrl: source.hostUrl,
    networkPort: source.networkPort,
    baud: source.baud,
    workWidthMm: source.workWidthMm,
    workHeightMm: source.workHeightMm,
  });
}
