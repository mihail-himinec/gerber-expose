const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/App.css');
let content = fs.readFileSync(filePath, 'utf8');

content = content.replace(/\.ui-input \{\s*width: 100%;\s*border-radius: var\(--radius-sm\);\s*border: 1px solid var\(--border-strong\);\s*background: var\(--bg-input\);\s*color: var\(--text\);\s*padding: 0\.5rem 0\.65rem;\s*font-size: 0\.84rem;\s*font-family: inherit;\s*transition: border-color 0\.15s ease, box-shadow 0\.15s ease;\s*\}/g, `.ui-input {
  width: 100%;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
  padding: 0.5rem 0.65rem;
  font-size: 0.84rem;
  font-family: inherit;
  transition: all 0.15s ease;
}`);

content = content.replace(/\.ui-input:hover:not\(:disabled\) \{\s*border-color: rgba\(255, 255, 255, 0\.22\);\s*\}/g, `.ui-input:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.09);
}`);

content = content.replace(/\.ui-input:focus-visible \{\s*outline: none;\s*border-color: rgba\(59, 130, 246, 0\.55\);\s*box-shadow: 0 0 0 2px rgba\(59, 130, 246, 0\.18\);\s*\}/g, `.ui-input:focus-visible {
  outline: none;
  background: rgba(0, 0, 0, 0.2);
  border-color: rgba(59, 130, 246, 0.55);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.18);
}`);

// For ui-dropdown__trigger
content = content.replace(/\.ui-dropdown__trigger \{\s*display: inline-flex;\s*align-items: center;\s*justify-content: space-between;\s*gap: 0\.5rem;\s*width: 100%;\s*border: 1px solid var\(--border-strong\);\s*border-radius: var\(--radius-sm\);\s*background: var\(--bg-input\);\s*color: var\(--text\);\s*cursor: pointer;\s*transition:[\s\S]*?box-shadow 0\.15s ease;\s*\}/g, `.ui-dropdown__trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
  cursor: pointer;
  transition: all 0.15s ease;
}`);

content = content.replace(/\.ui-dropdown__trigger:hover:not\(:disabled\) \{\s*border-color: rgba\(255, 255, 255, 0\.22\);\s*\}/g, `.ui-dropdown__trigger:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.09);
}`);

content = content.replace(/\.ui-dropdown__trigger:focus-visible \{\s*outline: none;\s*border-color: rgba\(59, 130, 246, 0\.55\);\s*box-shadow: 0 0 0 2px rgba\(59, 130, 246, 0\.18\);\s*\}/g, `.ui-dropdown__trigger:focus-visible {
  outline: none;
  background: rgba(0, 0, 0, 0.2);
  border-color: rgba(59, 130, 246, 0.55);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.18);
}`);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
