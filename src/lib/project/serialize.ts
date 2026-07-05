import { DEFAULT_SAMPLE_ID, fetchSampleFiles, resolveSampleId } from "../gerber/loadSamples";
import type {
  LaserProjectV1,
  OperationSessionState,
  ProjectSnapshotInput,
  ProjectSource,
  SavedGcodeResult,
} from "./types";
import { PROJECT_FILE_VERSION } from "./types";

export async function readFilesAsSource(files: File[]): Promise<ProjectSource> {
  const inline = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      content: await file.text(),
    })),
  );
  return { kind: "inline", files: inline };
}

export async function filesFromProjectSource(source: ProjectSource): Promise<File[]> {
  if (source.kind === "sample") {
    return fetchSampleFiles(resolveSampleId(source));
  }

  return source.files.map(
    (file) => new File([file.content], file.name, { type: "text/plain" }),
  );
}

function gcodeResultFor(op: OperationSessionState): SavedGcodeResult | undefined {
  if (!op.job) {
    return undefined;
  }
  return {
    job: op.job,
    engraveLineCount: op.engraveLineCount,
    chainCount: op.chainCount,
    ringCount: op.ringCount,
    geometryFingerprint: op.geometryFingerprint,
  };
}

export function buildProjectSnapshot(input: ProjectSnapshotInput): LaserProjectV1 {
  const exposureOp = input.operations.exposure;
  const drillOp = input.operations.drill;
  const outlineOp = input.operations.outline;

  const snapshot: LaserProjectV1 = {
    version: PROJECT_FILE_VERSION,
    source: input.source,
    ui: {
      viewMode: input.viewMode,
      visibleLayerIds: [...input.visibleLayerIds],
      selectedLayerId: input.selectedLayerId,
      layerOpacities: input.layerOpacities,
      exposureLayerId: exposureOp.layerId,
      displayUnit: input.displayUnit,
      gridStep: input.gridStep,
      gridStyle: input.gridStyle,
      flipHorizontal: input.flipHorizontal,
      showHatch: exposureOp.showHatch,
      viewerTool: input.viewerTool,
      activeOperation: input.activeOperation,
    },
    // Legacy mirror (exposure op) so older builds can still open the file.
    exposure: exposureOp.settings,
    operations: {
      exposure: {
        settings: exposureOp.settings,
        layerId: exposureOp.layerId,
        showHatch: exposureOp.showHatch,
        gcode: gcodeResultFor(exposureOp),
      },
      drill: {
        settings: drillOp.settings,
        layerId: drillOp.layerId,
        showHatch: drillOp.showHatch,
        gcode: gcodeResultFor(drillOp),
      },
      outline: {
        settings: outlineOp.settings,
        layerId: outlineOp.layerId,
        showHatch: outlineOp.showHatch,
        gcode: gcodeResultFor(outlineOp),
      },
    },
  };

  const exposureGcode = gcodeResultFor(exposureOp);
  if (exposureGcode) {
    snapshot.gcode = exposureGcode;
  }

  return snapshot;
}

export function defaultProjectFilename(source: ProjectSource): string {
  if (source.kind === "sample") {
    return `${resolveSampleId(source)}.gerber-expose.json`;
  }
  if (source.kind === "inline" && source.files[0]) {
    const base = source.files[0].name.replace(/\.[^.]+$/, "") || "project";
    return `${base}.gerber-expose.json`;
  }
  return "project.gerber-expose.json";
}

export function parseProjectFile(json: string): LaserProjectV1 {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("Invalid project file");
  }

  if (
    !data ||
    typeof data !== "object" ||
    (data as LaserProjectV1).version !== PROJECT_FILE_VERSION
  ) {
    throw new Error("Unsupported project version");
  }

  const project = data as LaserProjectV1;
  if (!project.source || !project.ui || !project.exposure) {
    throw new Error("Invalid project file");
  }

  if (project.source.kind === "sample" && !("id" in project.source)) {
    project.source = { kind: "sample", id: DEFAULT_SAMPLE_ID };
  }

  return project;
}

export function projectToJson(project: LaserProjectV1): string {
  try {
    return JSON.stringify(project);
  } catch {
    throw new Error("Project is too large to serialize");
  }
}
