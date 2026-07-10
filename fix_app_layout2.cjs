const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// I need to add LayerPanel back into the left panel.
// The user wants CAM and Layers on the left.
// Let's put LayerPanel above the CAM workspaces.
const layerPanelCode = `
              <LayerPanel
                layers={project.readResult.layers}
                visibleLayerIds={visibleLayerIds}
                selectedLayerId={selectedLayerId}
                exposureLayerId={previews[activeOp]?.layerId ?? null}
                layerOpacities={layerOpacities}
                onToggleVisibility={toggleLayerVisibility}
                onShowAll={showAllLayers}
                onHideAll={hideAllLayers}
                onSelectLayer={selectLayer}
                onOpacityChange={setLayerOpacity}
              />
`;

content = content.replace(/<div className="left-panel">/, `<div className="left-panel">
${layerPanelCode}`);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
