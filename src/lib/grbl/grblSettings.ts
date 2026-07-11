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

type SettingMeta = { en: string; ru: string; enHint: string; ruHint: string };

const SETTING_META: Record<number, SettingMeta> = {
  0: {
    en: "Step pulse time",
    ru: "Длительность импульса шага",
    enHint: "µs. Pulse length for step drivers.",
    ruHint: "мкс. Длина импульса STEP для драйверов.",
  },
  1: {
    en: "Step idle delay",
    ru: "Задержка простоя шага",
    enHint: "ms. Delay before disabling steppers (255 = never).",
    ruHint: "мс. Пауза до отключения STEP (255 = не отключать).",
  },
  2: {
    en: "Step port invert",
    ru: "Инверсия портов шага",
    enHint: "Bitmask: invert STEP pins (X=1, Y=2, Z=4).",
    ruHint: "Битовая маска инверсии STEP (X=1, Y=2, Z=4).",
  },
  3: {
    en: "Direction port invert",
    ru: "Инверсия направления",
    enHint: "Bitmask: invert DIR pins (X=1, Y=2, Z=4).",
    ruHint: "Битовая маска инверсии DIR (X=1, Y=2, Z=4).",
  },
  4: {
    en: "Step enable invert",
    ru: "Инверсия enable шага",
    enHint: "0/1. Invert stepper enable pin polarity.",
    ruHint: "0/1. Инверсия полярности ENABLE драйверов.",
  },
  5: {
    en: "Limit pins invert",
    ru: "Инверсия концевиков",
    enHint: "0/1. Invert limit switch pins.",
    ruHint: "0/1. Инверсия входов концевиков.",
  },
  6: {
    en: "Probe pin invert",
    ru: "Инверсия зонда",
    enHint: "0/1. Invert probe input polarity.",
    ruHint: "0/1. Инверсия входа пробника.",
  },
  10: {
    en: "Status report mask",
    ru: "Маска отчёта статуса",
    enHint: "Bitmask for `?` report fields (position type, buffer, etc.).",
    ruHint: "Маска полей отчёта `?` (тип координат, буфер и т.д.).",
  },
  11: {
    en: "Junction deviation",
    ru: "Отклонение в стыках",
    enHint: "mm. Cornering accuracy vs speed at path junctions.",
    ruHint: "мм. Точность/скорость прохождения углов траектории.",
  },
  12: {
    en: "Arc tolerance",
    ru: "Допуск дуг",
    enHint: "mm. Chordal tolerance when approximating arcs.",
    ruHint: "мм. Допуск аппроксимации дуг отрезками.",
  },
  13: {
    en: "Report inches",
    ru: "Отчёт в дюймах",
    enHint: "0 = mm, 1 = inches in status reports.",
    ruHint: "0 = мм, 1 = дюймы в отчётах статуса.",
  },
  20: {
    en: "Soft limits",
    ru: "Мягкие лимиты",
    enHint: "0/1. Soft limits from max travel (needs homing).",
    ruHint: "0/1. Программные лимиты по ходу (нужен homing).",
  },
  21: {
    en: "Hard limits",
    ru: "Жёсткие лимиты",
    enHint: "0/1. Hard limit switches enable alarm on trip.",
    ruHint: "0/1. Аппаратные концевики → Alarm при срабатывании.",
  },
  22: {
    en: "Homing cycle",
    ru: "Цикл homing",
    enHint: "0/1. Enable `$H` homing cycle.",
    ruHint: "0/1. Разрешить цикл базирования `$H`.",
  },
  23: {
    en: "Homing direction invert",
    ru: "Инверсия направления homing",
    enHint: "Bitmask: which axes home toward max (X=1, Y=2, Z=4).",
    ruHint: "Маска осей, едущих к max при homing (X=1, Y=2, Z=4).",
  },
  24: {
    en: "Homing feed",
    ru: "Скорость homing (подача)",
    enHint: "mm/min. Slow locate speed after first seek.",
    ruHint: "мм/мин. Медленный поиск после первого подхода.",
  },
  25: {
    en: "Homing seek",
    ru: "Скорость homing (поиск)",
    enHint: "mm/min. Fast seek toward the limit switch.",
    ruHint: "мм/мин. Быстрый подход к концевику.",
  },
  26: {
    en: "Homing debounce",
    ru: "Debounce homing",
    enHint: "ms. Debounce time for homing switches.",
    ruHint: "мс. Антидребезг концевиков при homing.",
  },
  27: {
    en: "Homing pull-off",
    ru: "Отход после homing",
    enHint: "mm. Back off distance after homing switch trip.",
    ruHint: "мм. Отход от концевика после срабатывания.",
  },
  30: {
    en: "Max spindle/laser speed",
    ru: "Макс. скорость шпинделя/лазера",
    enHint: "S-max. Maps to 100% laser/spindle PWM.",
    ruHint: "S-max. Соответствует 100% ШИМ лазера/шпинделя.",
  },
  31: {
    en: "Min spindle/laser speed",
    ru: "Мин. скорость шпинделя/лазера",
    enHint: "S-min. Maps to the lowest PWM output.",
    ruHint: "S-min. Нижняя граница ШИМ.",
  },
  32: {
    en: "Laser mode",
    ru: "Режим лазера",
    enHint: "0 = spindle, 1 = laser (M3/M4 power with motion).",
    ruHint: "0 = шпиндель, 1 = лазер (мощность M3/M4 с движением).",
  },
  100: {
    en: "X steps/mm",
    ru: "X шагов/мм",
    enHint: "Calibration: motor steps per millimetre on X.",
    ruHint: "Калибровка: шагов двигателя на 1 мм по X.",
  },
  101: {
    en: "Y steps/mm",
    ru: "Y шагов/мм",
    enHint: "Calibration: motor steps per millimetre on Y.",
    ruHint: "Калибровка: шагов двигателя на 1 мм по Y.",
  },
  102: {
    en: "Z steps/mm",
    ru: "Z шагов/мм",
    enHint: "Calibration: motor steps per millimetre on Z.",
    ruHint: "Калибровка: шагов двигателя на 1 мм по Z.",
  },
  110: {
    en: "X max rate",
    ru: "X макс. скорость",
    enHint: "mm/min. Maximum feed rate on X.",
    ruHint: "мм/мин. Максимальная скорость по X.",
  },
  111: {
    en: "Y max rate",
    ru: "Y макс. скорость",
    enHint: "mm/min. Maximum feed rate on Y.",
    ruHint: "мм/мин. Максимальная скорость по Y.",
  },
  112: {
    en: "Z max rate",
    ru: "Z макс. скорость",
    enHint: "mm/min. Maximum feed rate on Z.",
    ruHint: "мм/мин. Максимальная скорость по Z.",
  },
  120: {
    en: "X acceleration",
    ru: "X ускорение",
    enHint: "mm/sec². Acceleration limit on X.",
    ruHint: "мм/с². Ограничение ускорения по X.",
  },
  121: {
    en: "Y acceleration",
    ru: "Y ускорение",
    enHint: "mm/sec². Acceleration limit on Y.",
    ruHint: "мм/с². Ограничение ускорения по Y.",
  },
  122: {
    en: "Z acceleration",
    ru: "Z ускорение",
    enHint: "mm/sec². Acceleration limit on Z.",
    ruHint: "мм/с². Ограничение ускорения по Z.",
  },
  130: {
    en: "X max travel",
    ru: "X ход",
    enHint: "mm. Soft-limit travel length on X after homing.",
    ruHint: "мм. Длина хода X для soft limits после homing.",
  },
  131: {
    en: "Y max travel",
    ru: "Y ход",
    enHint: "mm. Soft-limit travel length on Y after homing.",
    ruHint: "мм. Длина хода Y для soft limits после homing.",
  },
  132: {
    en: "Z max travel",
    ru: "Z ход",
    enHint: "mm. Soft-limit travel length on Z after homing.",
    ruHint: "мм. Длина хода Z для soft limits после homing.",
  },
};

export function grblSettingLabel(id: number, locale: Locale): string {
  const meta = SETTING_META[id];
  if (meta) {
    return locale === "ru" ? meta.ru : meta.en;
  }
  return `$${id}`;
}

export function grblSettingHint(id: number, locale: Locale): string | null {
  const meta = SETTING_META[id];
  if (!meta) {
    return null;
  }
  return locale === "ru" ? meta.ruHint : meta.enHint;
}
