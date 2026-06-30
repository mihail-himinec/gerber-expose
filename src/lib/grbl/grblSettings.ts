import type { Locale } from "../../i18n/types";

export interface GrblSettingEntry {
  id: number;
  value: string;
}

export interface GrblBuildInfo {
  lines: string[];
}

const SETTING_LINE_RE = /^\$(\d+)=(.+)$/;

export function parseGrblSettings(lines: string[]): GrblSettingEntry[] {
  const entries: GrblSettingEntry[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    const match = SETTING_LINE_RE.exec(line);
    if (!match) {
      continue;
    }
    entries.push({
      id: Number(match[1]),
      value: match[2].trim(),
    });
  }

  return entries.sort((a, b) => a.id - b.id);
}

export function parseGrblBuildInfo(lines: string[]): GrblBuildInfo {
  return {
    lines: lines.map((line) => line.trim()).filter(Boolean),
  };
}

type SettingLabel = { en: string; ru: string };

const SETTING_LABELS: Record<number, SettingLabel> = {
  0: { en: "Step pulse time", ru: "Длительность импульса шага" },
  1: { en: "Step idle delay", ru: "Задержка простоя шага" },
  2: { en: "Step port invert", ru: "Инверсия портов шага" },
  3: { en: "Direction port invert", ru: "Инверсия направления" },
  4: { en: "Step enable invert", ru: "Инверсия enable шага" },
  5: { en: "Limit pins invert", ru: "Инверсия концевиков" },
  6: { en: "Probe pin invert", ru: "Инверсия зонда" },
  10: { en: "Status report mask", ru: "Маска отчёта статуса" },
  11: { en: "Junction deviation", ru: "Отклонение в стыках" },
  12: { en: "Arc tolerance", ru: "Допуск дуг" },
  13: { en: "Report inches", ru: "Отчёт в дюймах" },
  20: { en: "Soft limits", ru: "Мягкие лимиты" },
  21: { en: "Hard limits", ru: "Жёсткие лимиты" },
  22: { en: "Homing cycle", ru: "Цикл homing" },
  23: { en: "Homing direction invert", ru: "Инверсия направления homing" },
  24: { en: "Homing feed", ru: "Скорость homing (подача)" },
  25: { en: "Homing seek", ru: "Скорость homing (поиск)" },
  26: { en: "Homing debounce", ru: "Debounce homing" },
  27: { en: "Homing pull-off", ru: "Отход после homing" },
  30: { en: "Max spindle/laser speed", ru: "Макс. скорость шпинделя/лазера" },
  31: { en: "Min spindle/laser speed", ru: "Мин. скорость шпинделя/лазера" },
  32: { en: "Laser mode", ru: "Режим лазера" },
  100: { en: "X steps/mm", ru: "X шагов/мм" },
  101: { en: "Y steps/mm", ru: "Y шагов/мм" },
  102: { en: "Z steps/mm", ru: "Z шагов/мм" },
  110: { en: "X max rate", ru: "X макс. скорость" },
  111: { en: "Y max rate", ru: "Y макс. скорость" },
  112: { en: "Z max rate", ru: "Z макс. скорость" },
  120: { en: "X acceleration", ru: "X ускорение" },
  121: { en: "Y acceleration", ru: "Y ускорение" },
  122: { en: "Z acceleration", ru: "Z ускорение" },
  130: { en: "X max travel", ru: "X ход" },
  131: { en: "Y max travel", ru: "Y ход" },
  132: { en: "Z max travel", ru: "Z ход" },
};

export function grblSettingLabel(id: number, locale: Locale): string {
  const label = SETTING_LABELS[id];
  if (label) {
    return locale === "ru" ? label.ru : label.en;
  }
  return `$${id}`;
}
