// Renders every page of ci/common.cjs as a guest and as the test user, at two desktop
// widths (phones get the mobile template), and fails on: HTTP errors, JS errors, console errors, failed requests to the site,
// horizontal overflow, and broken interactions (comments, notifications, PM, tabs).
// It saves the HTML the server sent (pages and the fragments loaded by AJAX) into
// .ci-out/html for html-validate, and screenshots into .ci-out/shots.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";

const require = createRequire(import.meta.url);
const { BASE, USER, PAGES, chromePath, chromeFlags } = require("./common.cjs");

const OUT = path.resolve(".ci-out");
// a desktop template (phones get the mobile one, on the mobile host): two desktop widths
const WIDTHS = [1440, 1024];
const problems = [];
const savedFragments = new Set();

fs.rmSync(path.join(OUT, "html"), { recursive: true, force: true });
fs.rmSync(path.join(OUT, "shots"), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "html"), { recursive: true });
fs.mkdirSync(path.join(OUT, "shots"), { recursive: true });

const slug = (s) => s.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "_").replace(/_+$/, "") || "root";
const isSite = (url) => /^https:\/\/[a-z]+\.local\.nerdz\.eu\//.test(url);

// AJAX fragments are partial documents: wrap them so they can be validated like pages.
function saveFragment(url, body) {
    const u = new URL(url);
    const key = u.pathname + "?" + [...u.searchParams.keys()].sort().join(",");
    if (savedFragments.has(key)) {
        return;
    }
    savedFragments.add(key);
    const doc = "<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><title>fragment</title></head><body>\n" +
        body + "\n</body></html>\n";
    fs.writeFileSync(path.join(OUT, "html", "fragment-" + slug(u.pathname + "-" + u.searchParams.get("action")) + ".html"), doc);
}

function watch(page, ctx) {
    page.on("pageerror", (e) => problems.push(`${ctx()}: JS error: ${e.message}`));
    page.on("console", (m) => {
        if (m.type() === "error") {
            problems.push(`${ctx()}: console error: ${m.text()} ${m.location()?.url || ""}`);
        }
    });
    page.on("requestfailed", (r) => {
        if (isSite(r.url())) {
            problems.push(`${ctx()}: request failed: ${r.url()} ${r.failure()?.errorText}`);
        }
    });
    page.on("response", async (r) => {
        const url = r.url();
        if (!isSite(url)) {
            return;
        }
        if (r.status() >= 400) {
            problems.push(`${ctx()}: HTTP ${r.status()} ${url}`);
            return;
        }
        const type = r.request().resourceType();
        if ((type === "xhr" || type === "fetch") && /\.html\.php/.test(url) && /text\/html/.test(r.headers()["content-type"] || "")) {
            try {
                saveFragment(url, await r.text());
            } catch {
                // body not available (redirect): nothing to validate
            }
        }
    });
}

async function login(page) {
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(BASE + "/index.php", { waitUntil: "networkidle0" });
    await page.type("#loginfrm input[name=username]", USER.username);
    await page.type("#loginfrm input[name=password]", USER.password);
    await Promise.all([
        page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }),
        page.click("#loginfrm input[type=submit]")
    ]);
    if (!(await page.$("#logout"))) {
        throw new Error("login failed");
    }
}

// Interactions: each returns an error string, or nothing when it works.
const INTERACTIONS = {
    "user /home.php 1440": async (page) => {
        await page.click("#postlist .showcomments");
        await page.waitForSelector("#postlist .frmcomment, #postlist .singlecomment", { timeout: 8000 });
        // the cookie notice covers the footer, where the notification counter is, until dismissed
        if (await page.$("#cookieChoiceDismiss")) {
            await page.click("#cookieChoiceDismiss");
        }
        await page.click("#notifycounter");
        await page.waitForSelector("#notify_list", { visible: true, timeout: 8000 });
        await page.waitForFunction(() => /reacted to your post/.test(document.querySelector("#notify_list").textContent), { timeout: 8000 });
        await page.screenshot({ path: path.join(OUT, "shots", "notifications.png") });
        // the votes lead to who voted
        await Promise.all([
            page.waitForNavigation({ waitUntil: "networkidle0", timeout: 15000 }),
            page.click('#notify_list a[href*="?votes=post"]')
        ]);
        await page.waitForSelector(".votes-dialog li", { timeout: 8000 });
    },
    "user /tester.2 1440": async (page) => {
        await page.waitForSelector("#postlist .singlecomment", { timeout: 8000 });
        await page.waitForSelector("#postlist .singlecomment img.reaction-inline[alt=':heart:']", { timeout: 3000 });
        // who voted
        await page.click("#postlist .thumbs-counter");
        await page.waitForFunction(() => document.querySelectorAll(".votes-dialog li").length === 5, { timeout: 5000 });
        await page.screenshot({ path: path.join(OUT, "shots", "votes.png") });
        await page.click(".votes-dialog .votes-close");
        await page.waitForFunction(() => !document.querySelector(".votes-dialog"), { timeout: 3000 });
        // :name completes the name of a reaction
        await page.type("#postlist textarea", "wow :hear");
        await page.waitForSelector(".atwho-view li img.reaction-inline", { visible: true, timeout: 5000 });
        await page.screenshot({ path: path.join(OUT, "shots", "complete.png") });
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => /^wow :heart:\s*$/.test(document.querySelector("#postlist textarea").value), { timeout: 3000 });
    },
    "user /pm.php 1440": async (page) => {
        await page.click("#inbox");
        await page.waitForSelector("#getto", { timeout: 8000 });
        await page.click("#getto .getconv");
        await page.waitForSelector("#conversation div[id^=pm]", { timeout: 8000 });
        await page.click("#form");
        await page.waitForSelector("#content #convfrm textarea", { timeout: 8000 });
    },
    "user /preferences.php 1440": async (page) => {
        // every tab loads a form into #content
        for (const tab of ["account", "profile", "guests", "projects", "language", "applications", "delete", "themes"]) {
            await page.click("#prefbar #" + tab);
            await page.waitForNetworkIdle({ idleTime: 300, timeout: 8000 });
            if (!(await page.$("#content form, #content button, #content a.button"))) {
                throw new Error(`tab ${tab} loaded no form or action`);
            }
            if (tab === "projects") {
                await page.click("#content .manageproject");
                await page.waitForSelector("#content #edprojform", { timeout: 8000 });
            }
        }
    }
};

async function checkPage(browser, role, pagePath, width) {
    const page = await browser.newPage();
    const name = `${role} ${pagePath} ${width}`;
    watch(page, () => name);
    await page.setViewport({ width, height: width > 800 ? 900 : 780, deviceScaleFactor: 1, isMobile: width <= 800, hasTouch: width <= 800 });
    const res = await page.goto(BASE + pagePath, { waitUntil: "networkidle0", timeout: 30000 });
    if (!res || res.status() !== 200) {
        problems.push(`${name}: status ${res ? res.status() : "none"} (redirected to ${page.url()})`);
    } else if (width === WIDTHS[0]) {
        fs.writeFileSync(path.join(OUT, "html", `${role}-${slug(pagePath)}.html`), await res.text());
    }
    const action = INTERACTIONS[name];
    if (action) {
        try {
            await action(page);
        } catch (e) {
            problems.push(`${name}: interaction failed: ${e.message}`);
        }
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) {
        problems.push(`${name}: horizontal overflow of ${overflow}px`);
    }
    await page.screenshot({ path: path.join(OUT, "shots", `${role}-${slug(pagePath)}-${width}.png`), fullPage: true });
    await page.close();
}

const browser = await puppeteer.launch({ executablePath: chromePath(), args: chromeFlags() });
try {
    for (const role of ["guest", "user"]) {
        const context = await browser.createBrowserContext();
        if (role === "user") {
            const p = await context.newPage();
            watch(p, () => "login");
            await login(p);
            await p.close();
        }
        for (const pagePath of PAGES[role]) {
            for (const width of WIDTHS) {
                await checkPage(context, role, pagePath, width);
            }
        }
        await context.close();
    }
} finally {
    await browser.close();
}

const pages = PAGES.guest.length + PAGES.user.length;
if (problems.length) {
    console.error(`render: ${problems.length} problem(s) on ${pages} pages:`);
    for (const p of problems) {
        console.error("  - " + p);
    }
    process.exit(1);
}
console.log(`render: ${pages} pages x ${WIDTHS.length} widths OK, ${savedFragments.size} AJAX fragments saved`);
