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

// The new posts and comments (N.feed): what is taken away from the page is new for it. The stream
// is not in the stack: its events are made up.
async function liveFeed(page) {
    const ids = () => page.$$eval("#postlist > div[data-hpid]", (l) => l.map((p) => p.id));
    const take = (n) => page.evaluate((n) => [...document.querySelectorAll("#postlist > div[data-hpid]")].slice(0, n).forEach((p) => p.remove()), n);
    const event = (e) => page.evaluate((e) => window.N.feed.event(e), e);
    const same = async (before, what) => {
        const now = await ids();
        if (now.join() !== before.join()) {
            throw new Error(`${what}: posts ${now}, expected ${before}`);
        }
    };
    await page.waitForSelector("#postlist > div[data-hpid]", { timeout: 8000 });
    const before = await ids();

    // at the top of the page they are shown at once
    await take(2);
    await event({ what: "post", kind: "user", hpid: 1 });
    await page.waitForFunction((n) => document.querySelectorAll("#postlist > div[data-hpid]").length === n, { timeout: 8000 }, before.length);
    await same(before, "at the top");

    // further down a button says it
    await take(1);
    await page.evaluate(() => window.scrollTo(0, 400));
    await event({ what: "post", kind: "user", hpid: 1 });
    await page.waitForSelector(".feed-new button", { visible: true, timeout: 8000 });
    await same(before.slice(1), "further down");
    await page.screenshot({ path: path.join(OUT, "shots", "new-posts.png") });
    await page.click(".feed-new button");
    await page.waitForFunction(() => window.scrollY === 0 && !document.querySelector(".feed-new"), { timeout: 5000 });
    await same(before, "after the button");
}

// A post that is edited gets its text again, and one that is deleted goes away; a board shows only
// its own new posts
async function liveBoard(page, board) {
    const ids = () => page.$$eval("#postlist > div[data-hpid]", (l) => l.map((p) => p.id));
    const event = (e) => page.evaluate((e) => window.N.feed.event(e), e);
    await page.waitForSelector("#postlist > div[data-hpid]", { timeout: 8000 });
    await page.waitForNetworkIdle({ idleTime: 300, timeout: 8000 });
    const before = await ids();
    const [first, text] = await page.$eval("#postlist > div[data-hpid]", (p) => {
        const text = p.querySelector(".nerdz_message, .news").textContent.trim();
        p.querySelector(".nerdz_message, .news").textContent = "the old text";
        return [Number(p.dataset.hpid), text];
    });
    await event({ what: "post_edit", ...board, hpid: first });
    await page.waitForFunction((t) => document.querySelector("#postlist .nerdz_message, #postlist .news").textContent.trim().slice(0, 20) === t, { timeout: 8000 }, text.slice(0, 20));
    if ((await ids()).join() !== before.join()) {
        throw new Error(`edited: posts ${await ids()}, expected ${before}`);
    }
    // deleted: the page is not asked for it, so it comes back with the next new post
    await event({ what: "post_delete", ...board, hpid: first });
    await page.waitForFunction((id) => !document.getElementById(id), { timeout: 3000 }, before[0]);
    await event({ what: "post", kind: board.kind, board: board.board + 1, hpid: 1 });
    await page.waitForNetworkIdle({ idleTime: 600, timeout: 8000 });
    if ((await ids()).join() !== before.slice(1).join()) {
        throw new Error("a post of another board was looked for");
    }
    await event({ what: "post", ...board, hpid: first });
    await page.waitForFunction((n) => document.querySelectorAll("#postlist > div[data-hpid]").length === n, { timeout: 8000 }, before.length);
    if ((await ids()).join() !== before.join()) {
        throw new Error(`new on the board: posts ${await ids()}, expected ${before}`);
    }
}

// the same for the comments of a post, while the user writes one
async function liveComments(page) {
    const ids = () => page.$$eval("#postlist .singlecomment", (l) => l.map((c) => c.dataset.hcid));
    const before = await ids();
    await page.type("#postlist .frmcomment textarea", "half a comment");
    const [post] = await page.$$eval("#postlist div[data-hpid][data-type]", (l) => l.map((p) => ({ kind: p.dataset.type === "project" ? "project" : "user", hpid: Number(p.dataset.hpid) })));
    await page.evaluate((e) => {
        [...document.querySelectorAll("#postlist .singlecomment")].pop().remove();
        // another post: nothing to do
        window.N.feed.event({ what: "comment", kind: e.kind, hpid: e.hpid + 1000, hcid: 1 });
        window.N.feed.event({ what: "comment", kind: e.kind, hpid: e.hpid, hcid: 1 });
    }, post);
    await page.waitForFunction((n) => document.querySelectorAll("#postlist .singlecomment").length === n, { timeout: 8000 }, before.length);
    // twice changes nothing
    await page.evaluate((e) => window.N.feed.event({ what: "comment", kind: e.kind, hpid: e.hpid, hcid: 1 }), post);
    await page.waitForNetworkIdle({ idleTime: 600, timeout: 8000 });
    const now = await ids();
    if (now.join() !== before.join()) {
        throw new Error(`live comments: ${now}, expected ${before}`);
    }
    // an older one that changed is asked for alone
    await page.evaluate((e) => {
        const old = document.querySelector("#postlist .singlecomment");
        old.querySelector(".nerdz_comments").textContent = "the old text";
        window.N.feed.event({ what: "comment", kind: e.kind, hpid: e.hpid, hcid: Number(old.dataset.hcid) });
    }, post);
    await page.waitForFunction(() => !/the old text/.test(document.querySelector("#postlist .singlecomment").textContent), { timeout: 8000 });
    // deleted: it goes away
    await page.evaluate((e) => window.N.feed.event({ what: "comment_delete", kind: e.kind, hpid: e.hpid, hcid: e.hcid }), { ...post, hcid: Number(before[0]) });
    await page.waitForFunction((id) => !document.querySelector(`#postlist .singlecomment[data-hcid="${id}"]`), { timeout: 3000 }, before[0]);
    await page.waitForNetworkIdle({ idleTime: 600, timeout: 8000 });
    const state = await page.evaluate(() => [document.querySelector("#postlist .frmcomment textarea").value, document.activeElement.name]);
    if (state.join() !== "half a comment,message") {
        throw new Error(`live comments: the comment being written became ${state}`);
    }
    await page.$eval("#postlist .frmcomment textarea", (t) => { t.value = ""; });
}

// The pictures of the followed users load when they are on screen: who goes online moves to the top
// of the list, without a scroll, and gets theirs too
async function presencePictures(page) {
    // the last one is far below
    const style = await page.evaluateOnNewDocument(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(".presence-list > li:last-child { margin-top: 6000px !important; }");
        document.adoptedStyleSheets = [sheet];
    });
    // a picture the browser has is shown at once, on screen or not
    await page.setCacheEnabled(false);
    await page.reload({ waitUntil: "networkidle0", timeout: 30000 });
    const loaded = (id) => page.$eval(`.presence-list > li[data-id="${id}"] img`, (img) => img.complete && img.naturalWidth > 0);
    const last = await page.$eval(".presence-list > li:last-child", (li) => Number(li.dataset.id));
    if (await loaded(last)) {
        throw new Error("the picture of a followed user far below is loaded at once");
    }
    await page.evaluate((id) => window.N.presence.update([{ id, devices: ["mobile"] }]), last);
    if (await page.$eval(".presence-list > li", (li) => Number(li.dataset.id)) !== last) {
        throw new Error("who goes online is not the first of the list");
    }
    for (let i = 0; i < 30 && !await loaded(last); i++) {
        await new Promise((r) => setTimeout(r, 100));
    }
    await page.setCacheEnabled(true);
    await page.removeScriptToEvaluateOnNewDocument(style.identifier);
    if (!await loaded(last)) {
        throw new Error("who goes online has no picture");
    }
    await page.reload({ waitUntil: "networkidle0", timeout: 30000 });
}

// A bug opens the form of a new issue on GitHub, filled in with the post, in a tab of its own; the
// tab is made up, GitHub is not asked
async function openIssue(page) {
    const text = "The **search** & the #tags don't work";
    await page.evaluate(() => {
        window.open = () => (window.issueTab = { opener: window, location: {}, close() { this.closed = true; } });
    });
    const send = async () => {
        await page.click("#stdfrm input[type=submit]");
        await page.waitForFunction(() => window.issueTab.closed || window.issueTab.location.href, { timeout: 8000 });
        return page.evaluate(() => [window.issueTab.closed, window.issueTab.opener === null, window.issueTab.location.href]);
    };
    await page.click("#sendissue");
    // a post the site refuses (made up: the site logs the real ones) leaves no tab
    await page.evaluate(() => {
        const project = window.N.json.project;
        const newPost = project.newPost;
        project.newPost = (post, done) => {
            project.newPost = newPost;
            done({ status: "error", message: "refused" });
        };
    });
    const [closed] = await send();
    if (!closed) {
        throw new Error("a refused post leaves the tab open");
    }
    await page.type("#frmtxt", text);
    const [, alone, href] = await send();
    const url = new URL(href);
    const post = new RegExp(`^${BASE.replaceAll(".", "\\.")}/issue:\\d+$`);
    const [link, ...body] = url.searchParams.get("body").split("\n\n");
    if (!alone || url.origin + url.pathname !== "https://github.com/nerdzeu/nerdz.eu/issues/new" ||
        url.searchParams.get("title") !== text.replaceAll("*", "") || body.join("\n\n") !== text || !post.test(link)) {
        throw new Error(`the issue: ${href}`);
    }
}

// Interactions: each returns an error string, or nothing when it works.
const INTERACTIONS = {
    "user /home.php 1440": async (page) => {
        await presencePictures(page);
        await liveFeed(page);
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
        await liveComments(page);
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
    "user /tester. 1440": (page) => liveBoard(page, { kind: "user", board: 1 }),
    "user /compilers: 1440": (page) => liveBoard(page, { kind: "project", board: 1 }),
    "user /issue: 1440": openIssue,
    "user /pm.php 1440": async (page) => {
        await page.click("#inbox");
        await page.waitForSelector("#getto", { timeout: 8000 });
        await page.click("#getto .getconv");
        await page.waitForSelector("#conversation div[id^=pm]", { timeout: 8000 });
        // a notification opens the conversation with its user, not the first of the list
        const user = await page.$$eval("#getto .getconv", (links) => links.at(-1).textContent.trim());
        await page.goto(new URL("/pm.php?with=" + encodeURIComponent(user), page.url()).href);
        await page.waitForSelector("#conversation div[id^=pm]", { timeout: 8000 });
        const to = await page.$eval("#conversation #to", (e) => e.value);
        if (to !== user) {
            throw new Error(`/pm.php?with=${user} opened the conversation with ${to}`);
        }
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
            if (tab === "applications") {
                // the secret can't be shown, only made again
                await page.click("#content .manage");
                await page.waitForSelector("#content #newsecret", { timeout: 8000 });
                page.once("dialog", (d) => d.accept());
                await page.click("#newsecret");
                await page.waitForFunction(() => /^[0-9a-f]{64}$/.test(document.querySelector("#newsecret-res code")?.textContent), { timeout: 8000 });
                // in the public list only while its owner wants it
                for (const listed of [true, false]) {
                    await page.click("#edappform input[name=listed]");
                    await page.click("#edappform [type=submit]");
                    await page.waitForFunction(() => document.querySelector("#edappform #res").textContent === "OK", { timeout: 8000 });
                    const names = await page.evaluate(async () => {
                        document.querySelector("#edappform #res").textContent = "";
                        const html = await (await fetch("/applications.php")).text();
                        return [...new DOMParser().parseFromString(html, "text/html").querySelectorAll(".apps-list li b")].map((b) => b.textContent);
                    });
                    if (names.join() !== (listed ? "NERDZ,bridge,robot" : "NERDZ,bridge")) {
                        throw new Error(`listed ${listed}, the public list has: ${names}`);
                    }
                }
                // the badge: only of the official ones, in the list and where they are authorized
                const badges = await page.evaluate(async () => {
                    const authorize = "/oauth2/authorize.php?response_type=code&scope=profile:read&redirect_uri=https%3A%2F%2Fexample.com%2F";
                    const names = [];
                    for (const url of ["/applications.php", `${authorize}cb&client_id=1`, `${authorize}cb3&client_id=3`]) {
                        const doc = new DOMParser().parseFromString(await (await fetch(url)).text(), "text/html");
                        const apps = [...doc.querySelectorAll(".apps-list li, #main h1")];
                        names.push(apps.filter((a) => a.querySelector(".official")?.textContent.trim()).length + "/" + apps.length);
                    }
                    return names.join();
                });
                if (badges !== "1/2,0/1,1/1") {
                    throw new Error(`official applications in the list, of robot, of NERDZ: ${badges}`);
                }
                // deleted once its owner writes its name; an official one can't be
                const manage = async (id) => {
                    await page.click("#prefbar #applications");
                    await page.waitForSelector(`#content .manage[data-id="${id}"]`, { timeout: 8000 });
                    await page.click(`#content .manage[data-id="${id}"]`);
                    await page.waitForSelector("#content #edappform", { timeout: 8000 });
                };
                await manage(3);
                const refused = await page.evaluate(async () => {
                    const body = new URLSearchParams({ id: "3", tok: document.querySelector("#edappform input[name=tok]").value, confirm: "NERDZ" });
                    return (await (await fetch("/pages/preferences/applications.html.html.json.php?action=delete", { method: "POST", body })).json()).status;
                });
                if (refused !== "error" || (await page.$("#delappform"))) {
                    throw new Error("an official application can be deleted");
                }
                await manage(1);
                await page.type("#delappform input[name=confirm]", "Robot");
                await page.click("#delappform [type=submit]");
                await page.waitForFunction(() => document.querySelector("#res2").textContent.includes(": "), { timeout: 8000 });
                await page.screenshot({ path: path.join(OUT, "shots", "user-application-delete.png"), fullPage: true });
                await page.$eval("#delappform input[name=confirm]", (i) => { i.value = "robot"; });
                await page.click("#delappform [type=submit]");
                await page.waitForFunction(() => document.querySelector("#content .manage[data-id='3']") && !document.querySelector("#content .manage[data-id='1']"), { timeout: 8000 });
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
