const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.css');
let content = fs.readFileSync(filePath, 'utf8');

content = content.replace(/\.machine-settings-toggle \{\s*display: flex;\s*align-items: center;\s*justify-content: space-between;\s*gap: 0\.75rem;\s*width: 100%;\s*padding: 0\.55rem 0\.7rem;\s*border: 1px solid var\(--border-strong\);\s*border-radius: var\(--radius-sm\);\s*background: rgba\(255, 255, 255, 0\.03\);\s*color: var\(--text\);\s*font: inherit;\s*font-size: 0\.76rem;\s*font-weight: 600;\s*letter-spacing: 0\.02em;\s*cursor: pointer;\s*\}/g, `.machine-settings-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  width: 100%;
  padding: 0.55rem 0.7rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  cursor: pointer;
  transition: all 0.15s ease;
}`);

content = content.replace(/\.machine-settings-toggle:hover:not\(:disabled\) \{\s*background: rgba\(255, 255, 255, 0\.07\);\s*\}/g, `.machine-settings-toggle:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.09);
}`);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
