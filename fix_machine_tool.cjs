const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.css');
let content = fs.readFileSync(filePath, 'utf8');

content = content.replace(/\.machine-tool \{\s*display: inline-flex;\s*align-items: center;\s*justify-content: center;\s*width: 2\.4rem;\s*height: 2\.1rem;\s*border: 1px solid var\(--border-strong\);\s*border-radius: var\(--radius-sm\);\s*background: var\(--bg-elevated\);\s*color: var\(--text-muted\);\s*cursor: pointer;\s*transition: background 0\.12s ease, color 0\.12s ease, border-color 0\.12s ease;\s*\}/g, `.machine-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.4rem;
  height: 2.1rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-muted);
  cursor: pointer;
  transition: all 0.12s ease;
}`);

content = content.replace(/\.machine-tool:hover:not\(:disabled\) \{\s*background: #222938;\s*border-color: rgba\(255, 255, 255, 0\.2\);\s*color: var\(--text\);\s*\}/g, `.machine-tool:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
  color: var(--text);
}`);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
