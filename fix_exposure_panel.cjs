const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'src/components/ExposurePanel.tsx');
let content = fs.readFileSync(filePath, 'utf8');

// Remove exposureLayerMismatch warning
content = content.replace(/\{\s*exposureLayerMismatch \?\s*\(\s*<p className="exposure-notice">\{t\("exposure\.layerMismatch"\)\}<\/p>\s*\)\s*:\s*null\s*\}/g, '');

// Remove drillFit oversize warning
content = content.replace(/\{\s*isMillDrill && drillFit && drillFit\.oversizedCount > 0 \?\s*\(\s*<p className="exposure-notice exposure-notice--warn">[\s\S]*?<\/p>\s*\)\s*:\s*null\s*\}/g, '');

// Remove the whole metrics dl
content = content.replace(/<dl className="exposure-summary__metrics">[\s\S]*?<\/dl>/g, '');

// Remove the summary head pitch
content = content.replace(/<span className="exposure-summary__pitch">[\s\S]*?<\/span>/g, '');

// Remove the summary block if it's just the badge, or make it more compact. Actually, let's just keep the badge but inline it.
// Let's replace the whole exposure-summary block with just a simple compact message if needed, or remove it and rely on the Generate button state.
// The user says "meaningless statistics". The badge just says "Ready" or "Stale". We can just show "Stale" if it's stale, otherwise nothing.

const summaryRegex = /\{\s*!generateBusy && hasResult \?\s*\(\s*<div\s*className=\{\`exposure-summary\$\{previewStale \? " exposure-summary--stale" : ""\}\`\}\s*>[\s\S]*?<\/div>\s*\)\s*:\s*null\s*\}/g;

content = content.replace(summaryRegex, `{previewStale && hasResult && !generateBusy ? (
          <div className="exposure-summary exposure-summary--stale" style={{ padding: '0.5rem', marginTop: '-0.5rem', marginBottom: '0.5rem' }}>
            <span className="exposure-summary__badge exposure-summary__badge--stale">
              {t("exposure.summaryStale")}
            </span>
          </div>
        ) : null}`);

fs.writeFileSync(filePath, content, 'utf8');
console.log("Done");
