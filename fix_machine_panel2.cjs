const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/components/MachinePanel.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// Remove sharedWarning
content = content.replace(/\{\s*sharedWarning \?\s*\(\s*<p className="machine-notice machine-notice--warning" role="alert">\s*\{sharedWarning\}\s*<\/p>\s*\)\s*:\s*null\s*\}/g, '');

// Remove noJobHint
content = content.replace(/\{\s*connected && !job \?\s*<p className="machine-notice">\{t\("machine\.noJobHint"\)\}<\/p>\s*:\s*null\s*\}/g, '');

// Remove boundsWarningText
content = content.replace(/\{\s*boundsWarningText \?\s*\(\s*<p className="machine-notice machine-notice--warning" style=\{\{ marginBottom: '0\.55rem' \}\} role="alert">\s*\{boundsWarningText\}\s*<\/p>\s*\)\s*:\s*null\s*\}/g, '');

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
