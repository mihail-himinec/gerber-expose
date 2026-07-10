const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/components/ExposurePanel.tsx');
let content = fs.readFileSync(filePath, 'utf8');

const returnStart = content.indexOf('  return (\n    <div className="panel-pane">');
const returnEnd = content.indexOf('      <div className="panel-pane__footer">');

const newForm = `  return (
    <div className="panel-pane">
      <div className="panel-pane__body">
        
        <div className="form-grid" style={{ paddingBottom: 0 }}>
          <div className="form-grid__span exposure-layer-row">
            <Select
              className="exposure-layer-row__select"
              label={t("exposure.gcodeLayer")}
              value={exposureLayerId ?? ""}
              disabled={disabled || exposureLayers.length === 0}
              options={exposureLayers.map((layer) => ({
                value: layer.id,
                label: exposureLayerLabel(layer, t),
              }))}
              onChange={onExposureLayerChange}
            />
          </div>

          {!isCamOp ? (
            <div className="ui-field form-grid__span">
              <span className="ui-field__label">{t("exposure.processMode")}</span>
              <div
                className="toggle-group"
                role="group"
                aria-label={t("exposure.processMode")}
              >
                {PROCESS_MODES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={\`toggle-group__btn\${
                      settings.processMode === value ? " toggle-group__btn--active" : ""
                    }\`}
                    aria-pressed={settings.processMode === value}
                    onClick={() => onChange({ processMode: value })}
                  >
                    {t(PROCESS_MODE_I18N_KEY[value])}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {!isCamOp && settings.processMode === "engrave" ? (
            <Select
              className="form-grid__span"
              label={t("exposure.fillAlgorithm")}
              value={settings.fillAlgorithm}
              options={EXPOSURE_FILL_ALGORITHMS.map((value) => ({
                value,
                label: t(EXPOSURE_FILL_ALGORITHM_I18N_KEY[value]),
              }))}
              onChange={(value) => {
                if (isExposureFillAlgorithm(value)) {
                  onChange({ fillAlgorithm: value });
                }
              }}
            />
          ) : null}

          {!isCamOp && settings.processMode === "engrave" && settings.fillAlgorithm === "offset" ? (
            <Select
              className="form-grid__span"
              label={t("exposure.traceOffset")}
              value={settings.traceOffsetStrategy}
              options={TRACE_OFFSET_STRATEGIES.map((value) => ({
                value,
                label: t(TRACE_OFFSET_STRATEGY_I18N_KEY[value]),
              }))}
              onChange={(value) => {
                if (isTraceOffsetStrategy(value)) {
                  onChange({ traceOffsetStrategy: value });
                }
              }}
            />
          ) : null}

          {!isCamOp && settings.processMode === "clear" ? (
            <Field className="form-grid__span" label={t("exposure.clearBorder")}>
              <Input
                type="number"
                min={0}
                step={0.1}
                value={settings.clearBorderMm ?? 1}
                onChange={(e) => onChange({ clearBorderMm: Number(e.target.value) })}
              />
            </Field>
          ) : null}

          {!isCamOp && settings.processMode === "isolation" ? (
            <Field className="form-grid__span" label={t("exposure.isolationPasses")}>
              <Input
                type="number"
                min={1}
                max={20}
                step={1}
                value={settings.isolationPasses ?? 4}
                onChange={(e) => onChange({ isolationPasses: Math.round(Number(e.target.value)) })}
              />
            </Field>
          ) : null}
        </div>

        <PanelSection title={t("exposure.sectionTool")} open={toolOpen} onToggle={() => setToolOpen(!toolOpen)}>
          <div className="form-grid" style={{ paddingTop: 0 }}>
            {isDrillMode && drillTool === "laser" ? (
              <Field label={t("exposure.drillDwell")}>
                <Input
                  type="number"
                  min={1}
                  max={5000}
                  step={10}
                  value={settings.drillDwellMs ?? 120}
                  onChange={(e) => onChange({ drillDwellMs: Math.round(Number(e.target.value)) })}
                />
              </Field>
            ) : null}

            {isMillCut ? (
              <>
                <Field label={t("exposure.millToolDiameter")}>
                  <Input
                    type="number"
                    min={0.05}
                    step={0.05}
                    value={settings.toolDiameterMm ?? 0.8}
                    onChange={(e) => onChange({ toolDiameterMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.millSafeZ")}>
                  <Input
                    type="number"
                    min={0.2}
                    step={0.1}
                    value={settings.safeZMm ?? 2}
                    onChange={(e) => onChange({ safeZMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={isOutlineMode ? t("exposure.millCutDepthOutline") : t("exposure.millCutDepth")}>
                  <Input
                    type="number"
                    min={0.05}
                    step={0.1}
                    value={settings.cutDepthMm ?? 1.8}
                    onChange={(e) => onChange({ cutDepthMm: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.millPeckDepth")}>
                  <Input
                    type="number"
                    min={0}
                    step={0.1}
                    value={settings.peckDepthMm ?? 0.6}
                    onChange={(e) => onChange({ peckDepthMm: Number(e.target.value) })}
                  />
                </Field>
                {isOutlineMode ? (
                  <Field label={t("exposure.outlineOffset")}>
                    <Input
                      type="number"
                      min={0}
                      step={0.1}
                      value={settings.margin ?? 0}
                      onChange={(e) => onChange({ margin: Number(e.target.value) })}
                    />
                  </Field>
                ) : null}
              </>
            ) : null}

            {!isMillCut || (isDrillMode && drillTool === "laser") ? (
              <Field label={isDrillMode ? t("exposure.spotDiameterDrill") : t("exposure.spotDiameter")}>
                <Input
                  type="number"
                  min={0.01}
                  step={0.01}
                  value={settings.spotDiameterMm}
                  onChange={(e) => onChange({ spotDiameterMm: Number(e.target.value) })}
                />
              </Field>
            ) : null}
            {!isCamOp ? (
              <>
                <Field label={t("exposure.overlap")}>
                  <Input
                    type="number"
                    min={0}
                    max={90}
                    step={5}
                    value={Math.round(settings.overlapRatio * 100)}
                    onChange={(e) => onChange({ overlapRatio: Number(e.target.value) / 100 })}
                  />
                </Field>
                <Field label={t("exposure.pitch")}>
                  <Input
                    type="number"
                    min={0.01}
                    step={0.005}
                    value={settings.linePitch}
                    disabled={settings.autoPitch}
                    onChange={(e) => onChange({ linePitch: Number(e.target.value) })}
                  />
                </Field>
              </>
            ) : null}
            {(isOutlineMode || !isMillDrill) ? (
              <Field label={t("exposure.feed")}>
                <Input
                  type="number"
                  min={100}
                  step={50}
                  value={settings.feedRate}
                  onChange={(e) => onChange({ feedRate: Number(e.target.value) })}
                />
              </Field>
            ) : null}
            {!isDrillMode || !isMillDrill ? (
              <div className="form-grid__checkboxes form-grid__span">
                {!isCamOp ? (
                  <Checkbox
                    label={t("exposure.autoPitch")}
                    checked={settings.autoPitch}
                    onChange={(e) => onChange({ autoPitch: e.target.checked })}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        </PanelSection>

        <PanelSection title={t("exposure.sectionOutput")} open={outputsOpen} onToggle={() => setOutputsOpen(!outputsOpen)}>
          <div className="form-grid" style={{ paddingTop: 0 }}>
            {isMillCut ? (
              <>
                <Field label={t("exposure.millPlungeFeed")}>
                  <Input
                    type="number"
                    min={1}
                    step={10}
                    value={settings.plungeFeedMm ?? 120}
                    onChange={(e) => onChange({ plungeFeedMm: Math.round(Number(e.target.value)) })}
                  />
                </Field>
                <Field label={t("exposure.millSpindleRpm")}>
                  <Input
                    type="number"
                    min={0}
                    step={1000}
                    value={settings.spindleRpm ?? 12000}
                    onChange={(e) => onChange({ spindleRpm: Math.round(Number(e.target.value)) })}
                  />
                </Field>
              </>
            ) : null}

            {!isMillDrill ? (
              <>
                <Field label={t("exposure.power")}>
                  <Input
                    type="number"
                    min={0}
                    max={settings.sMax}
                    step={10}
                    value={settings.laserPower}
                    onChange={(e) => onChange({ laserPower: Number(e.target.value) })}
                  />
                </Field>
                <Field label={t("exposure.sMax")}>
                  <Input
                    type="number"
                    min={1}
                    step={1}
                    value={settings.sMax}
                    onChange={(e) => onChange({ sMax: Number(e.target.value) })}
                  />
                </Field>
              </>
            ) : null}
            
            <Field label={t("exposure.travelFeed")}>
              <Input
                type="number"
                min={100}
                step={100}
                value={settings.travelFeed}
                onChange={(e) => onChange({ travelFeed: Number(e.target.value) })}
              />
            </Field>

            {!isMillDrill ? (
              <Select
                className="form-grid__span"
                label={t("exposure.dialect")}
                value={settings.dialect}
                options={LASER_DIALECTS.map((value) => ({
                  value,
                  label: t(\`exposure.dialect_\${value}\`),
                }))}
                onChange={(value) => {
                  if (isLaserDialect(value)) {
                    onChange({ dialect: value });
                  }
                }}
              />
            ) : null}

            <div className="ui-field form-grid__span">
              <span className="ui-field__label">{t("exposure.jobOrigin")}</span>
              <div className="toggle-group" role="group" aria-label={t("exposure.jobOrigin")}>
                {(["current", "absolute"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={\`toggle-group__btn\${
                      settings.origin.mode === mode ? " toggle-group__btn--active" : ""
                    }\`}
                    aria-pressed={settings.origin.mode === mode}
                    onClick={() => onChange({ origin: { ...settings.origin, mode } })}
                  >
                    {t(mode === "current" ? "exposure.originCurrent" : "exposure.originAbsolute")}
                  </button>
                ))}
              </div>
            </div>

            {settings.origin.mode === "absolute" ? (
              <>
                <Field label={t("exposure.originPlaceX")}>
                  <Input
                    type="number"
                    step={1}
                    value={settings.origin.placeX}
                    onChange={(e) =>
                      onChange({ origin: { ...settings.origin, placeX: Number(e.target.value) } })
                    }
                  />
                </Field>
                <Field label={t("exposure.originPlaceY")}>
                  <Input
                    type="number"
                    step={1}
                    value={settings.origin.placeY}
                    onChange={(e) =>
                      onChange({ origin: { ...settings.origin, placeY: Number(e.target.value) } })
                    }
                  />
                </Field>
              </>
            ) : null}

            {!isMillDrill ? (
              <div className="form-grid__checkboxes form-grid__span">
                <Checkbox
                  label={t("exposure.m4Dynamic")}
                  checked={settings.useDynamicPower}
                  onChange={(e) => onChange({ useDynamicPower: e.target.checked })}
                />
              </div>
            ) : null}
          </div>
        </PanelSection>

      </div>
`;

content = content.substring(0, returnStart) + newForm + content.substring(returnEnd);
fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
