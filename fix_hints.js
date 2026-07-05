const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/components/ExposurePanel.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// Remove outlineModeHint
content = content.replace(/<p className="ui-field__hint form-grid__span">\{t\("exposure\.outlineModeHint"\)\}<\/p>/g, '');

// Remove drillModeHint
content = content.replace(/<p className="ui-field__hint form-grid__span">\{t\("exposure\.drillModeHint"\)\}<\/p>/g, '');

// Remove drillToolMill / drillToolLaser hint
content = content.replace(/<p className="ui-field__hint form-grid__span">\s*\{t\(drillTool === "mill" \? "exposure\.drillToolMill" : "exposure\.drillToolLaser"\)\}\s*<\/p>/g, '');

// Remove outlineToolMill hint
content = content.replace(/<p className="ui-field__hint form-grid__span">\{t\("exposure\.outlineToolMill"\)\}<\/p>/g, '');

// Remove origin hint
content = content.replace(/<p className="ui-field__hint">\s*\{t\(\s*settings\.origin\.mode === "current"\s*\?\s*"exposure\.originCurrentHint"\s*:\s*"exposure\.originAbsoluteHint",?\s*\)\}\s*<\/p>/g, '');

// Also fix the ternary logic if it became empty
// e.g. `) : isOutlineMode ? ( ) : ( )` -> this might break if we just remove the `<p>`.

// Let's just do it with AST or careful regex.
