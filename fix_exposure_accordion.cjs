const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/components/ExposurePanel.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// The user wants accordion/collapsible menus for CAM settings.
// We already have `outputsOpen` for Output Settings.
// Let's add a `toolOpen` state for Tool Settings (diameter, depth, feed, etc).
// We'll need to import `useState` and add it.

// Let's create an Accordion component or just use simple collapsible sections.
// Since we don't have a generic Accordion, let's just create a simple one in ExposurePanel.tsx or use the existing `machine-settings-toggle` style.
// Let's use the `machine-settings-toggle` style for CAM settings too. We can rename it to `panel-section-toggle` in CSS later, but for now let's just reuse the class or create a new one.

// Let's create a new component `PanelSection` in ExposurePanel.tsx
const panelSectionCode = `
function PanelSection({ title, open, onToggle, children }: { title: string, open: boolean, onToggle: () => void, children: React.ReactNode }) {
  return (
    <div className="panel-section">
      <button
        type="button"
        className={\`panel-section__toggle\${open ? " panel-section__toggle--open" : ""}\`}
        onClick={onToggle}
        aria-expanded={open}
      >
        <span>{title}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.2s ease'
          }}
        >
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      </button>
      {open ? <div className="panel-section__content">{children}</div> : null}
    </div>
  );
}
`;

// Insert PanelSection before ExposurePanel function
content = content.replace(/export function ExposurePanel/, `${panelSectionCode}\nexport function ExposurePanel`);

// Add state for toolOpen
content = content.replace(/const \[outputsOpen, setOutputsOpen\] = useState\(false\);/, `const [outputsOpen, setOutputsOpen] = useState(false);
  const [toolOpen, setToolOpen] = useState(true);`);

// Now let's wrap the tool settings in PanelSection.
// The tool settings start around `{!isCamOp ? (` for processMode, or `{isMillCut ? (` for mill settings.
// Actually, let's group them:
// 1. "Operation" (Layer, Process Mode, Algorithm)
// 2. "Tool & Path" (Diameter, Overlap, Pitch, Feed, Depth)
// 3. "Output & Origin" (Power, Dialect, Origin)

// Let's just rewrite the whole form-grid part.
