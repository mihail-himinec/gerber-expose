import type { TranslateFn } from "../../i18n/types";
import type { MenuItem } from "../../components/ui/Menu";
import { listBuiltInPatterns } from "../patterns";
import type { SampleProject } from "./loadSamples";

export function sampleDisplayName(sample: SampleProject, t: TranslateFn): string {
  if (sample.kind === "pattern") {
    return t(sample.title);
  }
  return sample.title;
}

function sampleLabel(sample: SampleProject, t: TranslateFn): string {
  return sampleDisplayName(sample, t);
}

function patternMenuItems(
  onLoadSample: (sampleId: string) => void,
  disabled: boolean,
  t: TranslateFn,
): MenuItem[] {
  return listBuiltInPatterns().map((pattern) => ({
    label: t(pattern.titleKey),
    onClick: () => onLoadSample(pattern.id),
    disabled,
  }));
}

/** Menu items for samples + built-in test patterns (nested). */
export function buildSamplesMenuItems(
  samples: SampleProject[],
  onLoadSample: (sampleId: string) => void,
  disabled: boolean,
  t: TranslateFn,
): MenuItem[] {
  const fileSamples = samples.filter((s) => s.kind === "file");
  const patternItems = patternMenuItems(onLoadSample, disabled, t);
  const items: MenuItem[] = [];

  if (patternItems.length > 0) {
    items.push({
      label: t("patterns.testPatterns"),
      children: patternItems,
    });
  }

  if (fileSamples.length > 0) {
    if (patternItems.length > 0) {
      items.push({
        label: t("patterns.examples"),
        children: fileSamples.map((sample) => ({
          label: sampleLabel(sample, t),
          onClick: () => onLoadSample(sample.id),
          disabled,
        })),
      });
    } else {
      for (const sample of fileSamples) {
        items.push({
          label: sampleLabel(sample, t),
          onClick: () => onLoadSample(sample.id),
          disabled,
        });
      }
    }
  }

  return items;
}

export function buildSampleMenuItem(
  samples: SampleProject[],
  onLoadSample: (sampleId: string) => void,
  disabled: boolean,
  t: TranslateFn,
): MenuItem {
  const children = buildSamplesMenuItems(samples, onLoadSample, disabled, t);
  return {
    label: t("toolbar.samplesMenu"),
    disabled: disabled || children.length === 0,
    children,
  };
}
