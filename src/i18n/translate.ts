import type { Messages, TranslationParams } from "./types";

function resolve(messages: Messages, key: string): string | undefined {
  const parts = key.split(".");
  let current: unknown = messages;
  for (const part of parts) {
    if (current == null || typeof current !== "object" || !(part in current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" ? current : undefined;
}

export function createTranslate(messages: Messages) {
  return function translate(key: string, params?: TranslationParams): string {
    const template = resolve(messages, key);
    if (!template) {
      return key;
    }
    if (!params) {
      return template;
    }
    return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
      String(params[name] ?? ""),
    );
  };
}

const ERROR_MESSAGE_KEYS: Record<string, string> = {
  "Не удалось загрузить Gerber": "errors.loadGerber",
  "Failed to load Gerber": "errors.loadGerber",
  "Не удалось загрузить пример": "errors.loadSample",
  "Failed to load sample": "errors.loadSample",
  "Примеры Gerber не найдены в samples/": "errors.samplesNotFound",
  "Gerber samples not found in samples/": "errors.samplesNotFound",
  "Слой не найден в plotResult": "errors.layerNotFound",
  "Layer not found in plotResult": "errors.layerNotFound",
  "Нет линий экспонирования — проверьте слой и параметры пятна/шага":
    "errors.noExposureLines",
  "No exposure lines — check layer and spot/pitch settings": "errors.noExposureLines",
  "Нет отверстий в drill-слое": "errors.noDrillHits",
  "Нет отверстий в этом drill-слое (часто Via пустой — слоты/отверстия в PTH_Through)":
    "errors.noDrillHits",
  "No holes in drill layer": "errors.noDrillHits",
  "No holes in this drill layer (Via files are often empty — slots/holes are in PTH_Through)":
    "errors.noDrillHits",
  "Нет контура в outline-слое": "errors.noOutlineLoops",
  "No outline loops in outline layer": "errors.noOutlineLoops",
  "Не удалось построить траекторию контура": "errors.outlineToolpathFailed",
  "Failed to build outline toolpath": "errors.outlineToolpathFailed",
  "Ошибка генерации G-кода": "errors.generateGcode",
  "G-code generation failed": "errors.generateGcode",
  "Invalid project file": "errors.loadProject",
  "Unsupported project version": "errors.loadProject",
  "Project is too large to serialize": "errors.projectTooLarge",
};

export function translateError(
  message: string,
  translate: ReturnType<typeof createTranslate>,
): string {
  const key = ERROR_MESSAGE_KEYS[message];
  return key ? translate(key) : message;
}
