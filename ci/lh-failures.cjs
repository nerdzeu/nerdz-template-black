// Prints the accessibility, best-practices and SEO audits that failed in the Lighthouse reports,
// with their elements: ci/check.sh runs it when an assertion fails.
const fs = require("node:fs");
const path = require("node:path");

const DIR = ".ci-out/lighthouse";
const seen = new Set();

for (const file of fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".report.json")) : []) {
    const report = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"));
    for (const category of ["accessibility", "best-practices", "seo"]) {
        for (const { id, weight } of report.categories[category]?.auditRefs || []) {
            const audit = report.audits[id];
            if (!weight || audit.score === null || audit.score === 1) {
                continue;
            }
            for (const item of audit.details?.items || [{}]) {
                const line = `${report.finalDisplayedUrl}: ${id}: ${item.node?.snippet || JSON.stringify(item).slice(0, 300)}\n    ${item.node?.explanation || audit.title}`;
                // the same in each run
                if (!seen.has(line)) {
                    seen.add(line);
                    console.error(line);
                }
            }
        }
    }
}
