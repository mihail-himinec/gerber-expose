const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// I need to remove the first ResizablePanel for "layers" since I moved LayerPanel into the left panel.
// Let's find the first ResizablePanel with side="left"
const firstLeftPanelStart = content.indexOf('<ResizablePanel\n            side="left"');
const firstLeftPanelEnd = content.indexOf('</ResizablePanel>', firstLeftPanelStart) + '</ResizablePanel>'.length;

// Wait, the first one was the original one. The second one is the one I added.
// Let's check the file content.
// Ah, the original one was:
/*
          <ResizablePanel
            side="left"
            title={t("panels.layers")}
            defaultWidth={300}
            collapsed={leftPanelCollapsed}
          >
            <LayerPanel ... />
          </ResizablePanel>
*/
// And I replaced the right panel with a new left panel? No, I replaced the first left panel with the new left panel, and then I added LayerPanel inside it.
// Let's verify.
