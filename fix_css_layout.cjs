const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.css');
let content = fs.readFileSync(filePath, 'utf8');

content = content.replace(/\.right-panel \{\s*display: flex;\s*flex-direction: column;\s*height: 100%;\s*min-height: 0;\s*\}\s*\.right-panel__content \{\s*flex: 1;\s*min-height: 0;\s*display: grid;\s*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);\s*\}\s*\.right-panel__content--machine-only \{\s*grid-template-columns: minmax\(0, 1fr\);\s*\}\s*\.right-panel__cam-column \{\s*display: flex;\s*flex-direction: column;\s*min-width: 0;\s*min-height: 0;\s*border-right: 1px solid var\(--border\);\s*\}/g, `.left-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.left-panel__content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.right-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}`);

content = content.replace(/\.right-panel__cam \{\s*flex: 1;\s*min-height: 0;\s*display: flex;\s*flex-direction: column;\s*\}\s*\.right-panel__workspace \{\s*flex: 1;\s*min-height: 0;\s*display: flex;\s*flex-direction: column;\s*\}\s*\.right-panel__workspace\[hidden\] \{\s*display: none;\s*\}\s*\.right-panel__machine-column \{\s*min-width: 0;\s*min-height: 0;\s*display: flex;\s*flex-direction: column;\s*\}/g, `.left-panel__workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.left-panel__workspace[hidden] {
  display: none;
}`);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
