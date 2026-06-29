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
    saveProject: string;
    openProject: string;
    newProject: string;
    goHome: string;
    openRecent: string;
    recentEmpty: string;
    samplesMenu: string;
    loadSample: string;
    grid: string;
    gridStep: string;
    unit: string;
    unitPicker: string;
  };
  project: {
    saved: string;
  };
  start: {
    title: string;
    hint: string;
    subhint: string;
    pickFiles: string;
    loadSample: string;
    openProject: string;
    recentTitle: string;
    recentEmpty: string;
    recentEmptyHint: string;
    layers: string;
    sampleBadge: string;
    removeRecent: string;
  };
  samples: {
    easyedaDemo: {
      title: string;
      description: string;
    };
    mchck: {
      title: string;
      description: string;
    };
    clockblock: {
      title: string;
      description: string;
    };
  };
  load: {
    title: string;
    preparing: string;
    fetchingSamples: string;
    reading: string;
    plotting: string;
    rendering: string;
    fileCount: string;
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
    groupTop: string;
    groupBottom: string;
    groupOther: string;
    visibleSummary: string;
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
    processMode: string;
    processEngrave: string;
    processIsolation: string;
    processClear: string;
    clearBorder: string;
    isolationPasses: string;
    fillAlgorithm: string;
    algorithmHatch: string;
    algorithmOffset: string;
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
    summaryReady: string;
    summaryStale: string;
    summaryPitch: string;
    summaryEngrave: string;
    summaryContours: string;
    summaryChains: string;
    summaryGcode: string;
    generate: string;
    hidePath: string;
    showPath: string;
    viewGcode: string;
    download: string;
    downloadSaved: string;
    generatingPath: string;
    generatingGcode: string;
    exposureLines: string;
    simulate: string;
    simToolbar: string;
    simPlay: string;
    simPause: string;
    simReset: string;
    simClose: string;
    simSpeed: string;
    simProgress: string;
    simDurationHint: string;
    simMinimapShow: string;
    simMinimapHide: string;
  };
  traceOffset: {
    chamferBridge: string;
    analyticWalk: string;
    analyticLegs: string;
  };
  gcodeViewer: {
    title: string;
    meta: string;
    copy: string;
    copied: string;
    close: string;
  };
  gcodeMinimap: {
    title: string;
    currentLine: string;
    collapse: string;
    expand: string;
    opacity: string;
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
    mposLabel: string;
    progress: string;
    summaryConnected: string;
    sectionRun: string;
    sectionService: string;
    sectionConsole: string;
    consoleEmpty: string;
    openConnection: string;
    manageConnection: string;
    connectionModalTitle: string;
    connectionSettings: string;
    offlineHint: string;
    noJobHint: string;
    connecting: string;
    connectError: string;
    connectionLabel: string;
    connectionInfo: string;
    footerConnection: string;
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
  patterns: {
    testPatterns: string;
    examples: string;
    categoryPcb: string;
    categoryLaser: string;
    pcbFeatures: string;
    laserCalibration: string;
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
    downloadGcode: string;
    loadProject: string;
    saveProject: string;
    noProjectSource: string;
    projectTooLarge: string;
  };
}
