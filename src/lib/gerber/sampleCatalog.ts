export interface SampleProject {
  id: string;
  titleKey: string;
  descriptionKey: string;
}

export const SAMPLE_PROJECTS: SampleProject[] = [
  {
    id: "easyeda-demo",
    titleKey: "samples.easyedaDemo.title",
    descriptionKey: "samples.easyedaDemo.description",
  },
  {
    id: "mchck",
    titleKey: "samples.mchck.title",
    descriptionKey: "samples.mchck.description",
  },
  {
    id: "clockblock",
    titleKey: "samples.clockblock.title",
    descriptionKey: "samples.clockblock.description",
  },
];

export const DEFAULT_SAMPLE_ID = SAMPLE_PROJECTS[0]?.id ?? "easyeda-demo";
