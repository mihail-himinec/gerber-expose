const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// The goal is to:
// 1. Move OperationWorkspace back to the Left panel (or a dedicated CAM panel).
// 2. Make the Right panel exclusively MachinePanel.
// 3. Remove the two-column logic from the right panel.

// Let's find the ResizablePanel for "left"
const leftPanelStart = content.indexOf('<ResizablePanel\n            side="left"');
const leftPanelEnd = content.indexOf('</ResizablePanel>', leftPanelStart) + '</ResizablePanel>'.length;

// Let's find the ResizablePanel for "right"
const rightPanelStart = content.indexOf('<ResizablePanel\n            side="right"');
const rightPanelEnd = content.indexOf('</ResizablePanel>', rightPanelStart) + '</ResizablePanel>'.length;

// We need to replace the Left Panel to include both LayerPanel and the CAM operations (OperationWorkspace).
// Or maybe we can just put the OperationModePicker and workspaces in the left panel.
// Wait, the user said: "CAM слева, Станок справа. Это классический и очень удобный паттерн."
// So Left Panel = CAM (OperationModePicker + Workspaces) + Layers?
// Actually, we can just put LayerPanel and CAM in the left panel. Let's make it a tabbed or stacked view, or just put CAM below Layers.
// Let's just stack them: Layers at the top (maybe collapsible), CAM at the bottom. Or just CAM.
// The user said: "Сворачиваемые секции (Accordion): джойстик, настройки, профили — всё в сворачиваемых "гармошках", чтобы экономить место."
// Wait, the user selected "always_visible" for machine controls: "Всегда на виду: джойстик и кнопки запуска всегда открыты в правом сайдбаре."
// And for CAM settings: "Implement an accordion/collapsible menu system for CAM settings in the left panel to keep it narrow and clean."

// Let's rewrite the Left Panel:
const newLeftPanel = `<ResizablePanel
            side="left"
            title={t("panels.cam")}
            defaultWidth={340}
            collapsed={leftPanelCollapsed}
          >
            <div className="left-panel">
              <OperationModePicker value={activeOp} onChange={setActiveOp} disabled={machineBusy} />
              <div className="left-panel__content">
                {OPERATION_KINDS.map((op) => (
                  <div
                    key={op}
                    className="left-panel__workspace"
                    hidden={activeOp !== op}
                    aria-hidden={activeOp !== op}
                  >
                    {renderWorkspace(op)}
                  </div>
                ))}
              </div>
            </div>
          </ResizablePanel>`;

// Let's rewrite the Right Panel:
const newRightPanel = `<ResizablePanel
            side="right"
            title={t("panels.machine")}
            defaultWidth={340}
            collapsed={rightPanelCollapsed}
          >
            <div className="right-panel">
              <MachinePanel
                profilesData={profilesData}
                onProfilesChange={persistProfiles}
                profileId={profilesData.assignments[activeOp]}
                onSelectProfile={(id) => assignProfile(activeOp, id)}
                job={previews[activeOp]?.job ?? null}
                panelActive
                consoleRef={machineConsoleRef}
                onTerminalBinding={handleTerminalBinding}
                onStatusChange={(snapshot) => handleMachineStatus(activeOp, snapshot)}
                onStreamUiFrame={(progress, streaming) =>
                  handleStreamUiFrame(activeOp, progress, streaming)
                }
                sharedWarning={sharedProfileWarning}
              />
            </div>
          </ResizablePanel>`;

content = content.substring(0, leftPanelStart) + newLeftPanel + content.substring(leftPanelEnd, rightPanelStart) + newRightPanel + content.substring(rightPanelEnd);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
