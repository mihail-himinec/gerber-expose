/**
 * Filename → Gerber layer type/side.
 * Matcher tables adapted from @tracespace/identify-layers (MIT).
 */
import type { Layer } from "../types";

type LayerType = Layer["type"];
type LayerSide = Layer["side"];
type Cad =
  | "kicad"
  | "altium"
  | "allegro"
  | "eagle"
  | "eagle-legacy"
  | "eagle-oshpark"
  | "eagle-pcbng"
  | "geda-pcb"
  | "orcad"
  | "diptrace"
  | null;

interface LayerIdentity {
  type: LayerType;
  side: LayerSide;
}

type Matcher =
  | { ext: string; cad: Cad | Cad[] }
  | { match: RegExp; cad: Cad | Cad[] };

interface LayerRule {
  type: LayerType;
  side: LayerSide;
  matchers: Matcher[];
}

interface LayerHit {
  filename: string;
  type: LayerType;
  side: LayerSide;
  cad: Cad;
  match: RegExp;
}

const RULES: LayerRule[] = [
  {
    type: null,
    side: null,
    matchers: [
      { ext: "gpi", cad: ["eagle", "eagle-legacy", "eagle-oshpark", "eagle-pcbng"] },
      { ext: "dri", cad: ["eagle", "eagle-legacy", "eagle-oshpark", "eagle-pcbng"] },
      { ext: "csv", cad: null },
      { match: /pnp_bom/, cad: "eagle-pcbng" },
    ],
  },
  {
    type: "copper",
    side: "top",
    matchers: [
      { ext: "cmp", cad: "eagle-legacy" },
      { ext: "top", cad: ["eagle-legacy", "orcad"] },
      { ext: "gtl", cad: ["kicad", "altium"] },
      { ext: "toplayer\\.ger", cad: "eagle-oshpark" },
      { match: /top\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /f[._]cu/, cad: "kicad" },
      { match: /copper_top/, cad: "eagle" },
      { match: /top_copper/, cad: "eagle-pcbng" },
      { match: /top copper/, cad: null },
    ],
  },
  {
    type: "soldermask",
    side: "top",
    matchers: [
      { ext: "stc", cad: "eagle-legacy" },
      { ext: "tsm", cad: "eagle-legacy" },
      { ext: "gts", cad: ["kicad", "altium"] },
      { ext: "smt", cad: "orcad" },
      { ext: "topsoldermask\\.ger", cad: "eagle-oshpark" },
      { match: /topmask\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /f[._]mask/, cad: "kicad" },
      { match: /soldermask_top/, cad: "eagle" },
      { match: /top_mask/, cad: "eagle-pcbng" },
      { match: /top solder resist/, cad: null },
    ],
  },
  {
    type: "silkscreen",
    side: "top",
    matchers: [
      { ext: "plc", cad: "eagle-legacy" },
      { ext: "tsk", cad: "eagle-legacy" },
      { ext: "gto", cad: ["kicad", "altium"] },
      { ext: "sst", cad: "orcad" },
      { ext: "topsilkscreen\\.ger", cad: "eagle-oshpark" },
      { match: /topsilk\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /f[._]silks/, cad: "kicad" },
      { match: /silkscreen_top/, cad: "eagle" },
      { match: /top_silk/, cad: "eagle-pcbng" },
      { match: /top silk screen/, cad: null },
    ],
  },
  {
    type: "solderpaste",
    side: "top",
    matchers: [
      { ext: "crc", cad: "eagle-legacy" },
      { ext: "tsp", cad: "eagle-legacy" },
      { ext: "gtp", cad: ["kicad", "altium"] },
      { ext: "spt", cad: "orcad" },
      { ext: "tcream\\.ger", cad: "eagle-oshpark" },
      { match: /toppaste\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /f[._]paste/, cad: "kicad" },
      { match: /solderpaste_top/, cad: "eagle" },
      { match: /top_paste/, cad: "eagle-pcbng" },
    ],
  },
  {
    type: "copper",
    side: "bottom",
    matchers: [
      { ext: "sol", cad: "eagle-legacy" },
      { ext: "bot", cad: ["eagle-legacy", "orcad"] },
      { ext: "gbl", cad: ["kicad", "altium"] },
      { ext: "bottomlayer\\.ger", cad: "eagle-oshpark" },
      { match: /bottom\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /b[._]cu/, cad: "kicad" },
      { match: /copper_bottom/, cad: "eagle" },
      { match: /bottom_copper/, cad: "eagle-pcbng" },
      { match: /bottom copper/, cad: null },
    ],
  },
  {
    type: "soldermask",
    side: "bottom",
    matchers: [
      { ext: "sts", cad: "eagle-legacy" },
      { ext: "bsm", cad: "eagle-legacy" },
      { ext: "gbs", cad: ["kicad", "altium"] },
      { ext: "smb", cad: "orcad" },
      { ext: "bottomsoldermask\\.ger", cad: "eagle-oshpark" },
      { match: /bottommask\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /b[._]mask/, cad: "kicad" },
      { match: /soldermask_bottom/, cad: "eagle" },
      { match: /bottom_mask/, cad: "eagle-pcbng" },
      { match: /bottom solder resist/, cad: null },
    ],
  },
  {
    type: "silkscreen",
    side: "bottom",
    matchers: [
      { ext: "pls", cad: "eagle-legacy" },
      { ext: "bsk", cad: "eagle-legacy" },
      { ext: "gbo", cad: ["kicad", "altium"] },
      { ext: "ssb", cad: "orcad" },
      { ext: "bottomsilkscreen\\.ger", cad: "eagle-oshpark" },
      { match: /bottomsilk\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /b[._]silks/, cad: "kicad" },
      { match: /silkscreen_bottom/, cad: "eagle" },
      { match: /bottom_silk/, cad: "eagle-pcbng" },
      { match: /bottom silk screen/, cad: null },
    ],
  },
  {
    type: "solderpaste",
    side: "bottom",
    matchers: [
      { ext: "crs", cad: "eagle-legacy" },
      { ext: "bsp", cad: "eagle-legacy" },
      { ext: "gbp", cad: ["kicad", "altium"] },
      { ext: "spb", cad: "orcad" },
      { ext: "bcream\\.ger", cad: "eagle-oshpark" },
      { match: /bottompaste\.\w+$/, cad: ["geda-pcb", "diptrace"] },
      { match: /b[._]paste/, cad: "kicad" },
      { match: /solderpaste_bottom/, cad: "eagle" },
      { match: /bottom_paste/, cad: "eagle-pcbng" },
    ],
  },
  {
    type: "copper",
    side: "inner",
    matchers: [
      { ext: "ly\\d+", cad: "eagle-legacy" },
      { ext: "gp?\\d+", cad: ["kicad", "altium"] },
      { ext: "in\\d+", cad: "orcad" },
      { ext: "internalplane\\d+\\.ger", cad: "eagle-oshpark" },
      { match: /in(?:ner)?\d+[._]cu/, cad: "kicad" },
      { match: /inner/, cad: "diptrace" },
    ],
  },
  {
    type: "outline",
    side: "all",
    matchers: [
      { ext: "dim", cad: "eagle-legacy" },
      { ext: "mil", cad: "eagle-legacy" },
      { ext: "gml", cad: "eagle-legacy" },
      { ext: "gm\\d+", cad: ["kicad", "altium"] },
      { ext: "gko", cad: "altium" },
      { ext: "fab", cad: "orcad" },
      { ext: "drd", cad: "orcad" },
      { match: /outline/, cad: ["geda-pcb", "eagle-pcbng"] },
      { match: /boardoutline/, cad: ["eagle-oshpark", "diptrace"] },
      { match: /edge[._]cuts/, cad: "kicad" },
      { match: /profile/, cad: "eagle" },
      { match: /mechanical \d+/, cad: null },
    ],
  },
  {
    type: "drill",
    side: "all",
    matchers: [
      { ext: "txt", cad: ["eagle-legacy", "altium"] },
      { ext: "xln", cad: ["eagle", "eagle-legacy", "eagle-oshpark"] },
      { ext: "exc", cad: "eagle-legacy" },
      { ext: "drd", cad: "eagle-legacy" },
      { ext: "drl", cad: ["kicad", "diptrace"] },
      { ext: "tap", cad: "orcad" },
      { ext: "npt", cad: "orcad" },
      { ext: "plated-drill\\.cnc", cad: "geda-pcb" },
      { match: /fab/, cad: "geda-pcb" },
      { match: /npth/, cad: "kicad" },
      { match: /drill/, cad: "eagle-pcbng" },
    ],
  },
  {
    type: "drawing",
    side: null,
    matchers: [
      { ext: "pos", cad: "kicad" },
      { ext: "art", cad: "allegro" },
      { ext: "gbr", cad: null },
      { ext: "gbx", cad: null },
      { ext: "ger", cad: null },
      { ext: "pho", cad: null },
    ],
  },
];

const TESTS: Array<{ type: LayerType; side: LayerSide; match: RegExp; cad: Cad }> = RULES.flatMap(
  (rule) =>
    rule.matchers.flatMap((matcher) => {
      const cads = Array.isArray(matcher.cad) ? matcher.cad : [matcher.cad];
      const match =
        "ext" in matcher
          ? new RegExp(`\\.${matcher.ext}$`, "i")
          : new RegExp(matcher.match, "i");
      return cads.map((cad) => ({ type: rule.type, side: rule.side, match, cad }));
    }),
);

function hitsFor(filename: string): LayerHit[] {
  return TESTS.filter((test) => test.match.test(filename)).map((test) => ({
    ...test,
    filename,
  }));
}

function commonCad(hits: LayerHit[]): Cad {
  let mode: Cad = null;
  let modeCount = 0;
  const counts: Partial<Record<string, number>> = {};
  for (const hit of hits) {
    if (hit.cad === null) {
      continue;
    }
    const count = (counts[hit.cad] ?? 0) + 1;
    counts[hit.cad] = count;
    if (count > modeCount) {
      modeCount = count;
      mode = hit.cad;
    }
  }
  return mode;
}

/** Map each filename to copper/mask/silk/… type and board side. */
export function identifyLayers(
  filenames: string | string[],
): Record<string, LayerIdentity> {
  const names = typeof filenames === "string" ? [filenames] : filenames;
  const hits = names.flatMap(hitsFor);
  const cad = commonCad(hits);

  return Object.fromEntries(
    names.map((filename) => {
      const fileHits = hits.filter((hit) => hit.filename === filename);
      const picked = fileHits.find((hit) => hit.cad === cad) ?? fileHits[0] ?? null;
      return [
        filename,
        picked
          ? { type: picked.type, side: picked.side }
          : { type: null, side: null },
      ];
    }),
  );
}
