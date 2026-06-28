import type { TranslateFn } from "../../i18n/types";
import type { MenuItem } from "../../components/ui/Menu";
import type { SampleProject } from "./loadSamples";

export function buildSampleMenuItem(
  samples: SampleProject[],
  onLoadSample: (sampleId: string) => void,
  disabled: boolean,
  t: TranslateFn,
): MenuItem {
  return {
    label: t("toolbar.samplesMenu"),
    disabled,
    children: samples.map((sample) => ({
      label: t(sample.titleKey),
      onClick: () => onLoadSample(sample.id),
      disabled,
    })),
  };
}
