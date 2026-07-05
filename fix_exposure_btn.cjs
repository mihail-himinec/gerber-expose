const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.css');
let content = fs.readFileSync(filePath, 'utf8');

content = content.replace(/\.exposure-action-btn \{\s*display: inline-flex;\s*align-items: center;\s*justify-content: center;\s*gap: 0\.4rem;\s*min-width: 0;\s*border: 1px solid var\(--border-strong\);\s*border-radius: var\(--radius-sm\);\s*background: var\(--bg-elevated\);\s*color: var\(--text\);\s*padding: 0\.5rem 0\.45rem;\s*font-size: 0\.78rem;\s*font-weight: 500;\s*cursor: pointer;\s*transition: background 0\.12s ease, border-color 0\.12s ease, color 0\.12s ease;\s*\}/g, `.exposure-action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-width: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
  padding: 0.5rem 0.45rem;
  font-size: 0.78rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.12s ease;
}`);

content = content.replace(/\.exposure-action-btn:hover:not\(:disabled\) \{\s*background: #222938;\s*border-color: rgba\(255, 255, 255, 0\.2\);\s*\}/g, `.exposure-action-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
}`);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
