export type Locale = "ru" | "en";

export type TranslationParams = Record<string, string | number>;

export type TranslateFn = (key: string, params?: TranslationParams) => string;

export interface Messages {
  common: {
    loading: string;
    ready: string;
    empty: string;
  };
  lang: {
    label: string;
    ru: string;
    en: string;
  };
  toolbar: {
    open: string;
    project: string;
    projectMenu: string;
    loadSample: string;
    grid: string;
    gridStep: string;
    unit: string;
    unitPicker: string;
  };
  start: {
    title: string;
    hint: string;
    subhint: string;
    pickFiles: string;
    loadSample: string;
  };
  panels: {
    layers: string;
    properties: string;
    layersCount: string;
    resize: string;
    resizeWidth: string;
    showLayers: string;
    hideLayers: string;
    showProperties: string;
    hideProperties: string;
  };
  viewMode: {
    top: string;
    bottom: string;
    layers: string;
    toolbar: string;
  };
  layers: {
    showAll: string;
    hideAll: string;
    layerOpacity: string;
    showLayer: string;
    hideLayer: string;
    layerOpacityFor: string;
    gcodeBadge: string;
  };
  layerType: {
    outline: string;
    copper: string;
    silkscreen: string;
    soldermask: string;
    solderpaste: string;
    drill: string;
    drawing: string;
    unknown: string;
  };
  layer: {
    sideTop: string;
    sideBottom: string;
  };
  properties: {
    side: string;
    size: string;
    gerber: string;
    gerberInches: string;
    gerberMm: string;
    display: string;
    layerCount: string;
    copper: string;
    drill: string;
  };
  exposure: {
    title: string;
    previewStale: string;
    layerMismatch: string;
    gcodeLayer: string;
    traceOffset: string;
    spotDiameter: string;
    overlap: string;
    pitch: string;
    feed: string;
    power: string;
    sMax: string;
    travelFeed: string;
    autoPitch: string;
    m4Dynamic: string;
    generating: string;
    statPitch: string;
    statLines: string;
    statChains: string;
    statGcodeLines: string;
    generate: string;
    hidePath: string;
    showPath: string;
    download: string;
    done: string;
    generatingPath: string;
    generatingGcode: string;
    exposureLines: string;
  };
  traceOffset: {
    chamferBridge: string;
    analyticWalk: string;
    analyticLegs: string;
  };
  machine: {
    title: string;
    online: string;
    offline: string;
    comPort: string;
    baud: string;
    noPorts: string;
    refreshPorts: string;
    connect: string;
    disconnect: string;
    reset: string;
    unlock: string;
    status: string;
    frame: string;
    streaming: string;
    runJob: string;
    stop: string;
    send: string;
    state: string;
    mpos: string;
    progress: string;
  };
  viewer: {
    toolbar: string;
    fitView: string;
    resetView: string;
    flipHorizontal: string;
    select: string;
    pan: string;
    measureDistance: string;
    measureAngle: string;
  };
  status: {
    zoom: string;
    dropHint: string;
  };
  errors: {
    loadGerber: string;
    loadSample: string;
    pickExposureLayer: string;
    invalidExposureLayer: string;
    generateGcode: string;
    samplesNotFound: string;
    layerNotFound: string;
    noExposureLines: string;
  };
}
