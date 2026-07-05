const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/components/MachinePanel.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// The goal is to rewrite the return statement of MachinePanel.
// Let's find the start of the return statement.
const returnStart = content.indexOf('  return (\n    <div className="panel-pane">');
const returnEnd = content.lastIndexOf('  );\n}');

const newReturn = `  return (
    <div className="panel-pane">
      <div className="machine-pane__profiles">
        <MachineProfileBar
          profiles={profilesData.profiles}
          activeProfile={activeProfile}
          connected={connected}
          disabled={streaming || commandBusy || connecting}
          onSelectProfile={(id) => void handleSelectProfile(id)}
          onAddProfile={() => persistProfiles(addProfile(profilesData))}
          onDuplicateProfile={() =>
            persistProfiles(
              addProfile(profilesData, {
                name: \`\${activeProfile.name} (\${t("machine.profileCopySuffix")})\`,
                firmware: activeProfile.firmware,
                connection: activeProfile.connection,
                tool: activeProfile.tool,
                port: activeProfile.port,
                hostUrl: activeProfile.hostUrl,
                networkPort: activeProfile.networkPort,
                baud: activeProfile.baud,
                workWidthMm: activeProfile.workWidthMm,
                workHeightMm: activeProfile.workHeightMm,
              }),
            )
          }
          onEditProfile={() => setProfileEditOpen(true)}
          onDeleteProfile={() => void handleDeleteProfile()}
          onConnectClick={() => void handleConnectClick()}
        />
      </div>

      <div className="panel-pane__body">
        {connectError ? (
          <p className="machine-notice machine-notice--warning" role="alert">
            {connectError}
          </p>
        ) : null}

        {connecting ? <p className="machine-notice">{t("machine.connecting")}</p> : null}

        <div className="machine-actions">
          {sharedWarning ? (
            <p className="machine-notice machine-notice--warning" role="alert">
              {sharedWarning}
            </p>
          ) : null}

          {connected && !job ? <p className="machine-notice">{t("machine.noJobHint")}</p> : null}

          <div className={\`machine-position\${connected ? "" : " machine-position--offline"}\`}>
            <div className="machine-position__row">
              <span>{t("machine.positionMpos")}</span>
              <span>{formatAxisPos(status?.position.mpos)}</span>
            </div>
            <div className="machine-position__row">
              <span>{t("machine.positionWpos")}</span>
              <span>{formatAxisPos(status?.position.wpos)}</span>
            </div>
            {connected && status?.state ? (
              <div className="machine-position__row machine-position__row--state">
                <span>{t("machine.state", { state: status.state })}</span>
              </div>
            ) : null}
          </div>

          {driver.capabilities.homing || driver.capabilities.workZero ? (
            <div className="machine-toolbar">
              {driver.capabilities.homing ? (
                <ToolButton
                  label={t("machine.home")}
                  icon={machineIcons.home}
                  onClick={() => void handleHome()}
                  disabled={machineDisabled || !driver.home}
                />
              ) : null}
              {driver.capabilities.workZero ? (
                <>
                  <ToolButton
                    label={t("machine.setZero")}
                    icon={machineIcons.setZero}
                    onClick={() => void handleSetZero()}
                    disabled={machineDisabled || !driver.setWorkZero}
                  />
                  <ToolButton
                    label={t("machine.goToZero")}
                    icon={machineIcons.goToZero}
                    onClick={() => void handleGoToZero()}
                    disabled={machineDisabled || !driver.goToZero}
                  />
                </>
              ) : null}
              <span className="machine-toolbar__divider" />
              {driver.capabilities.softReset ? (
                <ToolButton
                  label={t("machine.reset")}
                  icon={machineIcons.reset}
                  onClick={() => void runCommand(async () => driver.softReset?.())}
                  disabled={machineDisabled}
                />
              ) : null}
              {driver.capabilities.unlock ? (
                <ToolButton
                  label={t("machine.unlock")}
                  icon={machineIcons.unlock}
                  onClick={() => void runCommand(async () => driver.unlock?.())}
                  disabled={machineDisabled}
                />
              ) : null}
              <ToolButton
                label={t("machine.status")}
                icon={machineIcons.status}
                onClick={() => void handleStatus()}
                disabled={machineDisabled}
              />
            </div>
          ) : null}

          <MachineJogPad
            disabled={machineDisabled || !driver.capabilities.jog}
            onJog={async (dx, dy, dz, feed) => {
              if (!driver.jog) {
                return;
              }
              await driver.jog({ x: dx, y: dy, z: dz }, feed);
            }}
            onJogCancel={async () => {
              if (driver.jogCancel) {
                await driver.jogCancel();
              }
            }}
            onJogComplete={() => {
              void refreshStatus();
            }}
            onJogError={(err) => {
              void handleCommandError(err);
            }}
          />

          {driver.capabilities.firmwareSettings ? (
            <div className="machine-settings-block">
              <button
                type="button"
                className={\`machine-settings-toggle\${settingsOpen ? " machine-settings-toggle--open" : ""}\`}
                onClick={() => setSettingsOpen((prev) => !prev)}
                disabled={!connected || commandBusy}
                aria-expanded={settingsOpen}
              >
                <span>{t("machine.sectionSettings")}</span>
                <span>{settingsOpen ? t("machine.settingsHide") : t("machine.settingsShow")}</span>
              </button>
              {settingsOpen ? <MachineSettingsPanel driver={driver} disabled={machineDisabled} /> : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="panel-pane__footer">
        {connected && driver.capabilities.emergencyStop ? (
          <button
            type="button"
            className="machine-estop"
            style={{ marginBottom: '0.55rem' }}
            onClick={() => void handleEmergencyStop()}
          >
            {t("machine.emergencyStop")}
          </button>
        ) : null}

        {boundsWarningText ? (
          <p className="machine-notice machine-notice--warning" style={{ marginBottom: '0.55rem' }} role="alert">
            {boundsWarningText}
          </p>
        ) : null}

        <div className="machine-run-row">
          <button
            type="button"
            className="machine-run-primary"
            onClick={() => void handleRunJob()}
            disabled={machineDisabled || !job || !driver.capabilities.streamGcode}
          >
            {machineIcons.play}
            <span>{streaming ? t("machine.streaming") : t("machine.runJob")}</span>
          </button>
          <ToolButton
            label={t("machine.frame")}
            icon={machineIcons.frame}
            onClick={() => void handleFrame()}
            disabled={machineDisabled || !job || !driver.capabilities.streamGcode}
          />
          {driver.capabilities.pauseResume ? (
            <ToolButton
              label={paused ? t("machine.resume") : t("machine.pause")}
              icon={paused ? machineIcons.resume : machineIcons.pause}
              onClick={() => void handlePauseResume()}
              disabled={!connected || !streaming}
            />
          ) : null}
          <ToolButton
            label={t("machine.stop")}
            icon={machineIcons.stop}
            onClick={() => void handleStopJob()}
            disabled={!connected || !streaming || !driver.capabilities.abortStream}
          />
        </div>
      </div>

      {profileEditOpen ? (
        <MachineProfileEditModal
          profile={activeProfile}
          canDelete={profilesData.profiles.length > 1}
          ports={ports}
          onRefreshPorts={refreshPorts}
          onSave={(profile) => persistProfiles(upsertProfile(profilesData, profile))}
          onDelete={() => void handleDeleteProfile()}
          onClose={() => setProfileEditOpen(false)}
        />
      ) : null}
    </div>`;

content = content.substring(0, returnStart) + newReturn + content.substring(returnEnd);
fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
