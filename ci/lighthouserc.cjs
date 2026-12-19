// Lighthouse CI: audits the LIGHTHOUSE pages of ci/common.cjs as a desktop browser (this template
// is desktop-only: phones get the mobile template), with simulated throttling.
const { BASE, LIGHTHOUSE, chromePath, chromeFlags } = require("./common.cjs");

const urlPattern = (paths) => "^" + BASE.replace(/\./g, "\\.") + "(" + paths.map((p) => p.replace(/[.?]/g, "\\$&")).join("|") + ")$";

// The floors of the minimal template: accessibility 100; SEO 100 on guest pages and 90 on the
// logged-in ones (they have no meta description: the site sets it for guests only).
const everyPage = {
    "categories:performance": ["error", { minScore: 0.9 }],
    "categories:accessibility": ["error", { minScore: 1 }],
    "categories:best-practices": ["error", { minScore: 1 }],
    "cumulative-layout-shift": ["error", { maxNumericValue: 0.1 }]
};

module.exports = {
    ci: {
        collect: {
            url: [...LIGHTHOUSE.guest, ...LIGHTHOUSE.user].map((p) => BASE + p),
            // the best of 3 runs (LHCI's default aggregation) smooths out a noisy CI machine
            numberOfRuns: Number(process.env.LHCI_RUNS || 3),
            chromePath: chromePath(),
            puppeteerScript: "./ci/lh-login.cjs",
            puppeteerLaunchOptions: { args: chromeFlags() },
            settings: {
                preset: "desktop",
                // keep the session the login script created
                disableStorageReset: true
            }
        },
        assert: {
            assertMatrix: [
                {
                    matchingUrlPattern: urlPattern(LIGHTHOUSE.guest),
                    assertions: { ...everyPage, "categories:seo": ["error", { minScore: 1 }] }
                },
                {
                    // logged-in pages are not indexable, and their <head> (meta description) is
                    // written by the core, not by the template
                    matchingUrlPattern: urlPattern(LIGHTHOUSE.user),
                    assertions: { ...everyPage, "categories:seo": ["error", { minScore: 0.9 }] }
                }
            ]
        },
        upload: {
            target: "filesystem",
            outputDir: ".ci-out/lighthouse"
        }
    }
};
