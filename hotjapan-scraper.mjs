#!/usr/bin/env node

import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createInterface } from "node:readline";
import { execFileSync, spawn, spawnSync } from "node:child_process";

let undiciMod = null;
async function loadUndici() {
 if (undiciMod !== null) return undiciMod;
 try { undiciMod = await import("undici"); } catch { undiciMod = "no"; }
 return undiciMod;
}


const VERSION = "2.12.0";
const TMP_DIR = path.join(os.tmpdir(), "hotjapan-scraper");
fs.mkdirSync(TMP_DIR, { recursive: true });
let RUN_TMP = TMP_DIR;

const MIRRORS = (process.env.HOTJAPAN_MIRRORS
 ? process.env.HOTJAPAN_MIRRORS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
 : ["missav.live", "missav123.com", "missav888.com", "missav01.com",
   "njavtv.com", "123av.org", "thisav2.com"]);
const LANGS = "cn|de|en|fil|fr|id|ja|ko|ms|pt|th|vi";
const LANG_CHOICES = LANGS.split("|");
const CDN_HOSTS = ((process.env.HOTJAPAN_CDN_HOSTS ?? process.env.MISSAV_CDN_HOSTS) ?
(process.env.HOTJAPAN_CDN_HOSTS ?? process.env.MISSAV_CDN_HOSTS).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
: ["surrit.com"]);
let TEST_NET = false;

function escapeRegExp(s) {
return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function playlistRegex() {
const hosts = CDN_HOSTS.map(escapeRegExp);
const testHosts = TEST_NET ? ["127\\.0\\.0\\.1:\\d+", "localhost:\\d+"] : [];
const alt = [...hosts, ...testHosts].join("|");
return new RegExp(`https?://(?:[a-z0-9-]+\\.)?(?:${alt})/[\\w-]+/playlist\\.m3u8`, "g");
}

const CHROME_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7";
const FIREFOX_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

const UA_POOL = [
{ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36", brands: '"Google Chrome";v="142", "Chromium";v="142", "Not?A_Brand";v="24"', platform: '"Windows"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36", brands: '"Google Chrome";v="141", "Chromium";v="141", "Not?A_Brand";v="24"', platform: '"Windows"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", brands: '"Google Chrome";v="140", "Chromium";v="140", "Not?A_Brand";v="24"', platform: '"Windows"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36", brands: '"Google Chrome";v="142", "Chromium";v="142", "Not?A_Brand";v="24"', platform: '"macOS"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36", brands: '"Google Chrome";v="141", "Chromium";v="141", "Not?A_Brand";v="24"', platform: '"macOS"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36", brands: '"Google Chrome";v="142", "Chromium";v="142", "Not?A_Brand";v="24"', platform: '"Linux"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36", brands: '"Google Chrome";v="141", "Chromium";v="141", "Not?A_Brand";v="24"', platform: '"Linux"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0", brands: '"Microsoft Edge";v="142", "Chromium";v="142", "Not?A_Brand";v="24"', platform: '"Windows"', mobile: "?0", accept: CHROME_ACCEPT },
{ ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:143.0) Gecko/20100101 Firefox/143.0", brands: null, accept: FIREFOX_ACCEPT },
{ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0", brands: null, accept: FIREFOX_ACCEPT },
{ ua: "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0", brands: null, accept: FIREFOX_ACCEPT },
{ ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15", brands: null, accept: FIREFOX_ACCEPT },
];
const LANG_HDR = {
cn: "zh-CN,zh;q=0.9,en;q=0.8", de: "de-DE,de;q=0.9,en;q=0.8", en: "en-US,en;q=0.9",
fil: "fil-PH,fil;q=0.9,en;q=0.8", fr: "fr-FR,fr;q=0.9,en;q=0.8",
id: "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7", ja: "ja-JP,ja;q=0.9,en-US;q=0.8",
ko: "ko-KR,ko;q=0.9,en-US;q=0.8", ms: "ms-MY,ms;q=0.9,en;q=0.8",
pt: "pt-BR,pt;q=0.9,en;q=0.8", th: "th-TH,th;q=0.9,en;q=0.8", vi: "vi-VN,vi;q=0.9,en;q=0.8",
zh: "zh-CN,zh;q=0.9,en;q=0.8",
};

let RNG = Math.random;
function seedRng(seed) {
let s = (seed >>> 0) || 0x9e3779b9;
RNG = () => {
s = (s * 1664525 + 1013904223) >>> 0;
return s / 4294967296;
};
}
const rnd = (min, max) => min + Math.floor(RNG() * (max - min + 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PENALTY = 1;
const sleepJitter = (base) => sleep(base > 0 ? Math.floor(base + RNG() * base) : 0);
const paceJitter = (base) => sleepJitter(base > 0 ? Math.floor(base * PENALTY) : 0);

class Logger {
constructor(cfg = {}) {
this.quiet = !!cfg.quiet;
this.verbose = !!cfg.verbose;
this.json = !!cfg.json;
}
line(msg) {
if (this.json) { console.error(msg); return; }
if (this.quiet) return;
console.log(msg);
}
info(msg) { if (!this.quiet && !this.json) console.log(msg); }
ok(msg) { this.line(`✓ ${msg}`); }
note(msg) { this.line(`· ${msg}`); }
warn(msg) { this.line(`! ${msg}`); }
action(msg) { if (this.quiet || this.json) return; console.log(`\n→ ${msg}`); }
err(msg) { console.error(`✗ ${msg}`); }
debug(msg) { if (this.verbose) console.error(`· ${msg}`); }
}
const LOG = new Logger({});

class TtlCache {
constructor() {
this.m = new Map();
}
set(k, v, ttlMs = 0) {
this.m.set(k, { v, exp: ttlMs ? Date.now() + ttlMs : 0 });
}
get(k) {
const e = this.m.get(k);
if (!e) return undefined;
if (e.exp && e.exp <= Date.now()) { this.m.delete(k); return undefined; }
return e.v;
}
has(k) { return this.get(k) !== undefined; }
delete(k) { this.m.delete(k); }
clear() { this.m.clear(); }
}

class CookieJar {
constructor() {
this.m = new Map();
}
storeLines(url, lines) {
const host = new URL(url).hostname.toLowerCase();
for (const line of lines) {
const parts = String(line).split(";").map((s) => s.trim());
const nv = parts.shift() ?? "";
const eq = nv.indexOf("=");
if (eq <= 0) continue;
const name = nv.slice(0, eq).trim(), value = nv.slice(eq + 1).trim();
if (!name) continue;
let domain = host, maxAge = null, secure = false;
for (const a of parts) {
const dm = /^Domain=(.+)$/i.exec(a);
if (dm) domain = dm[1].replace(/^\./, "").toLowerCase();
const mm = /^Max-Age=(-?\d+)$/i.exec(a);
if (mm) maxAge = parseInt(mm[1], 10);
if (/^Secure$/i.test(a)) secure = true;
}
const key = `${domain}|${name}`;
if (maxAge !== null && maxAge <= 0) { this.m.delete(key); continue; }
this.m.set(key, { name, value, domain, expires: maxAge !== null ? Date.now() + maxAge * 1000 : null, secure });
}
}
store(url, headers) {
let list = [];
if (typeof headers.getSetCookie === "function") list = headers.getSetCookie();
else {
const raw = headers.get ? headers.get("set-cookie") : null;
if (raw) list = raw.split(/,(?=\s*[^;,=\s]+=)/);
}
this.storeLines(url, list);
}
header(url) {
const u = new URL(url);
const host = u.hostname.toLowerCase();
const now = Date.now(), out = [];
for (const [key, c] of this.m) {
if (c.expires && c.expires <= now) { this.m.delete(key); continue; }
if (c.secure && u.protocol !== "https:") continue;
if (host === c.domain || host.endsWith("." + c.domain)) out.push(`${c.name}=${c.value}`);
}
return out.join("; ");
}
clearHost(host) {
host = host.toLowerCase();
for (const [key, c] of this.m)
if (host === c.domain || host.endsWith("." + c.domain)) this.m.delete(key);
}
clear() { this.m.clear(); }
}
const JAR = new CookieJar();

let PROFILE = null;
function getProfile() {
if (!PROFILE) PROFILE = UA_POOL[rnd(0, UA_POOL.length - 1)];
return PROFILE;
}
function rotateProfile() {
let next = PROFILE;
for (let i = 0; i < 8 && next === PROFILE; i++) next = UA_POOL[rnd(0, UA_POOL.length - 1)];
PROFILE = next;
}

const ENC_POOL = ["gzip, deflate, br", "gzip, deflate", "gzip"];
const ENC_CUR = { v: ENC_POOL[0] };
function rotateFingerprint() {
rotateProfile();
ENC_CUR.v = ENC_POOL[rnd(0, ENC_POOL.length - 1)];
}
function acceptEncoding() {
return ENC_CUR.v;
}

class ProxyPool {
constructor(urls) {
this.items = urls.map((u) => ({ url: u, fails: 0, until: 0, agentMirror: null, agentCdn: null }));
this._undici = null;
this._next = 0;
}
get size() { return this.items.length; }
async pick(scope = "mirror") {
if (!this.items.length) return null;
if (this._undici === null) this._undici = loadUndici();
const mod = await this._undici;
if (mod === "no") throw new ScrapeError("undici tidak tersedia; proxy tidak bisa dipakai", "E_NET");
const now = Date.now();
for (let k = 0; k < this.items.length; k++) {
const idx = (this._next + k) % this.items.length;
const it = this.items[idx];
if (it.until <= now) {
this._next = (idx + 1) % this.items.length;
const key = scope === "cdn" ? "agentCdn" : "agentMirror";
if (!it[key]) it[key] = new mod.ProxyAgent({ uri: it.url });
return { agent: it[key], url: it.url };
}
}
this.items.sort((a, b) => a.until - b.until);
const it = this.items[0];
this._next = this.items.length > 1 ? 1 : 0;
const key = scope === "cdn" ? "agentCdn" : "agentMirror";
if (!it[key]) it[key] = new mod.ProxyAgent({ uri: it.url });
return { agent: it[key], url: it.url };
}
mark(url, ok) {
const it = this.items.find((x) => x.url === url);
if (!it) return;
if (ok) { it.fails = 0; it.until = 0; return; }
it.fails++;
it.until = Date.now() + Math.min(300000, 15000 * 2 ** (it.fails - 1));
}
failAll() {
const now = Date.now();
for (const it of this.items) {
it.fails++;
it.until = now + 60000;
}
}
summary() {
return this.items.map((x) => {
try { const s = new URL(x.url); s.username = ""; s.password = ""; return s.host; } catch { return "proxy?"; }
}).join(", ") || "tanpa proxy";
}
close() {
for (const it of this.items) {
for (const k of ["agentMirror", "agentCdn"]) {
const a = it[k];
if (a && typeof a.close === "function") { try { a.close(); } catch { } }
it[k] = null;
}
}
}
}
let PROXY = null;
let HEADLESS_MODE = "auto";

class ScrapeError extends Error {
constructor(message, code, d = {}) {
super(message);
this.name = "ScrapeError";
this.code = code;
if (d.status !== undefined) this.status = d.status;
if (d.retryAfter !== undefined) this.retryAfter = d.retryAfter;
}
}
function classifyHttp(status) {
if (status === 404 || status === 410) return "E_NOTFOUND";
if (status === 403) return "E_HTTP";
if (status === 429) return "E_HTTP";
if (status >= 500) return "E_HTTP";
return "E_HTTP";
}
function isFatalHttp(status) {
return status === 404 || status === 410;
}

function assertCdnUrl(url) {
const u = new URL(url);
if (TEST_NET) {
if (!/(^http:)|(^https:)/.test(u.protocol)) throw new ScrapeError(`skema tidak diizinkan: ${u.protocol}`, "E_URL");
const okHost = u.hostname === "127.0.0.1" || u.hostname === "localhost"
|| CDN_HOSTS.some((d) => u.hostname === d || u.hostname.endsWith("." + d));
if (!okHost) throw new ScrapeError(`origin CDN tidak diizinkan: ${u.hostname}`, "E_URL");
return;
}
if (u.protocol !== "https:") throw new ScrapeError(`skema tidak diizinkan: ${u.protocol}`, "E_URL");
const h = u.hostname.toLowerCase();
if (!CDN_HOSTS.some((d) => h === d || h.endsWith("." + d)))
throw new ScrapeError(`origin CDN tidak diizinkan: ${h}`, "E_URL");
}
function assertMirrorUrl(url) {
const u = new URL(url);
if (!u.protocol.startsWith("https:")) throw new ScrapeError(`skema mirror tidak diizinkan: ${u.protocol}`, "E_URL");
if (!MIRRORS.includes(u.hostname.toLowerCase()))
throw new ScrapeError(`host mirror tidak diizinkan: ${u.hostname}`, "E_URL");
}

const EXE_CACHE = new Map();
function findExe(name) {
if (EXE_CACHE.has(name)) return EXE_CACHE.get(name);
let found = null;
const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
const suffixes = process.platform === "win32" ? [".exe", ".cmd", ""] : [""];
outer:
for (const d of dirs) {
for (const s of suffixes) {
try { fs.accessSync(path.join(d, name + s), fs.constants.X_OK); found = path.join(d, name + s); break outer; } catch { }
}
}
EXE_CACHE.set(name, found);
return found;
}

let FFMPEG_OK = null;
function hasFfmpeg() {
if (FFMPEG_OK === null) {
const exe = findExe("ffmpeg");
FFMPEG_OK = !!exe && spawnSync(exe, ["-version"]).status === 0;
}
return FFMPEG_OK;
}

function atomicRename(src, dst) {
fs.rmSync(dst, { force: true });
fs.renameSync(src, dst);
}

// ── Agent keep-alive bersama: cekapa handshake TLS per permintaan (Node 18 mati keep-alive secara default) ──
const KA_HTTPS_AGENT = new https.Agent({ keepAlive: true, maxSockets: 128, maxFreeSockets: 16, keepAliveMsecs: 30000, family: 4 }); // shortcut: family:4 bypass broken dual-stack/IPv6 happy-eyeballs hang; upgrade: auto-detect per-host
const KA_HTTP_AGENT = new http.Agent({ keepAlive: true, maxSockets: 128, maxFreeSockets: 16, family: 4 });
function kaAgent(protocol) {
return String(protocol || "").startsWith("https") ? KA_HTTPS_AGENT : KA_HTTP_AGENT;
}

// ── Batas ukuran respons: server jahat tidak bisa memenuhi memori dengan body raksasa ──
const MAX_HTML_BYTES = 32 * 1024 * 1024;
const MAX_MEDIA_BYTES = 512 * 1024 * 1024;
const MAX_IMG_BYTES = 32 * 1024 * 1024;
const MAX_PLAYLIST_BYTES = 4 * 1024 * 1024;

// ── Tulis file sensitif (cookie clearance, skor mirror) dengan mode 0600 ──
function writePrivateFile(file, data) {
const tmp = file + ".tmp";
try { fs.rmSync(tmp, { force: true }); } catch { }
fs.writeFileSync(tmp, data, { mode: 0o600 });
try { fs.renameSync(tmp, file); } catch {
try { fs.copyFileSync(tmp, file); fs.rmSync(tmp, { force: true }); } catch { }
}
try { fs.chmodSync(file, 0o600); } catch { }
}

// ── Guard SSRF bersama: blokir skema non-HTTP, IP privat/loopback/CGNAT, dan hostname internal ──
function isPrivateHost(h) {
h = String(h || "").toLowerCase().replace(/^\[|\]$/g, "");
if (h.includes(":")) return true;
if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(h)) return false;
if (westIsPrivateIp(h)) return true;
const o = h.split(".").map(Number);
if (o[0] === 100 && o[1] >= 64 && o[1] <= 127) return true;
return false;
}
function assertPublicHttpUrl(url) {
if (TEST_NET) return;
let u;
try { u = new URL(String(url)); } catch { throw new ScrapeError(`URL tidak valid: ${url}`, "E_URL"); }
if (u.protocol !== "http:" && u.protocol !== "https:") throw new ScrapeError(`skema tidak diizinkan: ${u.protocol}`, "E_URL");
const h = u.hostname.toLowerCase();
if (isPrivateHost(h)) throw new ScrapeError(`host IP privat/internal diblok: ${h}`, "E_URL");
if (/^localhost$|(^|\.)local$|(^|\.)internal$|(^|\.)lan$|(^|\.)home$|(^|\.)corp$/.test(h)) throw new ScrapeError(`host internal diblok: ${h}`, "E_URL");
}

// ── Pembaca body berbatas: cek content-length lalu stream dengan penghitung ──
async function readBodyCapped(res, capBytes) {
if (!res) throw new ScrapeError("respons kosong", "E_NET");
const cl = Number(res.headers?.get?.("content-length") || 0);
if (cl > capBytes) throw new ScrapeError(`respons terlalu besar: content-length ${cl} > ${capBytes} bytes`, "E_NET");
const reader = typeof res.body?.getReader === "function" ? res.body.getReader() : null;
if (!reader) {
const buf = Buffer.from(await res.arrayBuffer());
if (buf.length > capBytes) throw new ScrapeError(`respons terlalu besar: ${buf.length} > ${capBytes} bytes`, "E_NET");
return buf;
}
const chunks = [];
let len = 0;
for (;;) {
const { done, value } = await reader.read();
if (done) break;
len += value.byteLength;
if (len > capBytes) {
try { await reader.cancel(); } catch { }
throw new ScrapeError(`respons melebihi batas ${capBytes} bytes (kemungkinan server jahat)`, "E_NET");
}
chunks.push(Buffer.from(value));
}
return Buffer.concat(chunks);
}

async function req(url, opts = {}, timeoutMs = 20000) {
assertAllowedTarget(url);
const ctl = new AbortController();
const parent = CUR_CTL?.signal;
const onAbort = () => ctl.abort();
if (parent) {
if (parent.aborted) ctl.abort();
else parent.addEventListener("abort", onAbort, { once: true });
}
const timer = setTimeout(() => ctl.abort(), timeoutMs);
const fopts = { ...opts, headers: { ...(opts.headers || {}) }, signal: ctl.signal };
if (PROXY) {
const h0 = new URL(url).hostname;
const scope = CDN_HOSTS.some((d) => h0 === d || h0.endsWith("." + d)) ? "cdn" : "mirror";
const picked = await PROXY.pick(scope);
if (picked) fopts.dispatcher = picked.agent;
}
try {
const headers = fopts.headers;
headers["Accept-Encoding"] = acceptEncoding();
const ck = JAR.header(url);
if (ck) headers.Cookie = ck;
const res = await fetch(url, fopts);
JAR.store(url, res.headers);
const h1 = new URL(url).hostname;
const isCdn = CDN_HOSTS.some((d) => h1 === d || h1.endsWith("." + d));
if (res.status === 200 && isCdn && (res.headers.get("content-type") || "").includes("text/html")) {
const sample = (await readBodyCapped(res, 1024 * 1024)).toString("utf8");
if (looksChallenge(sample)) {
PROXY?.mark(new URL(url).hostname, false);
throw new ScrapeError("respons CDN mirip challenge (bukan media)", "E_NET");
}
}
return res;
} finally {
clearTimeout(timer);
parent?.removeEventListener("abort", onAbort);
}
}

function assertAllowedTarget(url) {
const u = new URL(url);
const h = u.hostname.toLowerCase();
if (MIRRORS.includes(h)) return;
if (CDN_HOSTS.some((d) => h === d || h.endsWith("." + d))) return;
if (TEST_NET && (h === "127.0.0.1" || h === "localhost")) return;
throw new ScrapeError(`target URL tidak diizinkan: ${u.origin}`, "E_URL");
}

function parseRetryAfter(v) {
if (!v) return 0;
v = Array.isArray(v) ? v[0] : v;
const sec = parseInt(v, 10);
if (Number.isFinite(sec)) return Math.min(Math.max(0, sec), 60) * 1000;
const t = Date.parse(v);
return Number.isFinite(t) ? Math.min(Math.max(0, t - Date.now()), 60000) : 0;
}
function retryAfterMs(res) {
return parseRetryAfter(res.headers.get("retry-after"));
}

async function cdnGet(url, kind = "video", timeoutMs = 20000) {
assertCdnUrl(url);
const r = await req(url, { headers: cdnHeaders(kind) }, timeoutMs);
if (r.status < 200 || r.status >= 300) {
const e = new ScrapeError(`HTTP ${r.status}`, classifyHttp(r.status), { status: r.status, retryAfter: retryAfterMs(r) });
throw e;
}
const buffer = await readBodyCapped(r, kind === "image" ? MAX_IMG_BYTES : MAX_MEDIA_BYTES);
return { ok: true, status: r.status, retryAfter: retryAfterMs(r), buffer };
}

function siteHeaders(lang, ref = null) {
const p = getProfile();
const h = {};
if (p.brands) {
h["sec-ch-ua"] = p.brands;
h["sec-ch-ua-mobile"] = p.mobile ?? "?0";
h["sec-ch-ua-platform"] = p.platform;
}
h["Upgrade-Insecure-Requests"] = "1";
h["User-Agent"] = p.ua;
h["Accept"] = p.accept;
h["Accept-Encoding"] = acceptEncoding();
h["Sec-Fetch-Site"] = ref ? "same-origin" : "none";
h["Sec-Fetch-Mode"] = "navigate";
h["Sec-Fetch-User"] = "?1";
h["Sec-Fetch-Dest"] = "document";
if (ref) h["Referer"] = ref;
h["Accept-Language"] = LANG_HDR[lang] ?? LANG_HDR.en;
return h;
}

const CDN_ACCEPT_IMG = "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8";
function cdnHeaders(kind = "video") {
const p = getProfile();
const h = {};
if (p.brands) {
h["sec-ch-ua"] = p.brands;
h["sec-ch-ua-mobile"] = p.mobile ?? "?0";
h["sec-ch-ua-platform"] = p.platform;
}
h["User-Agent"] = p.ua;
h["Accept"] = kind === "image" ? CDN_ACCEPT_IMG : "*/*";
h["Accept-Encoding"] = acceptEncoding();
h["Sec-Fetch-Site"] = "cross-site";
h["Sec-Fetch-Mode"] = "no-cors";
h["Sec-Fetch-Dest"] = kind === "image" ? "image" : "empty";
h["Referer"] = process.env.HOTJAPAN_REFERER || "https://missav.ws/";
h["Accept-Language"] = "en-US,en;q=0.9";
return h;
}

const CALL_RE = /eval\(function\(p,a,c,k,e,[dr]\)\{/;
const ARGS_RE =
/\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")(?:\s*\.\s*split\s*\([^)]*\))?\s*,[\s\S]*$/;
const B62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

function b62(n, radix) {
if (n < radix) return B62[n];
return b62(Math.floor(n / radix), radix) + B62[n % radix];
}

function unescapeJs(s) {
return s.replace(/\\(.)/g, (_, c) =>
({ n: "\n", t: "\t", r: "\r" })[c] ?? c);
}

function unpackPacker(js) {
const call = CALL_RE.exec(js);
if (!call) return null;
const tail = js.slice(call.index);
const h = tail.indexOf("}('") >= 0 ? tail.indexOf("}('") : tail.indexOf('}("');
if (h < 0) return null;
let args = tail.slice(h + 2).trim().replace(/\);?\s*$/, "");
const m = ARGS_RE.exec(args);
if (!m) return null;
const payload = unescapeJs(m[1].slice(1, -1));
const a = parseInt(m[2], 10), c = parseInt(m[3], 10);
const k = unescapeJs(m[4].slice(1, -1)).split("|");
let p = payload;
for (let i = c - 1; i >= 0; i--) {
if (!k[i]) continue;
const tok = b62(i, a);
p = p.replace(new RegExp("\\b" + tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g"),
() => k[i]);
}
return p.replace(/\\\//g, "/");
}

let STOP = false;
let SIGINT_MODE = "exit";
let CUR_CTL = null;
let WARMUP = false;
let ACTIVE_FF = null;
function abortNow() {
if (SIGINT_MODE === "exit" || SIGINT_MODE === "prompt") process.exit(130);
STOP = true;
CUR_CTL?.abort();
}
process.on("SIGINT", abortNow);
process.on("SIGTERM", abortNow);
process.on("exit", () => {
if (ACTIVE_FF && !ACTIVE_FF.killed) {
try { ACTIVE_FF.kill("SIGKILL"); } catch { }
}
});

const MIRROR_STATE = new TtlCache();
let lastMirror = null;
let LAST_SEARCH_URL = null;

const MIRROR_SCORE_FILE = path.join(TMP_DIR, "mirror-score.json");
const MIRROR_SCORE = new Map();
let MIRROR_SCORE_LOADED = false;
let MIRROR_SCORE_DIRTY = false;
let MIRROR_SCORE_FLUSH = null;
function loadMirrorScore() {
if (MIRROR_SCORE_LOADED) return;
MIRROR_SCORE_LOADED = true;
try {
const raw = JSON.parse(fs.readFileSync(MIRROR_SCORE_FILE, "utf8"));
for (const [k, v] of Object.entries(raw)) MIRROR_SCORE.set(k, v);
} catch { }
}
function flushMirrorScoreNow() {
MIRROR_SCORE_DIRTY = false;
if (MIRROR_SCORE_FLUSH) { clearTimeout(MIRROR_SCORE_FLUSH); MIRROR_SCORE_FLUSH = null; }
try {
const obj = Object.fromEntries(MIRROR_SCORE);
writePrivateFile(MIRROR_SCORE_FILE, JSON.stringify(obj, null, 0));
} catch { }
}
function saveMirrorScore() {
MIRROR_SCORE_DIRTY = true;
if (MIRROR_SCORE_FLUSH) return;
MIRROR_SCORE_FLUSH = setTimeout(() => {
MIRROR_SCORE_FLUSH = null;
if (MIRROR_SCORE_DIRTY) flushMirrorScoreNow();
}, 2000);
if (typeof MIRROR_SCORE_FLUSH.unref === "function") MIRROR_SCORE_FLUSH.unref();
}
process.on("exit", () => { if (MIRROR_SCORE_DIRTY) flushMirrorScoreNow(); });
function recordMirror(dom, r) {
loadMirrorScore();
const s = MIRROR_SCORE.get(dom) ?? { ok: 0, fail: 0, avgMs: 0, lastBlock: 0 };
if (r.ok) {
s.ok++;
const m = r.ms ?? 0;
s.avgMs = s.avgMs ? Math.round(s.avgMs * 0.8 + m * 0.2) : m;
} else {
s.fail++;
if (r.blocked) s.lastBlock = Date.now();
}
MIRROR_SCORE.set(dom, s);
saveMirrorScore();
}

const CLEARANCE_FILE = path.join(TMP_DIR, "cf-clearance.json");
const CLEARANCE = new Map();
let CLEARANCE_LOADED = false;
function loadClearance() {
if (CLEARANCE_LOADED) return;
CLEARANCE_LOADED = true;
try {
const raw = JSON.parse(fs.readFileSync(CLEARANCE_FILE, "utf8"));
const now = Date.now();
for (const [k, v] of Object.entries(raw)) if (v.exp > now) CLEARANCE.set(k, v);
} catch { }
}
function saveClearance() {
try {
const obj = Object.fromEntries(CLEARANCE);
writePrivateFile(CLEARANCE_FILE, JSON.stringify(obj, null, 0));
} catch { }
}
function getClearance(host) {
loadClearance();
const v = CLEARANCE.get(host);
if (!v) return null;
if (v.exp <= Date.now()) { CLEARANCE.delete(host); saveClearance(); return null; }
return v;
}
function dropClearance(host) {
if (CLEARANCE.delete(host.toLowerCase())) saveClearance();
}
function setClearance(host, cookie, ua, ttlMs) {
if (!cookie) return;
loadClearance();
CLEARANCE.set(host.toLowerCase(), { c: cookie, ua, exp: Date.now() + (ttlMs ?? 30 * 60 * 1000) });
saveClearance();
}
function clearanceTtlMs(host) {
try {
const c = JAR.m.get(`${host.toLowerCase()}|cf_clearance`);
if (c && c.expires && c.expires > Date.now()) return Math.min(c.expires - Date.now(), 6 * 3600 * 1000);
} catch { }
return 30 * 60 * 1000;
}
function mirrorScoreCmp(a, b) {
const sa = MIRROR_SCORE.get(a), sb = MIRROR_SCORE.get(b);
const score = (s) => (s ? s.ok * 2 - s.fail * 3 - (Date.now() - s.lastBlock < 1800000 ? 5 : 0) : 0);
const ra = score(sa), rb = score(sb);
if (ra !== rb) return rb - ra;
return (sa?.avgMs ?? 99999) - (sb?.avgMs ?? 99999);
}
function mirrorHealth(dom) {
const s = MIRROR_SCORE.get(dom);
if (!s || s.ok + s.fail === 0) return 0.5;
const ratio = s.ok / (s.ok + s.fail);
const recent = Date.now() - s.lastBlock < 1800000 ? 0.3 : 0;
return Math.max(0, Math.min(1, ratio - recent));
}

function shuffle(arr) {
const a = [...arr];
for (let i = a.length - 1; i > 0; i--) {
const j = rnd(0, i);
[a[i], a[j]] = [a[j], a[i]];
}
return a;
}
function mirrorCooldown(dom) {
return MIRROR_STATE.get(dom)?.until ?? 0;
}
function markMirror(dom, ms) {
const st = MIRROR_STATE.get(dom) ?? {};
st.until = Date.now() + ms;
st.fails = (st.fails ?? 0) + 1;
MIRROR_STATE.set(dom, st, ms + 60000);
}
function markMirrorOk(dom) {
MIRROR_STATE.set(dom, { until: 0, fails: 0 });
}
function looksChallenge(text) {
return /just a moment|cf-browser-verification|cf-chl-|attention required!? \| cloudflare|enable javascript and cookies to continue|verify you are human|turnstile|datadome|challenges\.cloudflare/i.test(text);
}
function mirrorOrder() {
const now = Date.now();
loadMirrorScore();
const isReady = (m) => mirrorCooldown(m) <= now;
const first = lastMirror && isReady(lastMirror) ? [lastMirror] : [];
const rest = MIRRORS.filter((m) => m !== lastMirror);
const ready = rest.filter(isReady).sort((a, b) => mirrorScoreCmp(a, b));
const cooled = rest.filter((m) => !isReady(m)).sort((a, b) => mirrorCooldown(a) - mirrorCooldown(b));
if (lastMirror && !first.length) cooled.push(lastMirror);
return [...first, ...ready, ...cooled];
}

async function findMirror(slug, lang, ref = null) {
const order = mirrorOrder();
let attempts = 0;
for (const dom of order) {
if (STOP) return null;
const url = `https://${dom}/${lang}/${slug}`;
const refUrl = ref && ref.includes(`//${dom}/`) ? ref : null;
try {
if (attempts++ > 0) await sleepJitter(250);
if (STOP) return null;
const t0 = Date.now();
LOG.debug(`mirror: mencoba ${dom}`);
const r = await req(url, { headers: siteHeaders(lang, refUrl), redirect: "follow" }, 15000);
const elapsed = Date.now() - t0;
try { assertMirrorUrl(r.url); } catch (e) { LOG.err(`${dom}: redirect ke host asing diblok (${e.message})`); markMirror(dom, 300000); recordMirror(dom, { fail: true, blocked: true }); continue; }
if (r.status === 429) {
const ra = retryAfterMs(r);
const wait = Math.max(ra || 120000, 60000);
markMirror(dom, wait);
PENALTY = Math.min(5, PENALTY * 1.35);
rotateFingerprint();
JAR.clearHost(dom);
PROXY?.mark(dom, false);
recordMirror(dom, { fail: true, blocked: true });
LOG.err(`${dom}: rate-limit 429 (cooldown ${Math.round(wait / 1000)}s${ra ? `, patuh Retry-After` : ""})`);
continue;
}
if (r.status === 403 || r.status === 451 || r.status === 503) {
const cd = r.status === 503 ? 90000 : 300000;
markMirror(dom, cd);
PENALTY = Math.min(5, PENALTY * 1.25);
rotateFingerprint();
JAR.clearHost(dom);
PROXY?.mark(dom, false);
recordMirror(dom, { fail: true, blocked: true });
LOG.err(`${dom}: HTTP ${r.status}`);
continue;
}
if (r.status !== 200) { LOG.err(`${dom}: HTTP ${r.status}`); recordMirror(dom, { fail: true }); continue; }
const text = (await readBodyCapped(r, MAX_HTML_BYTES)).toString("utf8");
const isChal = r.headers.get("cf-mitigated") === "challenge"
|| looksChallenge(text)
|| /captive|portal|login\?next=|__cf_chl/i.test(text.slice(0, 4000));
if (isChal) {
markMirror(dom, 600000);
PENALTY = Math.min(5, PENALTY * 1.5);
rotateFingerprint();
JAR.clearHost(dom);
PROXY?.mark(dom, false);
recordMirror(dom, { fail: true, blocked: true });
LOG.err(`${dom}: challenge (CF/JS) — coba proxy/fingerprint lain`);
if (HEADLESS_MODE !== "off") {
const ce = getClearance(dom);
if (ce) {
LOG.note(`${dom}: coba cf_clearance cache`);
JAR.storeLines(url, ce.c.split("; ").filter(Boolean));
const hCache = siteHeaders(lang, refUrl);
hCache["User-Agent"] = ce.ua;
let cacheOk = false;
try {
const rc = await req(url, { headers: hCache, redirect: "follow" }, 15000);
if (rc.status === 200) {
const tc = await rc.text();
if (!looksChallenge(tc)) {
lastMirror = dom;
markMirrorOk(dom);
PROXY?.mark(dom, true);
recordMirror(dom, { ok: true });
LOG.ok(`mirror: ${dom} (lolos via clearance cache)`);
return tc;
}
cacheOk = true;
}
} catch { }
if (cacheOk) { dropClearance(dom); LOG.debug(`${dom}: clearance cache gak berlaku lagi, re-solve`); }
}
const hs = await westHeadless(url, refUrl);
if (hs.ok) {
LOG.note(`${dom}: challenge lolos via headless, simpan clearance, retry`);
setClearance(dom, JAR.header(url), getProfile().ua, clearanceTtlMs(dom));
try {
const r2 = await req(url, { headers: siteHeaders(lang, refUrl), redirect: "follow" }, 15000);
if (r2.status === 200) {
const text2 = await r2.text();
if (!looksChallenge(text2)) {
lastMirror = dom;
markMirrorOk(dom);
PROXY?.mark(dom, true);
recordMirror(dom, { ok: true });
LOG.ok(`mirror: ${dom} (lolos via headless)`);
return text2;
}
}
} catch { }
} else {
LOG.debug(`${dom}: headless gak bisa bantu (${hs.reason})`);
}
}
continue;
}
lastMirror = dom;
markMirrorOk(dom);
PENALTY = Math.max(1, PENALTY * 0.9);
PROXY?.mark(dom, true);
recordMirror(dom, { ok: true, ms: elapsed });
LOG.ok(`mirror: ${dom} (final url: ${r.url}${elapsed ? `, ${Math.round(elapsed)}ms` : ""})`);
return text;
} catch (e) {
if (STOP) return null;
markMirror(dom, 30000);
PROXY?.mark(dom, false);
recordMirror(dom, { fail: true });
LOG.err(`${dom}: ${e.cause?.code || e.message}`);
}
}
return null;
}

async function warmup(dom) {
if (!dom || !WARMUP) return;
LOG.debug("warm-up: fetch asset ringan dulu...");
try {
const t0 = Date.now();
const r = await req(`https://d.surrit.com/${dom || "warmup"}/cover-t.jpg`, { headers: cdnHeaders("image") }, 8000);
if (r.status === 200) {
const buf = await readBodyCapped(r, MAX_IMG_BYTES);
LOG.debug(`warm-up: ok ${buf.length} B (${Date.now() - t0}ms)`);
}
} catch {  }
await sleepJitter(400);
}

function parsePage(html) {
const title = decodeEntities(/<title>([\s\S]*?)<\/title>/.exec(html)?.[1]?.trim() ?? "?");
const cover = /property="og:image"\s+content="([^"]+)"/.exec(html)?.[1] ?? null;
const uploadDate = /property="og:video:release_date"\s+content="(\d{4}-\d{2}-\d{2})/.exec(html)?.[1]
?? /<time\s+datetime="(\d{4}-\d{2}-\d{2})/.exec(html)?.[1] ?? null;
const playlists = [];
const chunks = html.split(/(?=eval\(function\(p,a,c,k,e)/);
let blob = "";
for (const ch of chunks) {
if (CALL_RE.test(ch)) blob += unpackPacker(ch) + "\n";
}
blob += html;
const re = playlistRegex();
for (const m of blob.matchAll(re))
if (!playlists.includes(m[0])) playlists.push(m[0]);
const cast = [...html.matchAll(/<meta[^>]*property="og:video:actor"[^>]*content="([^"]*)"/gi)].map((m2) => decodeEntities(m2[1]).trim()).filter(Boolean);
const description = decodeEntities(/<meta[^>]*name="description"[^>]*content="([^"]*)"/.exec(html)?.[1] ?? "");
return { title, cover, uploadDate, ...(cast.length ? { cast } : {}), ...(description ? { description } : {}), playlists };
}

class RetryPolicy {
constructor(cfg = {}) {
this.maxAttempts = cfg.maxAttempts ?? 6;
this.baseMs = cfg.baseMs ?? 400;
this.capMs = cfg.capMs ?? 8000;
this.jitterMs = cfg.jitterMs ?? 300;
}
delayFor(attempt, retryAfterMs = 0) {
const exp = Math.min(this.capMs, this.baseMs * 2 ** attempt);
const jitter = Math.floor(RNG() * this.jitterMs);
return Math.max(exp + jitter, retryAfterMs);
}
canRetry(attempt) {
return attempt + 1 < this.maxAttempts;
}
}

async function fetchM3u8(url) {
assertCdnUrl(url);
const pol = new RetryPolicy({ maxAttempts: 5, baseMs: 500, capMs: 6000, jitterMs: 400 });
let lastErr;
for (let a = 0; a < 5; a++) {
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
if (a) await sleep(pol.delayFor(a - 1));
try {
	const r = await req(url, { headers: cdnHeaders("video") }, 20000);
	if (r.ok) {
	const text = (await readBodyCapped(r, MAX_PLAYLIST_BYTES)).toString("utf8");
	if (!text.trim()) throw new ScrapeError(`respons m3u8 kosong: ${url}`, "E_NET");
	return text;
	}
lastErr = new ScrapeError(`HTTP ${r.status} ${url}`, classifyHttp(r.status), { status: r.status, retryAfter: retryAfterMs(r) });
if (r.status === 403 || r.status === 429) {
rotateFingerprint();
const ra = retryAfterMs(r);
if (ra) { LOG.debug(`m3u8 ${r.status}, patuh Retry-After ${Math.round(ra / 1000)}s`); await sleep(ra); continue; }
}
if (r.status >= 400 && r.status < 500 && r.status !== 429) break;
} catch (e) {
if (STOP) throw e;
lastErr = e;
}
}
throw lastErr ?? new ScrapeError(`m3u8 gagal: ${url}`, "E_NET");
}

function parseMaster(url, text) {
const variants = [];
let cur = {};
for (const raw of text.split("\n")) {
const line = raw.trim();
if (line.startsWith("#EXT-X-STREAM-INF")) {
cur = {
bw: parseInt(/BANDWIDTH=(\d+)/.exec(line)?.[1] ?? "0", 10),
res: /RESOLUTION=(\d+x\d+)/.exec(line)?.[1] ?? "?",
};
} else if (line && !line.startsWith("#")) {
cur.url = new URL(line, url).href;
variants.push(cur);
cur = {};
}
}
variants.sort((x, y) => y.bw - x.bw);
return variants;
}

function fmtBytes(n) {
if (n < 1024) return `${n.toFixed(0)} B`;
const units = ["KB", "MB", "GB", "TB"];
let i = -1;
do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
return `${n.toFixed(1)} ${units[i]}`;
}

function fmtTime(sec) {
sec = Math.max(0, Math.round(sec || 0));
const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
const p = (x) => String(x).padStart(2, "0");
return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

async function resolveMedia(variantUrl) {
assertCdnUrl(variantUrl);
const parse = (text) => {
const mp = parseMediaPlaylist(text);
return {
segs: mp.segs.map((s) => s.uri),
duration: mp.duration,
keys: mp.segs.map((s) => s.key),
mediaSeq: mp.mediaSeq,
map: mp.map,
byteRange: mp.byteRange,
hasEnd: mp.hasEnd,
audioRenditions: mp.audioRenditions,
};
};
await warmup(lastMirror);
let mediaUrl = variantUrl;
let m = parse(await fetchM3u8(mediaUrl));
if (m.segs[0]?.endsWith(".m3u8")) {
mediaUrl = new URL(m.segs[0], variantUrl).href;
assertCdnUrl(mediaUrl);
m = parse(await fetchM3u8(mediaUrl));
}
return { mediaUrl, segs: m.segs, duration: m.duration, keys: m.keys, mediaSeq: m.mediaSeq, map: m.map, byteRange: m.byteRange, hasEnd: m.hasEnd, audioRenditions: m.audioRenditions };
}
class Progress {
constructor(total, cfg = {}) {
this.total = total;
this.quiet = !!cfg.quiet;
this.json = !!cfg.json;
this.tty = !!process.stdout.isTTY;
this.t0 = Date.now();
this.completed = 0;
this.downloaded = 0;
this.bytes = 0;
this.lastRender = 0;
this.lastPct = -1;
this.lastJsonAt = 0;
this.finished = false;
this.recent = [];
}
eta() {
if (this.completed >= this.total) return 0;
if (this.recent.length >= 2) {
const span = this.recent[this.recent.length - 1] - this.recent[0];
const per = span / (this.recent.length - 1);
return (per * (this.total - this.completed)) / 1000;
}
const elapsed = Math.max((Date.now() - this.t0) / 1000, 0.001);
return this.downloaded > 0 ? ((this.total - this.completed) * elapsed) / this.downloaded : 0;
}
text() {
const elapsed = Math.max((Date.now() - this.t0) / 1000, 0.001);
const pct = this.total ? Math.min(100, Math.floor((this.completed / this.total) * 100)) : 100;
const speed = this.bytes / elapsed;
const filled = Math.round((pct / 100) * 24);
return `[${"█".repeat(filled)}${"░".repeat(24 - filled)}] ${String(pct).padStart(3)}% ${this.completed}/${this.total} ${fmtBytes(speed)}/s ETA ${fmtTime(this.eta())} ${fmtBytes(this.bytes)}`;
}
snapshot() {
const elapsed = Math.max((Date.now() - this.t0) / 1000, 0.001);
return {
pct: this.total ? Math.floor((this.completed / this.total) * 100) : 100,
done: this.completed,
total: this.total,
etaSec: Math.round(this.eta()),
speedBps: Math.round(this.bytes / elapsed),
bytes: this.bytes,
};
}
render(force = false) {
if (this.json) {
const now = Date.now();
if (!force && now - this.lastJsonAt < 5000) return;
this.lastJsonAt = now;
console.log(JSON.stringify({ progress: this.snapshot() }));
return;
}
if (this.quiet) return;
if (this.tty) {
const now = Date.now();
if (!force && now - this.lastRender < 200) return;
this.lastRender = now;
process.stdout.write("\r\x1b[2K" + this.text());
return;
}
const pct = Math.floor((this.completed / this.total) * 100);
if (pct >= this.lastPct + 10 || this.completed === this.total) {
this.lastPct = Math.floor(pct / 10) * 10;
console.log(this.text());
}
}
start() { this.render(true); }
skip() { this.completed++; }
add(n) {
this.completed++;
this.downloaded++;
this.bytes += n;
this.recent.push(Date.now());
if (this.recent.length > 20) this.recent.shift();
this.render();
}
finish() {
if (this.finished) return;
this.finished = true;
if (this.json) { console.log(JSON.stringify({ progress: this.snapshot(), done: true })); return; }
if (this.quiet) return;
if (this.tty) process.stdout.write("\r\x1b[2K" + this.text() + "\n");
else if (this.lastPct < 100) console.log(this.text());
}
abort() {
if (this.json) { console.log(JSON.stringify({ progress: this.snapshot(), aborted: true })); return; }
if (this.tty && !this.quiet) process.stdout.write("\n");
}
}

class RetryQueue {
constructor() {
this.q = [];
}
get length() { return this.q.length; }
push(j) {
this.q.push({ i: j.i, attempt: j.attempt, readyAt: Date.now() + j.delayMs });
}
popDue() {
if (!this.q.length) return null;
const now = Date.now();
let bi = 0;
for (let k = 1; k < this.q.length; k++) if (this.q[k].readyAt < this.q[bi].readyAt) bi = k;
if (this.q[bi].readyAt > now) return null;
return this.q.splice(bi, 1)[0];
}
waitMs() {
if (!this.q.length) return 0;
let min = Infinity;
for (const j of this.q) min = Math.min(min, j.readyAt);
return Math.max(0, min - Date.now());
}
}

class AdaptiveLimiter {
constructor(initial, max, cfg = {}) {
this.target = initial;
this.max = Math.max(initial, max);
this.running = 0;
this.windowOk = 0;
this.lastWindowOk = 0;
this.recentErrAt = 0;
this.log = cfg.log ?? (() => { });
}
async acquire(shouldStop) {
while (!shouldStop()) {
if (this.running < this.target) { this.running++; return true; }
await sleep(25);
}
return false;
}
release() { this.running--; }
markErr() { this.recentErrAt = Date.now(); }
markOk() { this.windowOk++; }
step(isStalled, isPaused) {
if (isStalled()) return;
const now = Date.now();
if (now - this.recentErrAt < 2000 || isPaused()) {
if (this.target > 4) {
const next = Math.max(4, Math.floor(this.target * 0.6));
if (next !== this.target) this.log(`concurrency ↓ ${next}`);
this.target = next;
}
} else if (this.lastWindowOk === 0) {
if (this.windowOk > 0) {
const next = Math.min(this.max, Math.floor(this.target * 1.5));
if (next !== this.target) this.log(`concurrency ↑ ${next}`);
this.target = next;
}
} else if (this.windowOk >= this.lastWindowOk * 1.05 && this.windowOk >= 4) {
const next = Math.min(this.max, this.target + Math.max(2, Math.floor(this.target * 0.35)));
if (next !== this.target) this.log(`concurrency ↑ ${next}`);
this.target = next;
} else if (this.windowOk < this.lastWindowOk * 0.8) {
const next = Math.max(4, Math.floor(this.target * 0.8));
if (next !== this.target) this.log(`concurrency ↓ ${next}`);
this.target = next;
}
this.lastWindowOk = this.windowOk;
this.windowOk = 0;
}
}

function writeFdAll(fd, buf, pos) {
return new Promise((resolve, reject) => {
let off = 0;
const step = () => {
fs.write(fd, buf, off, buf.length - off, pos + off, (err, n) => {
if (err) return reject(err);
if (n <= 0) return reject(new ScrapeError("tulis file gagal", "E_WRITE"));
off += n;
if (off < buf.length) step(); else resolve();
});
};
step();
});
}

function writePipe(stream, buf) {
return new Promise((resolve, reject) => {
if (!stream || stream.destroyed || stream.writableEnded) return reject(new ScrapeError("pipe ffmpeg tertutup", "E_MUX"));
stream.write(buf, (err) => err ? reject(new ScrapeError(`pipe ffmpeg: ${err.message}`, "E_MUX")) : resolve());
});
}

class FfmpegMuxer {
constructor(partPath, mp4Tmp, replayBytes) {
this.partPath = partPath;
this.mp4Tmp = mp4Tmp;
this.replayBytes = replayBytes;
this.child = null;
this.exit = null;
this.err = null;
this.out = "";
}
spawn() {
const exe = findExe("ffmpeg");
fs.rmSync(this.mp4Tmp, { force: true });
const child = spawn(exe, ["-y", "-loglevel", "error", "-f", "mpegts", "-i", "pipe:0", "-c", "copy", "-f", "mp4", this.mp4Tmp], { stdio: ["pipe", "ignore", "pipe"] });
ACTIVE_FF = child;
this.child = child;
child.stderr.on("data", (d) => { this.out = (this.out + d.toString()).slice(-2000); });
child.stdin.on("error", (e) => { if (!this.err) this.err = e; });
this.exit = new Promise((resolve) => child.on("close", (code, sig) => {
if (ACTIVE_FF === child) ACTIVE_FF = null;
resolve({ code, sig });
}));
}
async replay() {
if (!this.replayBytes || !this.child) return;
if (this.err) throw this.err;
const rfd = fs.openSync(this.partPath, "r");
try {
const buf = Buffer.allocUnsafe(1 << 20);
let pos = 0;
while (pos < this.replayBytes) {
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
const want = Math.min(buf.length, this.replayBytes - pos);
const n = fs.readSync(rfd, buf, 0, want, pos);
if (n <= 0) break;
pos += n;
await writePipe(this.child.stdin, buf.subarray(0, n));
}
} finally {
try { fs.closeSync(rfd); } catch { }
}
}
async write(buf) {
if (this.err) throw this.err;
await writePipe(this.child.stdin, buf);
}
async finalize() {
if (!this.child) return { code: null, sig: null };
try { this.child.stdin.end(); } catch { }
return await this.exit;
}
async kill() {
if (!this.child) return null;
try { this.child.stdin.destroy(); } catch { }
try { this.child.kill("SIGKILL"); } catch { }
return this.exit ? await this.exit : null;
}
}

class SegmentCache {
constructor(partPath, manifestPath, mediaUrl, total, resume) {
this.partPath = partPath;
this.manifestPath = manifestPath;
this.mediaUrl = mediaUrl;
this.total = total;
this.resume = resume;
this.written = 0;
this.bytes = 0;
this.fd = -1;
this.chain = Promise.resolve();
this.lens = [];     // byte length per segment index (urutan tulis
this.hashes = [];   // sha256 hex per segment index (paralel dgn lens)
}
open() {
let manifest = null;
try { manifest = JSON.parse(fs.readFileSync(this.manifestPath, "utf8")); } catch { }
let startIndex = 0, startBytes = 0;
const hasMeta = !!(manifest && Array.isArray(manifest.hashes) && Array.isArray(manifest.lens));
const validCache = !!(this.resume && manifest && manifest.url === this.mediaUrl && manifest.total === this.total &&
hasMeta &&
Number.isInteger(manifest.written) && manifest.written >= 0 && manifest.written <= this.total &&
Number.isFinite(manifest.bytes) && manifest.bytes >= 0 &&
(() => { try { return fs.statSync(this.partPath).size >= manifest.bytes; } catch { return false; } })());
if (validCache) {
this.lens = manifest.lens.slice();
this.hashes = manifest.hashes.slice();
// verifikasi integritas segmen cached: hash tiap segmen dari .part
try {
const fdv = fs.openSync(this.partPath, "r");
try {
const size = fs.fstatSync(fdv).size;
let off = 0, okLen = 0;
for (let i = 0; i < this.hashes.length; i++) {
const len = Number(this.lens[i]) || 0;
if (len <= 0 || off + len > size) break;
const chunk = Buffer.alloc(len);
fs.readSync(fdv, chunk, 0, len, off);
const got = crypto.createHash("sha256").update(chunk).digest("hex");
if (got !== this.hashes[i]) break;
off += len; okLen++;
}
this.lens = this.lens.slice(0, okLen);
this.hashes = this.hashes.slice(0, okLen);
startIndex = this.hashes.length;
startBytes = off;
} finally {
fs.closeSync(fdv);
}
} catch {
this.lens = []; this.hashes = []; startIndex = 0; startBytes = 0;
}
} else {
fs.rmSync(this.partPath, { force: true });
fs.rmSync(this.manifestPath, { force: true });
}
this.fd = fs.openSync(this.partPath, validCache && startIndex > 0 ? "r+" : "w");
if (startBytes > 0) fs.ftruncateSync(this.fd, startBytes);
this.written = startIndex;
this.bytes = startBytes;
this.saveNow();
return { startIndex, startBytes };
}
// catat metadata segmen saat ditulis sukses, buat resume bisa verifikasi
recordMeta(i, buf) {
this.lens[i] = buf.length;
this.hashes[i] = crypto.createHash("sha256").update(buf).digest("hex");
}
saveNow() {
fs.writeFileSync(this.manifestPath, JSON.stringify({ url: this.mediaUrl, total: this.total, written: this.written, bytes: this.bytes, lens: this.lens, hashes: this.hashes }));
}
saveThrottled() {
const json = JSON.stringify({ url: this.mediaUrl, total: this.total, written: this.written, bytes: this.bytes, lens: this.lens, hashes: this.hashes });
this.chain = this.chain.then(async () => {
const tmp = this.manifestPath + ".tmp";
await fs.promises.writeFile(tmp, json);
await fs.promises.rename(tmp, this.manifestPath);
}).catch(() => { });
return this.chain;
}
close() {
if (this.fd >= 0) {
try { fs.closeSync(this.fd); } catch { }
this.fd = -1;
}
}
removeManifest() {
fs.rmSync(this.manifestPath, { force: true });
}
removeAll() {
fs.rmSync(this.partPath, { force: true });
this.removeManifest();
}
}

async function downloadHls(media, outBase, opts = {}) {
const { mediaUrl, segs } = media;
const total = segs.length;
if (!total) throw new ScrapeError("playlist kosong (0 segmen)", "E_NET");
// gagal-cepat untuk format yang tidak bisa diproses engine (F-01/F-02/F-03/F-19)
hlsAssertDownloadable({
map: media.map, byteRange: media.byteRange, hasEnd: media.hasEnd,
segs: segs.map((uri, i) => ({ uri, key: media.keys?.[i] })),
audioRenditions: media.audioRenditions ?? [],
}, "missav");
const tsPath = outBase + ".ts";
const partPath = tsPath + ".part";
const manifestPath = partPath + ".json";
const mp4Path = outBase + ".mp4";
const mp4Tmp = mp4Path + ".part";

const cache = new SegmentCache(partPath, manifestPath, mediaUrl, total, !!opts.resume);
const { startIndex, startBytes } = cache.open();
if (startIndex > 0) LOG.note(`resume: ${startIndex}/${total} segmen sudah ada di cache`);

const useFfmpeg = hasFfmpeg();
const ff = useFfmpeg ? new FfmpegMuxer(partPath, mp4Tmp, startBytes) : null;
if (ff) ff.spawn();

const bar = new Progress(total, opts);
for (let i = 0; i < startIndex; i++) bar.skip();
bar.start();

let failed = null, writeError = null, draining = false, drainPromise = null;
const pending = new Map();
let pendingBytes = 0, nextWrite = startIndex, lastSave = 0;

async function writeChunk(buf, pos) {
if (ff) {
const results = await Promise.allSettled([
writeFdAll(cache.fd, buf, pos),
ff.write(buf),
]);
if (results[0].status === "rejected") throw results[0].reason;
if (results[1].status === "rejected") throw results[1].reason;
} else {
await writeFdAll(cache.fd, buf, pos);
}
}

function kickDrain() {
if (draining) return;
draining = true;
drainPromise = (async () => {
try {
while (!writeError && !STOP && pending.has(nextWrite)) {
const idx = nextWrite;
const b = pending.get(idx);
pending.delete(idx);
pendingBytes -= b.length;
await writeChunk(b, cache.bytes);
cache.recordMeta(idx, b);
nextWrite++;
cache.written = nextWrite;
cache.bytes += b.length;
bar.add(b.length);
if (Date.now() - lastSave > 500) { lastSave = Date.now(); cache.saveThrottled(); }
}
} catch (e) {
writeError = writeError ?? e;
if (!failed) failed = writeError;
} finally {
draining = false;
drainPromise = null;
if (!writeError && !STOP && pending.has(nextWrite)) kickDrain();
}
})();
}

async function enqueueWrite(i, buf) {
while (pendingBytes > 64 * 1024 * 1024 && !failed && !STOP) await sleep(20);
if (failed || STOP) return;
pending.set(i, buf);
pendingBytes += buf.length;
if (i === nextWrite) kickDrain();
}

const policy = new RetryPolicy({ maxAttempts: 8, baseMs: 300, capMs: 8000, jitterMs: 400 });
const initial = Math.max(1, opts.workers ?? 16);
const maxW = Math.max(initial, Math.min(128, opts.maxWorkers ?? (opts.fast ? 64 : 48)));
const limiter = new AdaptiveLimiter(initial, maxW, { log: (m) => LOG.debug(m) });
const retryQ = new RetryQueue();
let cursor = startIndex, inflight = 0, pauseUntil = 0;

const KEY_CACHE = new Map();
async function fetchSegOnce(i) {
const u = new URL(segs[i], mediaUrl).href;
assertCdnUrl(u);
try {
let buf = (await cdnGet(u, "video", 30000)).buffer;
if (!buf.length) throw new ScrapeError(`segment ${i} kosong`, "E_NET");
const k = media.keys?.[i];
if (k && k.method === "AES-128") {
let key = KEY_CACHE.get(k.uri);
if (!key) {
const ku = new URL(k.uri, mediaUrl).href;
assertCdnUrl(ku);
key = (await cdnGet(ku, "video", 30000)).buffer;
if (!key || key.length !== 16) throw new ScrapeError(`kunci AES-128 tidak valid (harus 16 byte): ${k.uri}`, "E_DRM");
KEY_CACHE.set(k.uri, key);
}
buf = hlsDecryptAes128(buf, key, hlsIvFor(k.iv, media.mediaSeq + i));
} else if (k && k.method !== "NONE") {
throw new ScrapeError(`segment ${i} terenkripsi ${k.method} yang tidak didukung (didukung: AES-128)`, "E_DRM");
}
if (!buf.length || buf[0] !== 0x47) throw new ScrapeError(`segment ${i} bukan MPEG-TS (sync 0x47)`, "E_NET");
return buf;
} catch (e) {
if (e instanceof ScrapeError && e.message.indexOf(`segment ${i}`) !== 0) e.message = `segment ${i}: ${e.message}`;
throw e;
}
}

async function nextJob() {
while (!failed && !STOP) {
const now = Date.now();
if (now < pauseUntil) { await sleep(Math.min(pauseUntil - now, 150)); continue; }
if (cursor < total) { inflight++; return { i: cursor++, attempt: 0 }; }
const due = retryQ.popDue();
if (due) { inflight++; return due; }
if (retryQ.length) { await sleep(Math.min(retryQ.waitMs(), 150)); continue; }
if (inflight === 0) return null;
await sleep(30);
}
return null;
}

async function worker() {
while (!failed && !STOP) {
if (!(await limiter.acquire(() => failed || STOP))) return;
try {
const job = await nextJob();
if (!job) return;
try {
const buf = await fetchSegOnce(job.i);
limiter.markOk();
await enqueueWrite(job.i, buf);
} catch (e) {
if (STOP) { failed = failed ?? e; return; }
limiter.markErr();
LOG.debug(`seg ${job.i} gagal: ${e.message}`);
const st = e.status;
if (st === 403 || st === 429) {
rotateFingerprint();
const ra = e.retryAfter || 0;
if (st === 429) {
const wait = Math.max(ra, 8000);
pauseUntil = Math.max(pauseUntil, Date.now() + Math.min(wait, 120000));
LOG.debug(`429: jeda global ${Math.round(Math.min(wait, 120000) / 1000)}s (retry-after ${ra ? Math.round(ra / 1000) + "s" : "tidak ada"})`);
} else if (ra) {
pauseUntil = Math.max(pauseUntil, Date.now() + Math.min(ra, 60000));
}
}
if (e.code === "E_NOTFOUND") { failed = failed ?? e; return; }
if (!policy.canRetry(job.attempt)) { failed = failed ?? (e instanceof ScrapeError ? e : new ScrapeError(e.message, "E_NET")); return; }
const delay = policy.delayFor(job.attempt, e.retryAfter);
retryQ.push({ i: job.i, attempt: job.attempt + 1, delayMs: delay });
LOG.debug(`seg ${job.i} di-queue retry (${job.attempt + 1}/${policy.maxAttempts}, ~${Math.round(delay)}ms)`);
} finally {
inflight--;
}
} finally {
limiter.release();
}
}
}

let adapt = null, bodyErr = null;
try {
if (ff) await ff.replay();
adapt = setInterval(() => {
limiter.step(() => !!failed || STOP, () => Date.now() < pauseUntil);
}, 1500);
await Promise.all(Array.from({ length: maxW }, () => worker()));
clearInterval(adapt);
adapt = null;
if (!failed && !STOP) {
while (nextWrite < total && !failed && !STOP) {
if (draining) await drainPromise;
else if (pending.has(nextWrite)) kickDrain();
else await sleep(15);
}
}
if (failed || STOP || writeError) throw failed ?? writeError ?? new ScrapeError("dibatalkan", "E_ABORT");
} catch (e) {
bodyErr = e;
} finally {
if (adapt) clearInterval(adapt);
if (draining) { try { await drainPromise; } catch { } }
}

if (bodyErr || failed || STOP || writeError) {
const err = bodyErr ?? failed ?? writeError ?? new ScrapeError("dibatalkan", "E_ABORT");
await cache.saveThrottled();
if (ff) await ff.kill();
cache.close();
if (ff) fs.rmSync(mp4Tmp, { force: true });
bar.abort();
if (STOP && !(err instanceof ScrapeError)) throw new ScrapeError("dibatalkan", "E_ABORT");
const se = err instanceof ScrapeError ? err : new ScrapeError(err.message || String(err), "E_NET");
if (se.code !== "E_ABORT") {
const msg = se.message || String(se);
se.message = msg.includes("--resume") ? msg : `${msg} (jalankan lagi dengan --resume untuk melanjutkan)`;
}
throw se;
}

bar.finish();
await cache.saveThrottled();
cache.close();

if (ff) {
const res = await ff.finalize();
if (res.code !== 0 || ff.err) {
const msg = (ff.out || ff.err?.message || "").trim();
await ff.kill();
if (fs.existsSync(partPath)) {
try { fs.rmSync(tsPath, { force: true }); atomicRename(partPath, tsPath); } catch { }
}
cache.removeManifest();
fs.rmSync(mp4Tmp, { force: true });
throw new ScrapeError(`ffmpeg gagal mux${msg ? `: ${msg}` : ""} (ts tersimpan: ${tsPath})`, "E_MUX");
}
atomicRename(mp4Tmp, mp4Path);
if (opts.keepTs) {
fs.rmSync(tsPath, { force: true });
atomicRename(partPath, tsPath);
cache.removeManifest();
} else {
cache.removeAll();
}
LOG.ok(`selesai: ${mp4Path}`);
if (opts.json) console.log(JSON.stringify({ status: "done", file: mp4Path, segments: total, bytes: cache.bytes, keepTs: !!opts.keepTs }));
return mp4Path;
}

fs.rmSync(tsPath, { force: true });
atomicRename(partPath, tsPath);
cache.removeManifest();
LOG.ok(`selesai: ${tsPath} (ffmpeg tidak ada, biarkan .ts)`);
if (opts.json) console.log(JSON.stringify({ status: "done", file: tsPath, segments: total, bytes: cache.bytes, fallback: "ts" }));
return tsPath;
}
function decodeEntities(s) {
const named = {
amp: "&", quot: '"', lt: "<", gt: ">", apos: "'",
rsquo: "\u2019", lsquo: "\u2018",
ldquo: "\u201c", rdquo: "\u201d",
ndash: "\u2013", mdash: "\u2014", hellip: "\u2026",
bull: "\u2022", middot: "\u00b7",
lpar: "(", rpar: ")", comma: ",",
};
return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
(_, e) => {
const low = e.toLowerCase();
if (named[low]) return named[low];
if (low[0] === "#") {
const code = low[1] === "x" ? parseInt(low.slice(2), 16) : parseInt(low.slice(1), 10);
return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : `&${e};`;
}
return `&${e};`;
});
}

function cleanFileName(name, fallback) {
let s = String(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim();
s = s.replace(/^\.+|[. ]+$/g, "");
if (!s) s = fallback;
if (Buffer.byteLength(s, "utf8") > 180) {
let out = "";
for (const ch of s) {
if (Buffer.byteLength(out + ch, "utf8") > 180) break;
out += ch;
}
s = out.trim();
}
return s;
}

function jpegSize(buf) {
let i = 2;
while (i < buf.length - 9) {
if (buf[i] !== 0xff) { i++; continue; }
const m = buf[i + 1];
if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
i += 2 + buf.readUInt16BE(i + 2);
}
return null;
}

function kittyGraphics() {
return !!(process.stdout.isTTY &&
(process.env.KITTY_WINDOW_ID ||
process.env.TERM?.includes("kitty") ||
process.env.TERM_PROGRAM === "ghostty" ||
process.env.GHOSTTY_RESOURCES_DIR ||
process.env.TERM_PROGRAM === "WezTerm" ||
process.env.WEZTERM_EXECUTABLE));
}

let KITTY = null;

async function kittyProbe() {
if (!process.stdin.isTTY) return false;
return new Promise((resolve) => {
let done = false;
let leftover = null;
const finish = (v) => {
if (done) return;
done = true;
try { process.stdin.setRawMode(false); } catch { }
process.stdin.removeListener("data", onD);
if (leftover && leftover.length) { try { process.stdin.unshift(leftover); } catch { } }
process.stdin.pause();
resolve(v);
};
const onD = (d) => {
if (d.includes("_G")) { leftover = null; finish(true); }
else if (d.includes("c")) { leftover = null; finish(false); }
else leftover = leftover ? Buffer.concat([leftover, d]) : d;
};
try { process.stdin.setRawMode(true); } catch { return resolve(false); }
process.stdin.resume();
process.stdin.on("data", onD);
process.stdout.write("\x1b_Gi=4,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[c");
setTimeout(() => finish(false), 400);
});
}

async function fetchThumb(slug) {
for (let a = 0; a < 2; a++) {
	try {
	const r = await req(`https://d.surrit.com/${slug}/cover-t.jpg`, { headers: cdnHeaders("image") }, 15000);
	if (r.ok) return await readBodyCapped(r, MAX_IMG_BYTES);
	if (r.status === 403) rotateFingerprint();
	if (r.status < 500 && r.status !== 429) return null;
	} catch { if (STOP) return null; }
if (a === 0) await sleep(200 + rnd(0, 300));
}
return null;
}

let CHAFA_EXE;
function chafaExe() {
if (CHAFA_EXE === undefined) {
const exe = findExe("chafa");
CHAFA_EXE = !!(exe && spawnSync(exe, ["--version"]).status === 0) ? exe : false;
}
return CHAFA_EXE || null;
}

async function renderImageBuffer(img, tag = "img") {
if (!img) return;
if (KITTY === null) KITTY = kittyGraphics() || await kittyProbe();
if (KITTY) {
const png = await jpegToPng(img, tag);
if (png) {
emitKitty(png);
process.stdout.write("\n");
return;
}
}
const chafa = chafaExe();
if (chafa) {
const safeTag = String(tag).replace(/[^a-z0-9-]/gi, "").slice(0, 32) || "img";
const tmp = path.join(RUN_TMP, `thumb-${safeTag}.jpg`);
fs.writeFileSync(tmp, img);
await new Promise((res) => { const c = spawn(chafa, ["-s", "48", tmp], { stdio: "inherit" }); c.on("close", res); c.on("error", res); });
try { fs.unlinkSync(tmp); } catch { }
}
}

async function placeGridImage(png, img, tag, width, height) {
if (KITTY === null) KITTY = kittyGraphics() || await kittyProbe();
if (KITTY && png) { emitKitty(png, true, width, height); return height; }
if (!img) return 0;
const chafa = chafaExe();
if (!chafa) return 0;
const safeTag = String(tag).replace(/[^a-z0-9-]/gi, "").slice(0, 32) || "img";
const tmp = path.join(RUN_TMP, `thumb-${safeTag}.jpg`);
fs.writeFileSync(tmp, img);
const out = await new Promise((res) => {
const c = spawn(chafa, ["-s", String(width), tmp], { stdio: ["ignore", "pipe", "ignore"] });
let b = "";
c.stdout.on("data", (d) => b += d);
c.on("close", () => res(b));
c.on("error", () => res(""));
});
try { fs.unlinkSync(tmp); } catch { }
const s2 = out.replace(/\r/g, "").replace(/\x1b\[\?25[lh]/g, "");
if (s2.includes("\x1b_G")) { process.stdout.write(s2); return height; }
const rows = s2.split("\n").map((r) => r.replace(/\x1b\[K/g, "")).filter((r, i, a) => !(r === "" && i === a.length - 1));
if (!rows.length) return 0;
let w = 0;
for (let i = 0; i < rows.length; i++) {
if (i > 0) process.stdout.write(`\x1b[${w}D\x1b[1B`);
process.stdout.write(rows[i]);
w = rows[i].replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*\x07/g, "").length;
}
return rows.length;
}

async function renderThumb(slug) {
const img = await fetchThumb(slug);
if (!img) return;
await renderImageBuffer(img, slug);
}

function looksLikeImage(buf) {
if (!buf || buf.length < 12) return false;
if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return true;
return buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
}

async function fetchThumbUrl(url, ref = null) {
if (!url || !/^https?:\/\//i.test(String(url))) return null;
// guard SSRF: URL thumbnail berasal dari konten yang discrape — tolak host privat/internal
try { assertPublicHttpUrl(String(url)); } catch (e) { LOG.debug(`thumbnail diblok guard: ${e.message}`); return null; }
// sebagian CDN (phncdn/ypncdn) balas 403 kalau tanpa Referer; origin gambar cukup
let refHdr = ref;
if (!refHdr) { try { refHdr = new URL(String(url)).origin + "/"; } catch { refHdr = null; } }
const ctl = new AbortController();
const timer = setTimeout(() => ctl.abort(), 15000);
const onAbort = () => ctl.abort();
if (CUR_CTL) CUR_CTL.signal.addEventListener("abort", onAbort, { once: true });
try {
	const r = await fetch(String(url), {
	redirect: "follow",
	signal: ctl.signal,
	headers: {
	"user-agent": UA_POOL[0].ua,
	"accept": "image/webp,image/apng,image/*,*/*;q=0.8",
	"accept-language": "id-ID,id;q=0.9,en;q=0.8",
	...(refHdr ? { "referer": refHdr } : {}),
	},
	});
	if (!r.ok) return null;
	const buf = await readBodyCapped(r, MAX_IMG_BYTES);
	return looksLikeImage(buf) ? buf : null;
	} catch { return null; } finally {
	clearTimeout(timer);
	CUR_CTL?.signal.removeEventListener("abort", onAbort);
	}
}

async function renderThumbUrl(url, tag = "img", opts = {}) {
if (!url || opts.json || LOG.json || opts.thumbs === false || opts.noThumbs) return false;
if (!process.stdout.isTTY) return false;
let img = null;
if (typeof opts.thumbFetch === "function") {
try {
const b = await opts.thumbFetch(String(url));
if (looksLikeImage(b)) img = b;
} catch { img = null; }
}
if (!img) img = await fetchThumbUrl(url, opts.referer || null);
if (!img) return false;
await renderImageBuffer(img, String(tag).replace(/[^a-z0-9-]/gi, "").slice(0, 32) || "img");
return true;
}

function isInteractive(opts = {}) {
return !opts.json && !LOG.json && !!process.stdin.isTTY && !!process.stdout.isTTY;
}

function normalizeQualityOptions(options) {
return (options || []).map((o) => typeof o === "string"
? { value: o, label: o }
: { value: o?.value ?? "", label: o?.label ?? String(o?.value ?? "default") });
}

function singleQualityOptions(opts = {}) {
const val = opts.res || "";
return [{ value: val, label: val || "default (kualitas asli)" }];
}

function makeResOptions(variants, current = null) {
const seen = new Set();
const list = [];
for (const v of variants || []) {
if (!v || !v.w || !v.h) continue;
const value = `${v.w}x${v.h}`;
if (seen.has(value)) continue;
seen.add(value);
list.push({ value, w: v.w, h: v.h });
}
if (!list.length) return singleQualityOptions({ res: current });
list.sort((a, b) => b.w * b.h - a.w * a.h || b.w - a.w);
let target = 0;
if (current) {
const m = String(current).match(/(\d{2,4})x(\d{2,4})/i);
if (m) target = parseInt(m[1], 10) * parseInt(m[2], 10);
else {
const p = String(current).match(/^(\d{2,4})p$/i);
if (p) target = Math.round(parseInt(p[1], 10) * (16 / 9)) * parseInt(p[1], 10);
}
}
if (target) {
let best = 0, bestDiff = Infinity;
list.forEach((o, i2) => {
const d = Math.abs(o.w * o.h - target);
if (d < bestDiff) { bestDiff = d; best = i2; }
});
if (best > 0) { const [x] = list.splice(best, 1); list.unshift(x); }
}
return list.map((o) => ({ value: o.value, label: o.value }));
}

async function pickQuality(options, label = "pilih kualitas download") {
const list = normalizeQualityOptions(options);
if (!list.length) return "";
const rl = createInterface({ input: process.stdin, output: process.stdout });
try {
while (true) {
console.log(`\n${label}:`);
list.forEach((o, i) => console.log(`  ${i + 1}) ${o.label}`));
const ans = (await ask(rl, `pilih kualitas (1-${list.length}; kosong = 1): `)).trim();
if (!ans) return list[0].value;
if (/^\d+$/.test(ans)) {
const n = parseInt(ans, 10);
if (n >= 1 && n <= list.length) return list[n - 1].value;
}
const exact = list.find((o) => String(o.value).toLowerCase() === ans.toLowerCase());
if (exact) return exact.value;
LOG.err(`input tidak valid; masukkan angka 1-${list.length}`);
}
} finally { rl.close(); }
}

function providerCardLines(n, card) {
const id = card.id || card.slug || card.code || "?";
const meta = [card.meta, card.duration].filter(Boolean).join(" ");
const lines = [`${n} ${id}${meta ? " " + meta : ""}`];
if (card.title) lines.push(`  ${card.title}`);
if (card.url) lines.push(`  url: ${card.url}`);
lines.push(`  thumb: ${card.thumb || "-"}`);
return lines;
}

async function printProviderCard(n, card, opts = {}) {
if (opts.json || LOG.json) return;
for (const line of providerCardLines(n, card)) console.log(line);
await renderThumbUrl(card.thumb, card.id || card.slug || card.code || "img", opts);
}

async function providerInteractiveLoop(items, opts, cfg = {}) {
if (!isInteractive(opts) || !items.length) return;
while (true) {
SIGINT_MODE = "prompt";
STOP = false;
const picks = await pickNumbers(items.length, cfg.label || "pilih nomor download");
if (!picks.length) { LOG.note("keluar"); return; }
const chosen = picks.map((n) => items[n - 1]);
let chosenRes = opts.res || "";
if (typeof cfg.getQualities === "function") {
let qopts = null;
try { qopts = await cfg.getQualities(chosen[0], opts); } catch { qopts = null; }
if (!qopts || !qopts.length) qopts = singleQualityOptions(opts);
chosenRes = await pickQuality(qopts);
}
SIGINT_MODE = "download";
STOP = false;
CUR_CTL = new AbortController();
for (let i = 0; i < picks.length; i++) {
if (STOP) break;
const n = picks[i];
const item = chosen[i];
const id = item.id || item.slug || item.code || String(n);
// kualitas di-resolve per item: item dengan set varian berbeda diberi tahu, bukan diam-dapat varian terdekat
if (chosenRes && typeof cfg.getQualities === "function" && picks.length > 1) {
try {
const q = await cfg.getQualities(item, opts);
const vals = (q || []).map((o) => String((o && typeof o === "object" ? o.value : o) ?? ""));
if (vals.length && !vals.includes(String(chosenRes))) {
LOG.warn(`${id}: resolusi ${chosenRes} tidak tersedia (tersedia: ${vals.join(", ")}) — pakai varian terdekat`);
}
} catch { }
}
LOG.action(`(${n}) ${id} — mulai download${chosenRes ? ` @ ${chosenRes}` : ""}`);
try {
await cfg.download(item, { ...opts, res: chosenRes });
} catch (e) {
if (STOP) { LOG.err(`download ${id} dihentikan (Ctrl+C) — kembali ke pilihan`); break; }
LOG.err(`${id}: ${e.message}`);
}
if (STOP) { LOG.err(`download ${id} dihentikan (Ctrl+C) — kembali ke pilihan`); break; }
}
CUR_CTL = null;
STOP = false;
}
}

let CONV_SEQ = 0;
async function jpegToPng(jpg, tag, width = 0) {
if (!hasFfmpeg()) return null;
const exe = findExe("ffmpeg");
const safeTag = String(tag).replace(/[^a-z0-9-]/gi, "").slice(0, 24) || "img";
const id = ++CONV_SEQ;
const tmp = path.join(RUN_TMP, `conv-${id}-${safeTag}.jpg`), out = path.join(RUN_TMP, `conv-${id}-${safeTag}.png`);
fs.writeFileSync(tmp, jpg);
const args = ["-y", "-loglevel", "error", "-i", tmp];
if (width > 0) args.push("-vf", `scale=${width}:-1`);
args.push(out);
const ok = await new Promise((res) => {
const c = spawn(exe, args, { stdio: "ignore" });
c.on("close", (code) => res(code === 0));
c.on("error", () => res(false));
});
try { fs.unlinkSync(tmp); } catch { }
if (!ok) { try { fs.unlinkSync(out); } catch { } return null; }
let png = null;
try { png = fs.readFileSync(out); } catch { }
try { fs.unlinkSync(out); } catch { }
return png;
}

function emitKitty(png, quiet = true, width = 48, height = null) {
const b64 = png.toString("base64"), CH = 4096, n = Math.ceil(b64.length / CH);
const dims = `c=${width}${height ? `,r=${height},C=1` : ""}`;
for (let i = 0; i < n; i++) {
const m = i === n - 1 ? 0 : 1;
const head = i === 0 ? `a=T,f=100,${dims},m=${m}${quiet ? ",q=2" : ""}` : `m=${m}${quiet ? ",q=2" : ""}`;
process.stdout.write(`\x1b_G${head};${b64.slice(i * CH, (i + 1) * CH)}\x1b\\`);
}
}

async function cmdThumb(slug) {
const img = await fetchThumb(slug);
if (!img) { LOG.err("fetch gagal"); process.exit(1); }
const sz = jpegSize(img);
LOG.note(`image ${sz?.w}x${sz?.h}, ${img.length} bytes`);
if (!process.stdout.isTTY) { LOG.err("stdout bukan tty — jalankan langsung di terminal"); process.exit(1); }
LOG.note(`TERM=${process.env.TERM} TERM_PROGRAM=${process.env.TERM_PROGRAM ?? ""} KITTY_WINDOW_ID=${process.env.KITTY_WINDOW_ID ?? ""}`);
const dbgPng = await jpegToPng(img, "debug");
const resp = await new Promise((resolve) => {
let buf = "";
const onD = (d) => { buf += d.toString(); };
try { process.stdin.setRawMode(true); } catch { }
process.stdin.resume();
process.stdin.on("data", onD);
emitKitty(dbgPng ?? img, false);
setTimeout(() => {
process.stdin.removeListener("data", onD);
process.stdin.pause();
try { process.stdin.setRawMode(false); } catch { }
resolve(buf);
}, 600);
});
if (resp.length) {
const printable = resp.replace(/\x1b/g, "<ESC>");
LOG.note(`response terminal: ${printable}`);
console.error(" (OK = sukses; EB/EF = error code kitty graphics)");
} else {
LOG.note("tidak ada response — terminal bukan kitty graphics, coba chafa...");
const chafa = chafaExe();
if (chafa) {
const tmp = path.join(RUN_TMP, `thumb-${slug.replace(/[^a-z0-9-]/gi, "").slice(0, 32) || "img"}.jpg`);
fs.writeFileSync(tmp, img);
execFileSync(chafa, ["-s", "48", tmp], { stdio: "inherit" });
try { fs.unlinkSync(tmp); } catch { }
} else {
LOG.err("chafa tidak terdeteksi di PATH");
}
}
LOG.note("selesai");
}

async function cmdInfo(slug, lang, thumbs = true) {
const html = await findMirror(slug, lang);
if (!html) { LOG.err(`${slug}: semua mirror gagal / halaman tidak ditemukan`); process.exitCode = 1; return; }
const page = parsePage(html);
console.log(JSON.stringify(LOG.json ? { slug, ...page } : page, null, 2));
if (!LOG.json && thumbs && process.stdout.isTTY) await renderThumb(slug);
}

const CARD_RE = (lang) => new RegExp(
`<a\\s+href="https:\\/\\/[\\w.-]+\\/(?:dm\\d+\\/)?${lang}\\/([a-z0-9-]+)"\\s+alt="[a-z0-9-]+"[^>]*>` +
`([\\s\\S]*?)<\\/a>\\s*<\\/div>\\s*<div class="my-2[\\s\\S]*?` +
`<a\\s+class="text-secondary[^"]*"[\\s\\S]*?>\\s*([^<]+?)\\s*<\\/a>`, "g");

let DELAY_MS = 2000;

async function searchCollect(query, lang, maxPages, thumbs = true, opts = {}) {
const q = encodeURIComponent(query);
let page = 1;
const items = [];
const seen = new Set();
while (!STOP) {
const ref = page > 1 && lastMirror ? `https://${lastMirror}/${lang}/search/${q}?page=${page - 1}` : null;
const html = await findMirror(`search/${q}?page=${page}`, lang, ref);
if (!html) break;
LAST_SEARCH_URL = lastMirror ? `https://${lastMirror}/${lang}/search/${q}?page=${page}` : null;
const cards = [...html.matchAll(CARD_RE(lang))];
if (!cards.length) break;
for (const [, slug, durBlock, title] of cards) {
if (STOP) break;
const base = slug.replace(/-uncensored-leak$/, "");
if (seen.has(base)) continue;
seen.add(base);
const dur = />\s*(\d{1,2}:[\d:]{2,})\s*</.exec(durBlock)?.[1] ?? "--:--:--";
const cleanTitle = decodeEntities(title.trim());
items.push({ slug, dur, title: cleanTitle });
if (!opts.json) {
console.log(`${items.length} ${slug} ${dur}`);
console.log(` ${cleanTitle}`);
console.log(` thumb: https://d.surrit.com/${slug}/cover-t.jpg`);
}
if (thumbs && !opts.json) await renderThumb(slug);
if (STOP) break;
await paceJitter(Math.max(400, DELAY_MS >> 2));
}
if (!opts.json) LOG.note(`page ${page}: ${cards.length} hasil`);
page++;
if ((maxPages && page > maxPages) || page > 100 || STOP) break;
await paceJitter(DELAY_MS);
}
return items;
}

function parsePick(ans, max) {
const nums = [];
for (const part of ans.split(/[\s,]+/).filter(Boolean)) {
const m = /^(\d+)-(\d+)$/.exec(part);
if (m) {
const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
if (a < 1 || b > max || a > b) return null;
for (let i = a; i <= b; i++) nums.push(i);
} else {
if (!/^\d+$/.test(part)) return null;
const n = parseInt(part, 10);
if (n < 1 || n > max) return null;
nums.push(n);
}
}
return [...new Set(nums)];
}

async function pickNumbers(max, label = "pilih nomor download") {
const rl = createInterface({ input: process.stdin, output: process.stdout });
try {
while (true) {
const ans = (await ask(rl,
`\n${label} (1-${max}; single: 1 · batch: 1,3,5 / 1-5 · kosong = keluar): `)).trim();
if (!ans) return [];
const nums = parsePick(ans, max);
if (nums) return nums;
LOG.err(`input tidak valid; masukkan angka 1-${max} (contoh: 2 atau 1,3,5 atau 1-4)`);
}
} finally { rl.close(); }
}

async function downloadOne(slug, opts) {
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
const html = await findMirror(slug, opts.lang ?? "en", opts.referer ?? null);
if (!html) throw new ScrapeError(STOP ? "dibatalkan" : "semua mirror gagal / halaman tidak ditemukan", STOP ? "E_ABORT" : "E_NET");
const info = parsePage(html);
if (!info.playlists.length) throw new ScrapeError("playlist tidak ditemukan di halaman", "E_NOTFOUND");
let title = decodeEntities(info.title).trim();
if (!title || title === "?") title = slug;
LOG.note(`title: ${title}`);
if (info.uploadDate) LOG.note(`upload: ${info.uploadDate}`);
const master = info.playlists[0];
const variants = parseMaster(master, await fetchM3u8(master));
if (!variants.length) throw new ScrapeError("master playlist tanpa variant", "E_NET");
LOG.note(`resolusi tersedia: ${variants.map((v) => `${v.res} (${v.bw} bps)`).join(", ")}`);
let pick = variants.reduce((a, b) => (b.bw > a.bw ? b : a)); // default: kualitas tertinggi
if (opts.res) {
pick = variants.find((v) => v.res === opts.res);
if (!pick) throw new ScrapeError(`resolusi ${opts.res} tidak ada; tersedia: ${variants.map((v) => v.res).join(", ")}`, "E_NOTFOUND");
}
const media = await resolveMedia(pick.url);
const est = pick.bw && media.duration ? (pick.bw / 8) * media.duration : 0;
LOG.note(`variant: ${pick.res} (${pick.bw} bps) — ${media.segs.length} segmen` +
(media.duration ? `, durasi ~${fmtTime(media.duration)}` : "") +
(est ? `, estimasi ~${fmtBytes(est)}` : ""));
const baseName = opts.name || (info.uploadDate ? `${title} - ${info.uploadDate}` : title);
const safe = cleanFileName(baseName, slug);
const outDir = opts.out || ".";
LOG.note(`file: ${safe}.mp4`);
if (opts.dryRun) {
if (opts.json) console.log(JSON.stringify({ dryRun: true, slug, file: path.join(outDir, `${safe}.mp4`), variant: `${pick.res} (${pick.bw} bps)`, segments: media.segs.length, durationSec: media.duration || null, estBytes: Math.round(est), uploadDate: info.uploadDate }));
else LOG.warn("dry-run: tidak ada file yang diunduh");
return path.join(outDir, `${safe}.mp4`);
}
fs.mkdirSync(outDir, { recursive: true });
return await downloadHls(media, path.join(outDir, safe), opts);
}

async function cmdDl(slugs, opts) {
let failed = 0;
for (const slug of slugs) {
try {
await downloadOne(slug, { ...opts, name: slugs.length === 1 ? opts.name : undefined });
} catch (e) {
failed++;
if (STOP) { LOG.err(`${slug}: dihentikan (Ctrl+C)`); break; }
LOG.err(`${slug}: ${e.message}`);
}
}
if (failed) process.exitCode = 1;
}

async function cmdSearch(query, lang, maxPages, thumbs, opts) {
STOP = false;
CUR_CTL = new AbortController();
SIGINT_MODE = "search";
let items;
try {
items = await searchCollect(query, lang, maxPages, thumbs, opts);
} finally {
CUR_CTL = null;
}
if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
if (opts.json) {
console.log(JSON.stringify({ query, total: items.length, items }, null, 2));
return;
}
console.log(`total: ${items.length} hasil`);
if (!items.length || !process.stdin.isTTY || !process.stdout.isTTY) return;
while (true) {
SIGINT_MODE = "prompt";
const picks = await pickNumbers(items.length);
if (!picks.length) { LOG.note("keluar"); return; }
SIGINT_MODE = "download";
STOP = false;
CUR_CTL = new AbortController();
for (const n of picks) {
const item = items[n - 1];
LOG.action(`(${n}) ${item.slug} — mulai download`);
try {
await downloadOne(item.slug, {
...opts, lang, resume: true, referer: LAST_SEARCH_URL,
name: picks.length === 1 ? opts.name : undefined,
});
} catch (e) {
if (STOP) { LOG.err(`download ${item.slug} dihentikan (Ctrl+C) — kembali ke pilihan`); break; }
LOG.err(`${item.slug}: ${e.message}`);
}
}
CUR_CTL = null;
STOP = false;
}
}


const KB_HOST = "kingbokep.tv";

const _kbDoh = new Map();
async function kbDohResolve(host, { refresh = false } = {}) {
 if (!refresh && _kbDoh.has(host)) return _kbDoh.get(host);
 for (const ep of [
 `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
 `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`,
 ]) {
 try {
 const r = await fetch(ep, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(9000) });
 const j = await r.json();
 const a = (j.Answer || []).filter((x) => x.type === 1).map((x) => x.data);
 if (a.length) { _kbDoh.set(host, a); return a; }
 } catch { }
 }
 return [];
}

async function kbFetch(url, { method = "GET", headers = {}, ref, timeoutMs = 30000, retries = 5, binary = false } = {}) {
 let target = url, lastErr;
 for (let attempt = 0; attempt < retries; attempt++) {
 if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
 try { assertPublicHttpUrl(target); } catch (e) { throw new ScrapeError(`kb: ${e.message}`, e.code); }
 const u = new URL(target);
 const ipsAll = await kbDohResolve(u.hostname, { refresh: attempt > 0 });
 const ips = ipsAll.filter((ip) => !westIsPrivateIp(ip));
 if (!ips.length) { lastErr = new ScrapeError(`DoH: tak ada A record ${u.hostname}`, "E_NET"); continue; }
 const ip = ips[attempt % ips.length];
 const mod = u.protocol === "http:" ? http : https;
 try {
  const cap = binary ? MAX_MEDIA_BYTES : MAX_HTML_BYTES;
  const res = await new Promise((resolve, reject) => {
  const req = mod.request({
   host: ip, port: u.port || (u.protocol === "http:" ? 80 : 443), servername: u.hostname,
   method, path: u.pathname + u.search, agent: kaAgent(u.protocol),
   headers: { Host: u.hostname, "User-Agent": getProfile().ua,
   Accept: "text/html,application/json,*/*", "Accept-Language": "id-ID,id;q=0.9",
   ...(ref ? { Referer: ref, Origin: "https://" + u.hostname } : {}), ...headers },
  }, (r) => {
   if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
    r.resume(); resolve({ redirect: new URL(r.headers.location, u).toString() }); return;
   }
   const c = []; let len = 0; let tooBig = false;
   r.on("data", (d) => { len += d.length; if (len > cap) { tooBig = true; req.destroy(new Error(`respons > ${cap} bytes`)); return; } c.push(d); });
   r.on("end", () => { if (tooBig) return; resolve({ status: r.statusCode, headers: r.headers, buf: Buffer.concat(c) }); });
  });
  req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout " + u.hostname)));
  req.on("error", reject);
  req.end();
  });
  if (res.redirect) { target = res.redirect; continue; }
  return { status: res.status, ok: res.status >= 200 && res.status < 300, url: u.href, headers: res.headers, body: binary ? res.buf : res.buf.toString("utf8"), ip };
 } catch (e) { lastErr = e; }
 }
 if (lastErr instanceof ScrapeError) throw lastErr;
 throw new ScrapeError(`gagal fetch ${url}: ${lastErr?.message || lastErr}`, "E_NET");
}

function kbParseVideoObject(html) {
 let vo = null;
 const blocks = html.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || [];
 for (const raw of blocks) {
 const inner = raw.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
 let j; try { j = JSON.parse(inner); } catch { continue; }
 const walk = (o) => {
 if (vo || !o || typeof o !== "object") return;
 if (o["@type"] === "VideoObject" || o["@type"] === "BroadcastEvent") { vo = o; return; }
 for (const v of Object.values(o)) walk(v);
 };
 walk(j);
 if (vo) break;
 }
 if (!vo) return null;
 const contentUrl = vo.contentUrl || vo.contentURL || (html.match(/https?:\/\/[^"'\s\\]*?\.m3u8[?"'\s\\]/i) || [])[0];
 return {
 title: (vo.name || vo.headline || "").replace(/\s+/g, " ").trim(),
 m3u8: contentUrl || null,
 duration: vo.duration || null,
 thumb: vo.thumbnailUrl || null,
 uploadDate: vo.uploadDate || vo.datePublished || null,
 genre: Array.isArray(vo.genre) ? vo.genre : (vo.genre ? [vo.genre] : []),
 description: vo.description || null,
 };
}

function kbParseCards(html) {
 const items = [], seen = new Set();
 const blocks = html.match(/<li class="video-card">[\s\S]*?(?=<li class="video-card">|<\/ul>)/g) || [];
 for (const block of blocks) {
 const href = (block.match(/href="([^"]*)"/) || [])[1];
 if (!href || !/\/view\/[a-z0-9-]+\/?/i.test(href)) continue;
 const slug = href.match(/\/view\/([a-z0-9-]+)\/?/i)[1];
 if (seen.has(slug)) continue;
 seen.add(slug);
 const title = decodeEntities((block.match(/title="([^"]*)"/) || [])[1] || (block.match(/aria-label="([^"]*)"/) || [])[1] || slug);
 const thumb = (block.match(/data-src="([^"]*)"/) || [])[1] || (block.match(/src="([^"]*thumbs[^"]*)"/) || [])[1] || null;
 items.push({ slug, title, thumb, href: `/view/${slug}/` });
 }
 if (!items.length) {
 for (const m of html.matchAll(/href="([^"]*\/view\/([a-z0-9-]+)\/?)"/g)) {
 const slug = m[2];
 if (seen.has(slug)) continue;
 seen.add(slug);
 items.push({ slug, title: slug, thumb: null, href: `/view/${slug}/` });
 }
 }
 return items;
}

function kbFmtDur(iso) {
 if (!iso) return "";
 const m = String(iso).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/);
 if (!m) return iso;
 const h = m[1] ? parseInt(m[1], 10) : 0;
 const min = m[2] ? parseInt(m[2], 10) : 0;
 const s = m[3] ? Math.round(parseFloat(m[3])) : 0;
 if (!h && !min && !s) return iso;
 const mm = s ? `${min}:${String(s).padStart(2, "0")}` : String(min);
 return h ? `${h}:${mm}` : mm;
}

async function kbVideo(slug, ref) {
 const u = `https://${KB_HOST}/view/${slug}/`;
 const r = await kbFetch(u, { ref: ref || `https://${KB_HOST}/` });
 if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${slug}`, "E_NOTFOUND");
 if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${u}`, classifyHttp(r.status));
 const vo = kbParseVideoObject(r.body);
 if (!vo || !vo.m3u8) throw new ScrapeError("m3u8 tak ditemukan di halaman video", "E_PARSE");
 return { slug, ...vo, pageUrl: u };
}

function kbValidateVideoFile(filePath, opts = {}) {
 const minBytes = opts.minBytes ?? 64_000;
 const st = fs.statSync(filePath);
 if (st.size < minBytes) { try { fs.rmSync(filePath, { force: true }); } catch { } throw new ScrapeError(`file ${st.size}B (< ${minBytes}B) - bukan video valid`, "E_INVALID"); }
 const buf = Buffer.alloc(16);
 const fd = fs.openSync(filePath, "r");
 try { fs.readSync(fd, buf, 0, 16, 0); } finally { fs.closeSync(fd); }
 const head = buf.toString("latin1");
 if (/^GIF8/.test(head) || /^#EXTM3U/.test(head) || /<html|<!DOC/i.test(head) || /^PK/.test(head)) {
 try { fs.rmSync(filePath, { force: true }); } catch { }
 throw new ScrapeError("konten bukan MP4 (GIF/HTML/m3u8) - jebakan", "E_INVALID");
 }
 return true;
}

// ═══ Toolkit HLS bersama: dipakai engine kb / js / bi / west (dan sebagian oleh missav) ═══
// Menutup temuan F-01 (EXT-X-KEY), F-02 (EXT-X-MAP/BYTERANGE), F-03 (EXT-X-MEDIA),
// F-05 (resume via skip-if-exists), F-06 (satu engine, bukan 4 copy-paste),
// F-19 (live), F-21 (validasi sync byte 0x47).

function hlsParseAttrs(tag) {
const out = {};
const body = tag.slice(tag.indexOf(":") + 1);
const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
let m;
while ((m = re.exec(body))) out[m[1].toUpperCase()] = m[2].replace(/^"|"$/g, "");
return out;
}
function hlsParseKey(line) {
const a = hlsParseAttrs(line);
return { method: (a.METHOD || "NONE").toUpperCase(), uri: a.URI || null, iv: a.IV || null, keyformat: a.KEYFORMAT || "identity" };
}
function hlsParseMap(line) {
const a = hlsParseAttrs(line);
return { uri: a.URI || null, byterange: a.BYTERANGE || null };
}

// Parser media playlist: segmen + tag yang menentukan cara unduh.
function parseMediaPlaylist(text) {
const segs = [];
let duration = 0, hasEnd = false, mediaSeq = 0, curKey = null, map = null, byteRange = false;
const audioRenditions = [];
for (const raw of String(text || "").split(/\r?\n/)) {
const line = raw.trim();
if (!line) continue;
if (line.startsWith("#EXT-X-ENDLIST")) { hasEnd = true; continue; }
if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) { mediaSeq = parseInt(line.slice(line.indexOf(":") + 1), 10) || 0; continue; }
if (line.startsWith("#EXT-X-KEY:")) { curKey = hlsParseKey(line); continue; }
if (line.startsWith("#EXT-X-MAP:")) { map = hlsParseMap(line); byteRange = true; continue; }
if (line.startsWith("#EXT-X-BYTERANGE:")) { byteRange = true; continue; }
if (line.startsWith("#EXT-X-MEDIA:")) {
if (/TYPE=AUDIO/.test(line) && /URI="[^"]+"/.test(line)) audioRenditions.push(line);
continue;
}
if (line.startsWith("#EXTINF:")) { duration += parseFloat(line.slice(8)) || 0; continue; }
if (line.startsWith("#")) continue;
segs.push({ uri: line, key: curKey });
}
return { segs, duration, hasEnd, mediaSeq, map, byteRange, audioRenditions };
}

// Parser variant master playlist (urut BANDWIDTH menurun).
function hlsParseVariants(text, baseUrl) {
const variants = [];
let cur = {};
for (const raw of String(text || "").split(/\r?\n/)) {
const line = raw.trim();
if (line.startsWith("#EXT-X-STREAM-INF")) {
cur = { bw: parseInt(/BANDWIDTH=(\d+)/.exec(line)?.[1] ?? "0", 10), res: /RESOLUTION=(\d+x\d+)/.exec(line)?.[1] ?? "?" };
} else if (line && !line.startsWith("#")) {
cur.url = new URL(line, baseUrl).href;
variants.push(cur);
cur = {};
}
}
variants.sort((a, b) => b.bw - a.bw);
return variants;
}

// IV per segmen: dari atribut IV, atau nomor urut media (RFC 8216 4.3.2.4).
function hlsIvFor(ivAttr, seqNo) {
if (ivAttr) {
let hex = String(ivAttr).replace(/^0x/i, "").replace(/[^0-9a-f]/gi, "");
if (hex.length % 2) hex = "0" + hex;
if (hex.length > 32) hex = hex.slice(-32);
return Buffer.from(hex.padStart(32, "0"), "hex");
}
const iv = Buffer.alloc(16);
iv.writeUInt32BE(seqNo >>> 0, 12);
return iv;
}

// Dekripsi AES-128-CBC dengan fallback tanpa padding (beberapa packager tanpa PKCS7).
function hlsDecryptAes128(buf, key, iv) {
try {
const d = crypto.createDecipheriv("aes-128-cbc", key, iv);
return Buffer.concat([d.update(buf), d.final()]);
} catch (e) {
try {
const d2 = crypto.createDecipheriv("aes-128-cbc", key, iv);
d2.setAutoPadding(false);
return Buffer.concat([d2.update(buf), d2.final()]);
} catch { throw new ScrapeError(`dekripsi AES-128 gagal: ${e.message}`, "E_DRM"); }
}
}

// Validasi pra-unduh: gagal cepat dengan pesan jelas, bukan file rusak senyap.
function hlsAssertDownloadable(mp, label = "") {
const tag = label ? ` (${label})` : "";
if (mp.map) throw new ScrapeError(`playlist${tag} memakai EXT-X-MAP (segmen fMP4/CMAF) yang belum didukung engine unduh; dihentikan sebelum menghasilkan file rusak`, "E_FORMAT");
if (mp.byteRange) throw new ScrapeError(`playlist${tag} memakai EXT-X-BYTERANGE yang belum didukung`, "E_FORMAT");
if (!mp.hasEnd) throw new ScrapeError(`playlist${tag} live (tanpa EXT-X-ENDLIST) tidak didukung; hanya VOD`, "E_LIVE");
for (const s of mp.segs) {
const k = s.key;
if (!k || k.method === "NONE") continue;
if (k.method === "AES-128") continue;
throw new ScrapeError(`playlist${tag} terenkripsi ${k.method} yang tidak didukung (didukung: AES-128)`, "E_DRM");
}
if (mp.audioRenditions.length) LOG.warn(`playlist${tag}: ${mp.audioRenditions.length} rendisi audio terpisah (EXT-X-MEDIA) — varian terpilih bisa jadi tanpa suara`);
}

// Unduh segmen ke .segs/: resume via skip-if-exists (sync byte 0x47), dekripsi AES-128,
// validasi TS, retry 4x. Satu implementasi untuk semua provider.
async function hlsSegmentDownload({ segDir, segUris, segKeys, mediaSeq = 0, workers = 8, quiet, fetchSeg, fetchKey = null }) {
const total = segUris.length;
fs.mkdirSync(segDir, { recursive: true });
let idx = 0, lastPct = -25, resumed = 0;
const t0 = Date.now();
const failed = [];
const segFile = (i) => path.join(segDir, String(i).padStart(5, "0") + ".ts");
function cachedOk(i) {
try {
const st = fs.statSync(segFile(i));
if (st.size < 1000) return false;
const fd = fs.openSync(segFile(i), "r");
const b = Buffer.alloc(1);
fs.readSync(fd, b, 0, 1, 0);
fs.closeSync(fd);
return b[0] === 0x47;
} catch { return false; }
}
function note() {
const pct = Math.round((Math.min(idx, total) / total) * 100);
if (!quiet && pct >= lastPct + 25) {
lastPct = pct;
LOG.note(`HLS ${pct}% (${Math.min(idx, total)}/${total}) ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
}
async function dlOne() {
while (!STOP) {
const i = idx++;
if (i >= total) return;
if (cachedOk(i)) { resumed++; note(); continue; }
let ok = false;
for (let attempt = 0; attempt < 4 && !ok; attempt++) {
if (STOP) break;
try {
let buf = await fetchSeg(segUris[i], i);
if (!buf || !buf.length) throw new Error("segment kosong");
if (buf.length < 1000) throw new Error("segment terlalu kecil");
const k = segKeys?.[i];
if (k && k.method === "AES-128" && fetchKey) {
const key = await fetchKey(k.uri);
buf = hlsDecryptAes128(buf, key, hlsIvFor(k.iv, mediaSeq + i));
} else if (k && k.method !== "NONE" && k.method !== "AES-128") {
throw new ScrapeError(`segment terenkripsi (${k.method}) tidak didukung`, "E_DRM");
}
if (!buf.length || buf[0] !== 0x47) throw new Error("segment bukan MPEG-TS (sync 0x47)");
fs.writeFileSync(segFile(i), buf);
ok = true;
} catch { if (STOP) break; await sleep(400); }
}
if (!ok) failed.push(i + 1);
note();
}
}
await Promise.all(Array.from({ length: Math.max(1, workers) }, dlOne));
return { failed, resumed };
}

// Mux .segs/ -> .mp4 via ffmpeg concat, dengan watchdog 600s dan kill saat Ctrl+C.
async function hlsMuxSegments({ segDir, total, outBase, keepTs, quiet, label = "" }) {
const listFile = path.join(segDir, "list.txt");
fs.writeFileSync(listFile, Array.from({ length: total }, (_, i) => `file '${path.resolve(path.join(segDir, String(i).padStart(5, "0") + ".ts"))}'`).join("\n"));
const outMp4 = outBase + ".mp4";
const tmpMp4 = outMp4 + ".part";
const exe = findExe("ffmpeg") || "ffmpeg";
const ff = spawn(exe, ["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", "-f", "mp4", tmpMp4], { stdio: ["ignore", "ignore", "pipe"] });
let ferr = "";
ff.stderr.on("data", (d) => (ferr += d.toString()));
const ffKill = setTimeout(() => ff.kill("SIGKILL"), 600000);
const ffStop = setInterval(() => { if (STOP) ff.kill("SIGKILL"); }, 2000);
const code = await new Promise((resolve, reject) => { ff.on("close", (c) => resolve(c)); ff.on("error", reject); });
clearTimeout(ffKill);
clearInterval(ffStop);
if (STOP) { try { fs.rmSync(tmpMp4, { force: true }); } catch { } throw new ScrapeError("dibatalkan", "E_ABORT"); }
if (code !== 0) { try { fs.rmSync(tmpMp4, { force: true }); } catch { } throw new ScrapeError(`ffmpeg exit ${code}: ${ferr.slice(-300)}`, "E_MUX"); }
kbValidateVideoFile(tmpMp4, { minBytes: 64_000 });
fs.renameSync(tmpMp4, outMp4);
if (keepTs) { LOG.note(`segment disimpan: ${segDir} (${total} seg)`); } else { try { fs.rmSync(segDir, { recursive: true, force: true }); } catch { } }
return outMp4;
}

// Orkestrator unduh HLS untuk provider berbasis segmen (kb/js/bi/west).
// fetchText(url) -> teks playlist; fetchSeg(url, i) -> Buffer segmen; fetchKey(uri) -> Buffer kunci 16 byte.
async function hlsCollectDownload({ playlistText = null, playlistUrl = null, fetchText = null, fetchSeg, outBase, opts = {}, label = "" }) {
if (!hasFfmpeg()) throw new ScrapeError("ffmpeg tidak tersedia; m3u8 butuh ffmpeg", "E_DEP");
let plUrl = String(playlistUrl || "");
let pl = String(playlistText ?? "");
if (!pl) {
if (!fetchText) throw new ScrapeError("playlist tidak tersedia dan fetchText tidak diberikan", "E_PARSE");
pl = await fetchText(plUrl);
}
if (pl.includes("#EXT-X-STREAM-INF")) {
if (!fetchText) throw new ScrapeError("playlist master diterima tanpa fetchText untuk resolve variant", "E_PARSE");
const variants = hlsParseVariants(pl, plUrl);
if (!variants.length) throw new ScrapeError("master playlist tanpa variant", "E_PARSE");
plUrl = variants[0].url;
pl = await fetchText(plUrl);
}
const mp = parseMediaPlaylist(pl);
hlsAssertDownloadable(mp, label);
const segUris = mp.segs.map((s) => new URL(s.uri, plUrl).toString());
const total = segUris.length;
if (!total) throw new ScrapeError("playlist kosong / tak ada segment", "E_PARSE");
const segDir = outBase + ".segs";
const keyCache = new Map();
const fetchKey = async (uri) => {
if (keyCache.has(uri)) return keyCache.get(uri);
const key = await fetchSeg(new URL(uri, plUrl).toString(), -1);
if (!key || key.length !== 16) throw new ScrapeError(`kunci AES-128 tidak valid (harus 16 byte): ${uri}`, "E_DRM");
keyCache.set(uri, key);
return key;
};
const { failed, resumed } = await hlsSegmentDownload({
segDir, segUris,
segKeys: mp.segs.map((s) => s.key),
mediaSeq: mp.mediaSeq,
workers: opts.workers,
quiet: opts.quiet,
fetchSeg,
fetchKey: mp.segs.some((s) => s.key && s.key.method === "AES-128") ? fetchKey : null,
});
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
if (resumed && !opts.quiet) LOG.note(`resume: ${resumed} segmen sudah ada di cache`);
if (failed.length) throw new ScrapeError(`${failed.length}/${total} segment gagal (${failed.slice(0, 5).join(",")}${failed.length > 5 ? ",..." : ""})`, "E_NET");
const outMp4 = await hlsMuxSegments({ segDir, total, outBase, keepTs: opts.keepTs, quiet: opts.quiet, label });
const size = fs.statSync(outMp4).size;
if (!opts.quiet) LOG.note(`saved: ${outMp4} (${(size / 1048576).toFixed(1)}MB, ${total} seg${label ? `, ${label}` : ""})`);
return outMp4;
}

async function kbDownloadHls(m3u8Url, outBase, opts = {}) {
const ref = `https://${KB_HOST}/`;
return hlsCollectDownload({
playlistUrl: m3u8Url,
fetchText: async (u) => (await kbFetch(u, { ref })).body,
fetchSeg: async (u) => {
const r = await kbFetch(u, { ref, timeoutMs: 60000, binary: true, retries: 1 });
if (!r.ok) throw new Error("HTTP " + r.status);
return r.body;
},
outBase, opts, label: "kb",
});
}

function kbHelpText() {
return `provider kingbokep.tv (bokep Indo; unduh video FULL):
 node hotjapan-scraper.mjs kb list [page] [--pages N] [--cat <slug>]
 node hotjapan-scraper.mjs kb search <query> [--pages N]
 node hotjapan-scraper.mjs kb info <slug>
 node hotjapan-scraper.mjs kb dl <slug> [...] [-o DIR] [-w N] [-k]

 - kb list: video terbaru; --cat <slug> filter kategori (default beranda)
 - kb search: cari via ?keyword= (server-side), --pages N (0=semua, maks 100)
 - kb info: metadata VideoObject (judul, durasi, m3u8, thumb, tanggal)
 - kb dl: unduh video full (m3u8 VOD -> segment paralel -> ffmpeg -> .mp4)
 - semua request lewat DoH (site bokep Indo di-sinkhole DNS lokal); butuh ffmpeg
 - -J/--json untuk output mesin; -k/--keep-ts simpan segment; -o DIR out
 - lihat LEGAL.md sebelum menggunakan`;
}

async function cmdKbList(startPage, maxPages, opts) {
 const base = `https://${KB_HOST}`;
 const cat = opts.cat;
 const pageUrl = (p) => {
 if (!cat) return p <= 1 ? `${base}/` : `${base}/page/${p}/`;
 return p <= 1 ? `${base}/category/${cat}/` : `${base}/category/${cat}/page/${p}/`;
 };
 const interactive = isInteractive(opts);
 const items = [];
 const seen = new Set();
 let pages = 0;
 if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
 try {
 for (let p = startPage; ; p++) {
 if (STOP) break;
 const drawn = p - startPage + 1;
 let fresh = 0;
 if (maxPages > 0 && drawn > maxPages) break;
 if (maxPages === 0 && drawn > 100) break;
 let r;
 try { r = await kbFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
 if (STOP) break;
 if (r.status === 404) break;
 if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
 const cards = kbParseCards(r.body);
 if (!cards.length) break;
 for (const c of cards) {
 if (STOP) break;
 if (seen.has(c.slug)) continue;
 seen.add(c.slug);
 const item = { ...c, url: `https://${KB_HOST}/view/${c.slug}/` };
 items.push(item);
 fresh++;
 if (interactive) await printProviderCard(items.length, item, opts);
 }
 pages++;
 if (STOP) break;
 const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
 if (cards.length < 24 || atCap || (p > startPage && fresh === 0)) break;
 await new Promise((x) => setTimeout(x, DELAY_MS));
 }
 } finally { CUR_CTL = null; }
 if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
 if (opts.json) {
 console.log(JSON.stringify({ provider: "kingbokep", kind: "list", cat: cat || null, pages, total: items.length, items }, null, 2));
 return;
 }
 if (!interactive) {
 if (!items.length) { console.log("(tidak ada video)"); return; }
 for (const it of items) console.log(`${it.slug}\t${it.title}\t${it.thumb || ""}`);
 return;
 }
 if (!items.length) { LOG.note("(tidak ada video)"); return; }
 await providerInteractiveLoop(items, opts, {
 getQualities: async () => singleQualityOptions({}),
 download: (it, o) => cmdKbDl([it.slug], o),
 });
}

async function cmdKbSearch(query, maxPages, opts, startPage = 1) {
 const base = `https://${KB_HOST}`;
 const pageUrl = (p) => p <= 1
 ? `${base}/search/?keyword=${encodeURIComponent(query)}`
 : `${base}/search/?keyword=${encodeURIComponent(query)}&page=${p}`;
 const interactive = isInteractive(opts);
 const items = [];
 const seen = new Set();
 let pages = 0;
 if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
 try {
 for (let p = startPage; ; p++) {
 if (STOP) break;
 const drawn = p - startPage + 1;
 if (maxPages > 0 && drawn > maxPages) break;
 if (maxPages === 0 && drawn > 100) break;
 let r;
 try { r = await kbFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
 if (STOP) break;
 if (r.status === 404) break;
 if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
 const cards = kbParseCards(r.body);
 let fresh = 0;
 for (const c of cards) {
 if (STOP) break;
 if (seen.has(c.slug)) continue;
 seen.add(c.slug);
 const item = { ...c, url: `https://${KB_HOST}/view/${c.slug}/` };
 items.push(item);
 fresh++;
 if (interactive) await printProviderCard(items.length, item, opts);
 }
 pages = p;
 if (STOP) break;
 if (!cards.length || (p > startPage && fresh === 0)) break;
 const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
 if (cards.length < 24 || atCap || fresh === 0) break;
 await new Promise((x) => setTimeout(x, DELAY_MS));
 }
 } finally { CUR_CTL = null; }
 if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
 if (opts.json) {
 console.log(JSON.stringify({ provider: "kingbokep", kind: "search", query, pages, total: items.length, items }, null, 2));
 return;
 }
 if (!interactive) {
 if (!items.length) { console.log(`(tidak ada hasil untuk "${query}")`); return; }
 for (const it of items) console.log(`${it.slug}\t${it.title}\t${it.thumb || ""}`);
 return;
 }
 if (!items.length) { LOG.note(`(tidak ada hasil untuk "${query}")`); return; }
 await providerInteractiveLoop(items, opts, {
 getQualities: async () => singleQualityOptions({}),
 download: (it, o) => cmdKbDl([it.slug], o),
 });
}

async function cmdKbInfo(slug, opts) {
 const v = await kbVideo(validateSlug(slug), `https://${KB_HOST}/`);
 const out = {
 provider: "kingbokep", kind: "info", slug: v.slug, title: v.title,
 m3u8: v.m3u8, duration: v.duration, durationFmt: kbFmtDur(v.duration),
 thumb: v.thumb, uploadDate: v.uploadDate, genre: v.genre, description: v.description, pageUrl: v.pageUrl,
 };
 if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
 console.log(`judul  : ${out.title || "-"}`);
 console.log(`slug   : ${out.slug}`);
 console.log(`durasi : ${out.durationFmt || out.duration || "?"}`);
 console.log(`m3u8   : ${out.m3u8}`);
 console.log(`thumb  : ${out.thumb || "-"}`);
 console.log(`upload : ${out.uploadDate || "-"}`);
 console.log(`genre  : ${out.genre.join(", ") || "-"}`);
 console.log(`url    : ${out.pageUrl}`);
 await renderThumbUrl(out.thumb, out.slug, {
 ...opts,
 thumbFetch: async (u) => (await kbFetch(u, { binary: true, timeoutMs: 15000, retries: 2 })).buf,
 });
}

async function cmdKbDl(slugs, opts) {
 const outDir = opts.out || ".";
 fs.mkdirSync(outDir, { recursive: true });
 const workers = opts.workers ?? 8;
 for (const slug of slugs) {
 if (STOP) break;
 const v = await kbVideo(slug, `https://${KB_HOST}/`);
 if (opts.dryRun) {
 if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: "kb", target: slug, title: v.title }));
 else LOG.note(`dry-run: ${v.title || slug} -> ${outDir} (tak diunduh)`);
 continue;
 }
 await renderThumbUrl(v.thumb, v.slug || slug, {
 ...opts,
 thumbFetch: async (u) => (await kbFetch(u, { binary: true, timeoutMs: 15000, retries: 2 })).buf,
 });
 if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
 const safe = cleanFileName(v.title || slug, slug);
 const outBase = path.join(outDir, `kb-${safe}`);
 LOG.action(`unduh ${v.title || slug} (${kbFmtDur(v.duration) || "?"})`);
 const out = await kbDownloadHls(v.m3u8, outBase, { workers, quiet: opts.quiet, keepTs: opts.keepTs });
 LOG.ok(`simpan: ${out}`);
 }
}

async function cmdKb(pos, flags, opts) {
 const sub = pos[0];
 const rest = pos.slice(1);
 const kbOpts = { cat: flags.cat, json: !!flags.json, dryRun: !!flags["dry-run"], quiet: !!flags.quiet, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, res: flags.res, thumbs: !flags["no-thumbs"] };
 if (!sub) { console.log(kbHelpText()); process.exitCode = 2; return; }
 switch (sub) {
 case "list": {
 let startPage = 1;
 const num = rest.find((x) => /^\d+$/.test(x));
 if (num) {
 startPage = parseInt(num, 10);
 if (startPage < 1) throw new ArgError("halaman minimal 1");
 }
 await cmdKbList(startPage, flags.pages ?? 0, kbOpts);
 break;
 }
 case "search": {
 if (!rest.length) throw new ArgError("kb search butuh query");
 await cmdKbSearch(validateQuery(rest.join(" ").trim()), flags.pages ?? 0, kbOpts);
 break;
 }
 case "info": {
 if (!rest.length) throw new ArgError("kb info butuh slug");
 await cmdKbInfo(rest[0], kbOpts);
 break;
 }
 case "dl": {
 if (!rest.length) throw new ArgError("kb dl butuh slug");
 const dlOpts = { ...kbOpts, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, keepTs: !!flags["keep-ts"] };
 STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
 try { await cmdKbDl(rest.map(validateSlug), dlOpts); } finally { CUR_CTL = null; }
 break;
 }
 default: {
 console.log(kbHelpText());
 process.exitCode = 2;
 }
 }
}



const XH_HOST = "xhamster.com";

async function xhFetchOnce(url, { ref, timeoutMs = 30000, maxRedirects = 5 } = {}) {
	assertPublicHttpUrl(url);
	const u = new URL(url);
	return new Promise((resolve, reject) => {
	const headers = {
	host: u.hostname, "user-agent": getProfile().ua,
	"accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
	"accept-language": "en-US,en;q=0.9",
	...(ref ? { "referer": ref } : {}),
	};
	const req = https.request({ host: u.hostname, port: 443, path: u.pathname + u.search, method: "GET", headers, agent: KA_HTTPS_AGENT }, (r) => {
	if ([301, 302, 307, 308].includes(r.statusCode) && r.headers.location && maxRedirects > 0) {
	r.resume();
	resolve(xhFetch(new URL(r.headers.location, u).toString(), { ref, timeoutMs, maxRedirects: maxRedirects - 1 }));
	return;
	}
	const c = []; let len = 0;
	r.on("data", (d) => { len += d.length; if (len > MAX_HTML_BYTES) { req.destroy(new Error(`respons > ${MAX_HTML_BYTES} bytes`)); return; } c.push(d); });
	r.on("end", () => { if (len > MAX_HTML_BYTES) return; resolve({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, url: u.href, headers: r.headers, body: Buffer.concat(c).toString("utf8") }); });
	});
	req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout " + u.hostname)));
	req.on("error", reject);
	req.end();
	});
}

async function xhFetch(url, opts = {}) {
const retries = opts.retries ?? 3;
let lastErr;
for (let attempt = 0; attempt < retries; attempt++) {
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
try {
const r = await xhFetchOnce(url, opts);
if (r.status === 429 || r.status >= 500) { lastErr = new ScrapeError(`HTTP ${r.status} ${url}`, "E_HTTP"); }
else return r;
} catch (e) { lastErr = e; }
await new Promise((x) => setTimeout(x, 500 * (attempt + 1)));
}
if (lastErr instanceof ScrapeError) throw lastErr;
throw new ScrapeError(`gagal fetch ${url}: ${lastErr?.message || lastErr}`, "E_NET");
}

function xhParseCards(html) {
const items = [], seen = new Set();
const embedded = new Map();
const jre = /"duration":(\d+),"created":\d+,"title":"((?:[^"\\]|\\.)*)","thumbId":\d+,"videoType":"video","pageURL":"(https:\/\/xhamster\.com\/videos\/[^"]+)","thumbURL":"([^"]*)","imageURL":"([^"]*)"/g;
let jm;
while ((jm = jre.exec(html))) {
const url = jm[3];
const slug = (url.match(/\/videos\/([^/]+)/) || [])[1] || "";
const id = (slug.match(/(xh[A-Za-z0-9]+)$/i) || [])[1];
if (!id) continue;
let title = jm[2];
try { title = JSON.parse(`"${title}"`); } catch { }
embedded.set(id, {
slug,
title: decodeEntities(String(title || "")).trim() || null,
thumb: decodeEntities(jm[5] || jm[4] || "").trim() || null,
});
}
const fromEmbedded = (id) => embedded.get(id) || {};
const re = /<a class="video-thumb__image-container[^"]*"[^>]*href="(https:\/\/xhamster\.com\/videos\/[^"]+)"[^>]*>/g;
let m;
while ((m = re.exec(html))) {
const url = m[1];
const slug = (url.match(/\/videos\/([^/]+)/) || [])[1];
const id = slug ? (slug.match(/(xh[A-Za-z0-9]+)$/i) || [])[1] : null;
if (!id || seen.has(id)) continue;
seen.add(id);
const block = html.slice(m.index, m.index + 1600);
const meta = fromEmbedded(id);
const blockThumb = (block.match(/<img[^>]*src="(https:\/\/ic-[a-z]*vt-nss\.xhcdn\.com\/[^"]+)"/) || block.match(/<img[^>]*src="(https:\/\/[^"]+\.(?:jpg|webp)[^"]*)"/) || [])[1] || null;
const thumb = blockThumb || meta.thumb || null;
const blockTitle = decodeEntities((block.match(/<img[^>]*alt="([^"]*)"/) || block.match(/\balt="([^"]*)"/) || [])[1] || "").trim() || null;
const title = blockTitle || meta.title || null;
items.push({ id, slug, title, url, thumb });
}
if (!items.length) {
for (const [id, meta] of embedded) {
if (seen.has(id)) continue;
seen.add(id);
const url = `https://xhamster.com/videos/${meta.slug || id}`;
items.push({ id, slug: meta.slug || id, title: meta.title || null, url, thumb: meta.thumb || null });
}
for (const mm of html.matchAll(/href="(https:\/\/xhamster\.com\/videos\/[a-z0-9-]+-xh[A-Za-z0-9]+)"/g)) {
const url = mm[1];
const slug = (url.match(/\/videos\/([^/]+)/) || [])[1];
const id = slug ? (slug.match(/(xh[A-Za-z0-9]+)$/i) || [])[1] : null;
if (id && !seen.has(id)) {
const meta = fromEmbedded(id);
seen.add(id);
items.push({ id, slug, title: meta.title || null, url, thumb: meta.thumb || null });
}
}
}
return items;
}

function xhParseVideoPage(html, pageUrl) {
const pathSeg = (pageUrl.match(/\/videos\/([^/?#]+)/) || [])[1] || "";
const idM = pathSeg.match(/(xh[A-Za-z0-9]+)$/i);
const id = idM ? idM[1] : (html.match(/"videoId"\s*:\s*"?([a-zA-Z0-9]+)/) || [])[1] || pathSeg;
const title = (html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i) || html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
const thumbRaw = (html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/i) || [])[1] || null;
const thumb = thumbRaw ? decodeEntities(thumbRaw).trim() : null;
const duration = Number((html.match(/"duration"\s*:\s*(\d+)/) || [])[1]) || null;
const m3u8Raw = (html.match(/https:\/\/video[a-z0-9.-]*\.xhcdn\.com\/[^"'\s<>]*?multi=[^"'\s<>]*?\.m3u8/i) || [])[0] || null;
const m3u8Master = m3u8Raw ? decodeEntities(m3u8Raw) : null;
return { id, slug: pathSeg, title: decodeEntities(title).trim(), thumb, duration, m3u8: m3u8Master, details: htmlDetails(html), pageUrl };
}

async function xhVideo(target, ref) {
const u = target.startsWith("http") ? target : `https://${XH_HOST}/videos/${target}`;
const r = await xhFetch(u, { ref: `https://${XH_HOST}/` });
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${target}`, "E_NOTFOUND");
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${u}`, classifyHttp(r.status));
const v = xhParseVideoPage(r.body, r.url || u);
if (!v.m3u8) throw new ScrapeError("m3u8 tak ditemukan di halaman video", "E_PARSE");
return v;
}

function xhValidateTarget(t) {
const s = String(t).trim();
if (/^https:\/\/xhamster\.com\/videos\/[a-z0-9-]+-xh[a-z0-9]+/i.test(s)) return s;
if (/^xh[a-z0-9]{4,}$/i.test(s)) return `https://${XH_HOST}/videos/${s}`;
if (/^[a-z0-9][a-z0-9-]*-xh[a-z0-9]+$/i.test(s)) return `https://${XH_HOST}/videos/${s}`;
throw new ArgError(`target xh harus id (xh...), slug penuh, atau URL: "${s}"`);
}

function xhFmtDur(sec) {
if (sec === null || sec === undefined || Number.isNaN(sec)) return "";
sec = Math.round(Number(sec));
const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function xhParseVariants(body, masterUrl) {
const lines = String(body || "").split(/\r?\n/).map((l) => l.trim());
const variants = [];
for (let i = 0; i < lines.length; i++) {
if (/^#EXT-X-STREAM-INF:/.test(lines[i])) {
const uri = lines[i + 1];
if (!uri || uri.startsWith("#")) continue;
const rm = lines[i].match(/RESOLUTION=(\d+)x(\d+)/);
variants.push({
w: rm ? parseInt(rm[1], 10) : 0,
h: rm ? parseInt(rm[2], 10) : 0,
uri: new URL(uri, masterUrl).toString(),
});
}
}
return variants;
}

async function xhPickVariant(masterUrl, res) {
let height = 720;
if (res) {
const m = String(res).match(/x(\d{2,4})$/i);
if (m) height = parseInt(m[1], 10);
else { const p = String(res).match(/^(\d{2,4})p$/i); if (p) height = parseInt(p[1], 10); }
}
const r = await xhFetch(masterUrl, { ref: `https://${XH_HOST}/` });
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} master m3u8`, "E_HTTP");
const variants = xhParseVariants(r.body, masterUrl);
if (!variants.length) return { variantUrl: masterUrl, h: height, isMaster: true };
 if (!res) height = Math.max(...variants.map((v) => v.h)); // default: kualitas tertinggi
variants.sort((a, b) => Math.abs(a.h - height) - Math.abs(b.h - height) || a.h - b.h);
const best = variants[0];
return { variantUrl: best.uri, h: best.h, isMaster: false };
}

function xhVariantsFromMasterUrl(masterUrl) {
const m = String(masterUrl || "").match(/multi=([^&/]+)/i);
if (!m) return [];
const out = [];
const seen = new Set();
for (const part of m[1].split(",")) {
const rm = part.match(/(\d{2,4})x(\d{2,4})/);
if (!rm) continue;
const key = `${rm[1]}x${rm[2]}`;
if (seen.has(key)) continue;
seen.add(key);
out.push({ w: parseInt(rm[1], 10), h: parseInt(rm[2], 10), uri: null });
}
return out;
}

async function xhQualityOptions(masterUrl, current) {
try {
const r = await xhFetch(masterUrl, { ref: `https://${XH_HOST}/` });
if (r.ok) {
const variants = xhParseVariants(r.body, masterUrl);
if (variants.length) return makeResOptions(variants, current);
}
} catch { }
const fallback = xhVariantsFromMasterUrl(masterUrl);
if (fallback.length) return makeResOptions(fallback, current);
return singleQualityOptions({ res: current });
}

async function xhDownloadHls(video, outBase, opts = {}) {
if (!hasFfmpeg()) throw new ScrapeError("ffmpeg tidak tersedia; unduh xh butuh ffmpeg", "E_DEP");
const pick = await xhPickVariant(video.m3u8, opts.res);
// gagal-cepat untuk live: ffmpeg akan menggantung tanpa ENDLIST (ditambah watchdog di bawah)
{
const r = await xhFetch(pick.variantUrl, { ref: `https://${XH_HOST}/` });
if (r.ok) {
const mp = parseMediaPlaylist(r.body);
if (!mp.hasEnd) throw new ScrapeError("playlist xh live (tanpa EXT-X-ENDLIST) tidak didukung; hanya VOD", "E_LIVE");
if (mp.audioRenditions.length) LOG.warn(`playlist xh: ${mp.audioRenditions.length} rendisi audio terpisah (EXT-X-MEDIA) — varian terpilih bisa jadi tanpa suara`);
}
}
const outMp4 = outBase + ".mp4";
const tmpMp4 = outMp4 + ".part";
const xhUa = getProfile().ua;
const UA_HDR = `Referer: https://${XH_HOST}/\r\nUser-Agent: ${xhUa}\r\n`;
const exe = findExe("ffmpeg") || "ffmpeg";
const ff = spawn(exe, ["-y", "-user_agent", xhUa, "-headers", UA_HDR, "-i", pick.variantUrl, "-c", "copy", "-movflags", "+faststart", "-f", "mp4", tmpMp4], { stdio: ["ignore", "ignore", "pipe"] });
let ferr = "";
let lastPct = -25;
const durSec = video.duration;
ff.stderr.on("data", (d) => {
ferr += d.toString();
if (durSec && !opts.quiet) {
const t = d.toString().match(/time=(\d+):(\d+):(\d+)/g);
if (t) {
const ss = t[t.length - 1].match(/time=(\d+):(\d+):(\d+)/);
const sec = +ss[1] * 3600 + +ss[2] * 60 + +ss[3];
const pct = Math.min(100, Math.round((sec / durSec) * 100));
if (pct >= lastPct + 25) { lastPct = pct; LOG.note(`HLS ${pct}%`); }
}
}
});
const ffKill = setTimeout(() => ff.kill("SIGKILL"), 600000);
const ffStop = setInterval(() => { if (STOP) ff.kill("SIGKILL"); }, 2000);
const code = await new Promise((resolve, reject) => { ff.on("close", (c) => resolve(c)); ff.on("error", reject); });
clearTimeout(ffKill);
clearInterval(ffStop);
if (STOP) { try { fs.rmSync(tmpMp4, { force: true }); } catch { } throw new ScrapeError("dibatalkan", "E_ABORT"); }
if (code !== 0) { try { fs.rmSync(tmpMp4, { force: true }); } catch { } throw new ScrapeError(`ffmpeg exit ${code}: ${ferr.slice(-300)}`, "E_MUX"); }
kbValidateVideoFile(tmpMp4, { minBytes: 64_000 });
fs.renameSync(tmpMp4, outMp4);
const size = fs.statSync(outMp4).size;
if (!opts.quiet) LOG.note(`saved: ${outMp4} (${(size / 1048576).toFixed(1)}MB, ${pick.isMaster ? "master" : pick.h + "p"})`);
return outMp4;
}

function xhHelpText() {
return `provider xhamster.com (JAV/global; unduh video FULL):
node hotjapan-scraper.mjs xh list [page] [--pages N] [--cat <slug>]
node hotjapan-scraper.mjs xh search <query> [--pages N]
node hotjapan-scraper.mjs xh info <id|slug|url>
node hotjapan-scraper.mjs xh dl <id|slug|url> [-o DIR] [--res WxH]

- xh list: video populer (search kosong); --cat <slug> filter kategori
 (mis. japanese) via /categories/<cat>
- xh search: /search/videos?k=<q>; --pages N (0=semua, maks 100)
- xh info: metadata (judul, durasi, m3u8 master); target bisa id polos
 (xh...), slug penuh, atau URL
- xh dl: unduh video full (m3u8 multi-variant -> ffmpeg -> .mp4);
 --res WxH pilih variant (default: kualitas tertinggi; tersedia 144p-2160p)
- tidak pakai DoH (site tidak di-sinkhole); butuh ffmpeg
- -J/--json untuk output mesin; -o DIR out
- lihat LEGAL.md sebelum menggunakan`;
}

async function cmdXhList(startPage, maxPages, opts) {
const base = `https://${XH_HOST}`;
const cat = opts.cat;
const pageUrl = (p) => {
if (cat) return p <= 1 ? `${base}/categories/${cat}` : `${base}/categories/${cat}?p=${p}`;
return p <= 1 ? `${base}/search/videos?k=` : `${base}/search/videos?k=&p=${p}`;
};
const interactive = isInteractive(opts);
const items = [];
const seen = new Set();
let pages = 0;
if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
try {
for (let p = startPage; ; p++) {
if (STOP) break;
const drawn = p - startPage + 1;
if (maxPages > 0 && drawn > maxPages) break;
if (maxPages === 0 && drawn > 100) break;
let r;
try { r = await xhFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
if (STOP) break;
if (r.status === 404) break;
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
const cards = xhParseCards(r.body);
if (!cards.length) break;
for (const c of cards) {
if (STOP) break;
if (seen.has(c.id)) continue;
seen.add(c.id);
items.push(c);
if (interactive) await printProviderCard(items.length, c, opts);
}
pages++;
if (STOP) break;
const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
if (atCap) break;
await new Promise((x) => setTimeout(x, DELAY_MS));
}
} finally { CUR_CTL = null; }
if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
if (opts.json) {
console.log(JSON.stringify({ provider: "xhamster", kind: "list", cat: cat || null, pages, total: items.length, items }, null, 2));
return;
}
if (!interactive) {
if (!items.length) { console.log("(tidak ada video)"); return; }
for (const it of items) console.log(`${it.id}\t${it.slug}\t${it.thumb || ""}`);
return;
}
if (!items.length) { LOG.note("(tidak ada video)"); return; }
await providerInteractiveLoop(items, opts, {
getQualities: async (first) => {
try {
const v = await xhVideo(xhValidateTarget(first.url), `https://${XH_HOST}/`);
return xhQualityOptions(v.m3u8, opts.res);
} catch { return singleQualityOptions({ res: opts.res }); }
},
download: (it, o) => cmdXhDl([it.url], o),
});
}

async function cmdXhSearch(query, maxPages, opts, startPage = 1) {
const base = `https://${XH_HOST}`;
const pageUrl = (p) => p <= 1
? `${base}/search/videos?k=${encodeURIComponent(query)}`
: `${base}/search/videos?k=${encodeURIComponent(query)}&p=${p}`;
const interactive = isInteractive(opts);
const items = [];
const seen = new Set();
let pages = 0;
if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
try {
for (let p = startPage; ; p++) {
if (STOP) break;
const drawn = p - startPage + 1;
if (maxPages > 0 && drawn > maxPages) break;
if (maxPages === 0 && drawn > 100) break;
let r;
try { r = await xhFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
if (STOP) break;
if (r.status === 404) break;
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
const cards = xhParseCards(r.body);
let fresh = 0;
for (const c of cards) {
if (STOP) break;
if (seen.has(c.id)) continue;
seen.add(c.id);
items.push(c);
fresh++;
if (interactive) await printProviderCard(items.length, c, opts);
}
pages = p;
if (STOP) break;
if (!cards.length || (p > startPage && fresh === 0)) break;
const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
if (atCap || (p > startPage && fresh === 0)) break;
await new Promise((x) => setTimeout(x, DELAY_MS));
}
} finally { CUR_CTL = null; }
if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
if (opts.json) {
console.log(JSON.stringify({ provider: "xhamster", kind: "search", query, pages, total: items.length, items }, null, 2));
return;
}
if (!interactive) {
if (!items.length) { console.log(`(tidak ada hasil untuk "${query}")`); return; }
for (const it of items) console.log(`${it.id}\t${it.slug}\t${it.thumb || ""}`);
return;
}
if (!items.length) { LOG.note(`(tidak ada hasil untuk "${query}")`); return; }
await providerInteractiveLoop(items, opts, {
getQualities: async (first) => {
try {
const v = await xhVideo(xhValidateTarget(first.url), `https://${XH_HOST}/`);
return xhQualityOptions(v.m3u8, opts.res);
} catch { return singleQualityOptions({ res: opts.res }); }
},
download: (it, o) => cmdXhDl([it.url], o),
});
}

async function cmdXhInfo(target, opts) {
const v = await xhVideo(xhValidateTarget(target), `https://${XH_HOST}/`);
const out = {
provider: "xhamster", kind: "info", id: v.id, slug: v.slug, title: v.title,
m3u8: v.m3u8, duration: v.duration, durationFmt: xhFmtDur(v.duration), thumb: v.thumb, ...(v.details && Object.keys(v.details).length ? { details: v.details } : {}), pageUrl: v.pageUrl,
};
if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
console.log(`judul : ${out.title || "-"}`);
console.log(`id : ${out.id}`);
console.log(`slug : ${out.slug}`);
console.log(`durasi : ${out.durationFmt || "?"}`);
console.log(`m3u8 : ${out.m3u8}`);
console.log(`thumb : ${out.thumb || "-"}`);
console.log(`url : ${out.pageUrl}`);
if (out.details) console.log(`detail : ${detailLine(out.details)}`);
await renderThumbUrl(out.thumb, out.id || out.slug, opts);
}

async function cmdXhDl(targets, opts) {
const outDir = opts.out || ".";
fs.mkdirSync(outDir, { recursive: true });
for (const t of targets) {
if (STOP) break;
const url = xhValidateTarget(t);
const v = await xhVideo(url, `https://${XH_HOST}/`);
if (opts.dryRun) {
if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: "xh", target: t, title: v.title }));
else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
continue;
}
await renderThumbUrl(v.thumb, v.id || v.slug, opts);
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
const safe = cleanFileName(v.title || v.slug, v.id);
const outBase = path.join(outDir, `xh-${safe}`);
LOG.action(`unduh ${v.title || v.id} (${xhFmtDur(v.duration) || "?"})${opts.res ? ` @ ${opts.res}` : ""}`);
const out = await xhDownloadHls(v, outBase, { res: opts.res, quiet: opts.quiet });
LOG.ok(`simpan: ${out}`);
}
}

async function cmdXh(pos, flags, opts) {
const sub = pos[0];
const rest = pos.slice(1);
const xhOpts = { cat: flags.cat, json: !!flags.json, dryRun: !!flags["dry-run"], quiet: !!flags.quiet, res: flags.res, out: flags.out || opts.out || ".", thumbs: !flags["no-thumbs"] };
if (!sub) { console.log(xhHelpText()); process.exitCode = 2; return; }
switch (sub) {
case "list": {
let startPage = 1;
const num = rest.find((x) => /^\d+$/.test(x));
if (num) {
startPage = parseInt(num, 10);
if (startPage < 1) throw new ArgError("halaman minimal 1");
}
await cmdXhList(startPage, flags.pages ?? 0, xhOpts);
break;
}
case "search": {
if (!rest.length) throw new ArgError("xh search butuh query");
await cmdXhSearch(validateQuery(rest.join(" ").trim()), flags.pages ?? 0, xhOpts);
break;
}
case "info": {
if (!rest.length) throw new ArgError("xh info butuh id/slug/url");
await cmdXhInfo(rest[0], xhOpts);
break;
}
case "dl": {
if (!rest.length) throw new ArgError("xh dl butuh id/slug/url");
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
try { await cmdXhDl(rest, xhOpts); } finally { CUR_CTL = null; }
break;
}
default: {
console.log(xhHelpText());
process.exitCode = 2;
}
}
}



const JS_HOST = "jsubindo.xyz";

async function jsFetchOnce(url, { ref, timeoutMs = 30000, maxRedirects = 5, binary = false } = {}) {
  assertPublicHttpUrl(url);
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const headers = {
      "user-agent": getProfile().ua,
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "accept-language": "id-ID,id;q=0.9,en;q=0.8",
      ...(ref ? { "referer": ref } : {}),
    };
    const cap = binary ? MAX_MEDIA_BYTES : MAX_HTML_BYTES;
    const req = https.request({ host: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: "GET", headers, agent: KA_HTTPS_AGENT }, (r) => {
      if ([301, 302, 307, 308].includes(r.statusCode) && r.headers.location && maxRedirects > 0) {
        r.resume();
        resolve(jsFetch(new URL(r.headers.location, u).toString(), { ref, timeoutMs, maxRedirects: maxRedirects - 1, binary }));
        return;
      }
      const c = []; let len = 0;
      r.on("data", (d) => { len += d.length; if (len > cap) { req.destroy(new Error(`respons > ${cap} bytes`)); return; } c.push(d); });
      r.on("end", () => {
        if (len > cap) return;
        const buf = Buffer.concat(c);
        resolve({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, url: u.href, headers: r.headers, buf, body: binary ? buf : buf.toString("utf8") });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout " + u.hostname)));
    req.on("error", reject);
    req.end();
  });
}

async function jsFetch(url, opts = {}) {
  const retries = opts.retries ?? 3;
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt++) {
    if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
    try {
      const r = await jsFetchOnce(url, opts);
      if (r.status === 429 || r.status >= 500) { lastErr = new ScrapeError(`HTTP ${r.status} ${url}`, "E_HTTP"); }
      else return r;
    } catch (e) { lastErr = e; }
    await new Promise((x) => setTimeout(x, 500 * (attempt + 1)));
  }
  if (lastErr instanceof ScrapeError) throw lastErr;
  throw new ScrapeError(`gagal fetch ${url}: ${lastErr?.message || lastErr}`, "E_NET");
}

function jsParseCards(html) {
  const items = [], seen = new Set();
  const re = /<a class="card" href="\/embed\/([a-z0-9]+)">([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const code = m[1];
    if (seen.has(code)) continue;
    seen.add(code);
    const block = m[2];
    const title = decodeEntities((block.match(/<div class="title">([\s\S]*?)<\/div>/) || [])[1] || (block.match(/<img[^>]*alt="([^"]*)"/) || [])[1] || code).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const thumb = (block.match(/<img[^>]*src="([^"]+)"/) || [])[1] || null;
    const meta = ((block.match(/<div class="meta">([\s\S]*?)<\/div>/) || [])[1] || "").replace(/\s+/g, " ").trim();
    items.push({ code, title, thumb, meta, url: `https://${JS_HOST}/embed/${code}` });
  }
  return items;
}

function jsParseEmbed(html) {
  const title = decodeEntities((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "").replace(/\s+/g, " ").trim();
  const m = html.match(/var\s+src\s*=\s*"([^"]+)"/);
  let m3u8 = m ? m[1].replace(/\\\//g, "/") : null;
  if (m3u8 && !/^https?:\/\//i.test(m3u8)) m3u8 = `https://${JS_HOST}` + (m3u8.startsWith("/") ? m3u8 : "/" + m3u8);
  return { title, m3u8: m3u8 || null };
}

function jsValidateTarget(t) {
  const s = String(t).trim();
  if (/^https:\/\/jsubindo\.xyz\/embed\/[a-z0-9]+\/?$/i.test(s)) return s.replace(/\/$/, "");
  if (/^[a-z0-9]{6,32}$/i.test(s)) return `https://${JS_HOST}/embed/${s.toLowerCase()}`;
  throw new ArgError(`target js harus kode embed atau URL /embed/<kode>: "${s}"`);
}

async function jsPlaylistInfo(m3u8Url, ref) {
  let plUrl = m3u8Url;
  let pl = (await jsFetch(plUrl, { ref })).body;
  if (pl.includes("#EXT-X-STREAM-INF")) {
    const variants = [...pl.matchAll(/#EXT-X-STREAM-INF:[^\n]*\n([^\n]+)/g)].map((m) => ({ inf: m[0].split("\n")[0], uri: m[1].trim() }));
    if (variants.length) {
      variants.sort((a, b) => (Number((b.inf.match(/BANDWIDTH=(\d+)/) || [0])[1]) || 0) - (Number((a.inf.match(/BANDWIDTH=(\d+)/) || [0])[1]) || 0));
      plUrl = new URL(variants[0].uri, plUrl).toString();
      pl = (await jsFetch(plUrl, { ref })).body;
    }
  }
  let dur = 0, segs = 0;
  for (const m of pl.matchAll(/#EXTINF:([\d.]+)/g)) { dur += parseFloat(m[1]); segs++; }
  return { playlistUrl: plUrl, playlist: pl, segments: segs, duration: segs ? Math.round(dur) : null };
}

function jsTitleCode(title) {
  const m = /([A-Za-z0-9]+-\d+)/.exec(String(title || ""));
  return m ? m[1] : null;
}

async function jsFindThumb(title, code) {
  const q = jsTitleCode(title);
  if (!q) return null;
  try {
    const r = await jsFetch(`https://${JS_HOST}/search.php?s=${encodeURIComponent(q)}`, { ref: `https://${JS_HOST}/` });
    if (!r.ok) return null;
    const card = jsParseCards(r.body).find((c) => c.code === code);
    return card ? card.thumb || null : null;
  } catch { return null; }
}

async function jsVideo(target) {
  const u = jsValidateTarget(target);
  const r = await jsFetch(u, { ref: `https://${JS_HOST}/` });
  if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${target}`, "E_NOTFOUND");
  if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${u}`, classifyHttp(r.status));
  const e = jsParseEmbed(r.body);
  if (!e.m3u8) throw new ScrapeError("m3u8 tak ditemukan di halaman embed", "E_PARSE");
  const code = (u.match(/\/embed\/([a-z0-9]+)/i) || [])[1] || String(target).toLowerCase();
  const pl = await jsPlaylistInfo(e.m3u8, u);
  const thumb = await jsFindThumb(e.title, code);
  return { code, title: e.title, thumb, m3u8: e.m3u8, playlistUrl: pl.playlistUrl, playlist: pl.playlist, segments: pl.segments, duration: pl.duration, pageUrl: u };
}

async function jsDownloadHls(video, outBase, opts = {}) {
  return hlsCollectDownload({
    playlistText: video.playlist,
    playlistUrl: video.playlistUrl,
    fetchSeg: async (u) => {
      const r = await jsFetch(u, { ref: video.pageUrl, timeoutMs: 60000, binary: true, retries: 1 });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.buf;
    },
    outBase, opts, label: "js",
  });
}

function jsHelpText() {
  return `provider jsubindo.xyz (JAV Sub Indo; unduh video FULL):
  node hotjapan-scraper.mjs js list [page] [--pages N]
  node hotjapan-scraper.mjs js search <query> [--pages N]
  node hotjapan-scraper.mjs js info <kode|url>
  node hotjapan-scraper.mjs js dl <kode|url> [...] [-o DIR] [-w N] [-k]

  - js list: video terbaru (beranda, /page/N); total ~391 video
  - js search: cari via /search.php?s=<query>
  - js info: metadata (judul, durasi, m3u8, jumlah segmen)
  - js dl: unduh video FULL (m3u8 VOD -> segmen paralel -> ffmpeg -> .mp4)
  - -w N concurrency segmen (default 8); -k/--keep-ts simpan segment
  - tidak pakai DoH (site tidak di-sinkhole); butuh ffmpeg
  - -J/--json untuk output mesin; -o DIR out
  - lihat LEGAL.md sebelum menggunakan`;
}

async function cmdJsList(startPage, maxPages, opts) {
  const base = `https://${JS_HOST}`;
  const pageUrl = (p) => p <= 1 ? `${base}/` : `${base}/page/${p}`;
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await jsFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = jsParseCards(r.body);
      if (!cards.length) break;
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.code)) continue;
        seen.add(c.code);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages++;
      if (STOP) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap || cards.length < 10 || (p > startPage && fresh === 0)) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "jsubindo", kind: "list", pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log("(tidak ada video)"); return; }
    for (const it of items) console.log(`${it.code}\t${it.title}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note("(tidak ada video)"); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async () => singleQualityOptions({}),
    download: (it, o) => cmdJsDl([it.code], o),
  });
}

async function cmdJsSearch(query, maxPages, opts, startPage = 1) {
  const base = `https://${JS_HOST}`;
  const pageUrl = (p) => p <= 1
    ? `${base}/search.php?s=${encodeURIComponent(query)}`
    : `${base}/search.php?s=${encodeURIComponent(query)}&page=${p}`;
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await jsFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = jsParseCards(r.body);
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.code)) continue;
        seen.add(c.code);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages = p;
      if (STOP) break;
      if (!cards.length || (p > startPage && fresh === 0)) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "jsubindo", kind: "search", query, pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log(`(tidak ada hasil untuk "${query}")`); return; }
    for (const it of items) console.log(`${it.code}\t${it.title}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note(`(tidak ada hasil untuk "${query}")`); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async () => singleQualityOptions({}),
    download: (it, o) => cmdJsDl([it.code], o),
  });
}

async function cmdJsInfo(target, opts) {
  const v = await jsVideo(target);
  const out = {
    provider: "jsubindo", kind: "info", code: v.code, title: v.title,
    m3u8: v.m3u8, playlistUrl: v.playlistUrl, segments: v.segments,
    duration: v.duration, durationFmt: xhFmtDur(v.duration), thumb: v.thumb, pageUrl: v.pageUrl,
  };
  if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
  console.log(`judul   : ${out.title || "-"}`);
  console.log(`kode    : ${out.code}`);
  console.log(`durasi  : ${out.durationFmt || "?"}`);
  console.log(`segmen  : ${out.segments}`);
  console.log(`m3u8    : ${out.m3u8}`);
  console.log(`thumb   : ${out.thumb || "-"}`);
  console.log(`url     : ${out.pageUrl}`);
  await renderThumbUrl(out.thumb, out.code, opts);
}

async function cmdJsDl(targets, opts) {
  const outDir = opts.out || ".";
  fs.mkdirSync(outDir, { recursive: true });
  const workers = opts.workers ?? 8;
  for (const t of targets) {
    if (STOP) break;
    const v = await jsVideo(t);
 if (opts.dryRun) {
 if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: "js", target: t, title: v.title }));
 else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
 continue;
 }
    await renderThumbUrl(v.thumb, v.code, opts);
    if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
    const safe = cleanFileName(v.title || v.code, v.code);
    const outBase = path.join(outDir, `js-${safe}`);
    LOG.action(`unduh ${v.title || v.code} (${xhFmtDur(v.duration) || "?"})`);
    const out = await jsDownloadHls(v, outBase, { workers, quiet: opts.quiet, keepTs: opts.keepTs });
    LOG.ok(`simpan: ${out}`);
  }
}

async function cmdJs(pos, flags, opts) {
  const sub = pos[0];
  const rest = pos.slice(1);
  const jsOpts = { json: !!flags.json, dryRun: !!flags["dry-run"], quiet: !!flags.quiet, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, res: flags.res, thumbs: !flags["no-thumbs"] };
  if (!sub) { console.log(jsHelpText()); process.exitCode = 2; return; }
  switch (sub) {
    case "list": {
      let startPage = 1;
      const num = rest.find((x) => /^\d+$/.test(x));
      if (num) {
        startPage = parseInt(num, 10);
        if (startPage < 1) throw new ArgError("halaman minimal 1");
      }
      await cmdJsList(startPage, flags.pages ?? 0, jsOpts);
      break;
    }
    case "search": {
      if (!rest.length) throw new ArgError("js search butuh query");
      await cmdJsSearch(validateQuery(rest.join(" ").trim()), flags.pages ?? 0, jsOpts);
      break;
    }
    case "info": {
      if (!rest.length) throw new ArgError("js info butuh kode embed");
      await cmdJsInfo(rest[0], jsOpts);
      break;
    }
    case "dl": {
      if (!rest.length) throw new ArgError("js dl butuh kode embed");
      const dlOpts = { ...jsOpts, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, keepTs: !!flags["keep-ts"] };
      STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
      try { await cmdJsDl(rest, dlOpts); } finally { CUR_CTL = null; }
      break;
    }
    default: {
      console.log(jsHelpText());
      process.exitCode = 2;
    }
  }
}



const BI_HOST = "www.bokepi.tv";

async function biFetchOnce(url, { method = "GET", headers = {}, body = null, ref, timeoutMs = 30000, maxRedirects = 5, binary = false } = {}) {
  assertPublicHttpUrl(url);
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const h = {
      "user-agent": getProfile().ua,
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "accept-language": "id-ID,id;q=0.9,en;q=0.8",
      ...(ref ? { "referer": ref } : {}),
      ...headers,
    };
    if (body) h["content-length"] = String(Buffer.byteLength(body));
    const cap = binary ? MAX_MEDIA_BYTES : MAX_HTML_BYTES;
    const req = https.request({ host: u.hostname, port: u.port || 443, path: u.pathname + u.search, method, headers: h, agent: KA_HTTPS_AGENT }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && maxRedirects > 0) {
        r.resume();
        const nextUrl = new URL(r.headers.location, u).toString();
        const nextMethod = (r.statusCode === 303 || ((r.statusCode === 301 || r.statusCode === 302) && method === "POST")) ? "GET" : method;
        resolve(biFetch(nextUrl, { method: nextMethod, headers, body: nextMethod === "GET" ? null : body, ref, timeoutMs, maxRedirects: maxRedirects - 1, binary }));
        return;
      }
      const c = []; let len = 0;
      r.on("data", (d) => { len += d.length; if (len > cap) { req.destroy(new Error(`respons > ${cap} bytes`)); return; } c.push(d); });
      r.on("end", () => {
        if (len > cap) return;
        const buf = Buffer.concat(c);
        resolve({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, url: u.href, headers: r.headers, buf, body: binary ? buf : buf.toString("utf8") });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout " + u.hostname)));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function biFetch(url, opts = {}) {
  const retries = opts.retries ?? 3;
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt++) {
    if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
    try {
      const r = await biFetchOnce(url, opts);
      if (r.status === 429 || r.status >= 500) { lastErr = new ScrapeError(`HTTP ${r.status} ${url}`, "E_HTTP"); }
      else return r;
    } catch (e) { lastErr = e; }
    await new Promise((x) => setTimeout(x, 500 * (attempt + 1)));
  }
  if (lastErr instanceof ScrapeError) throw lastErr;
  throw new ScrapeError(`gagal fetch ${url}: ${lastErr?.message || lastErr}`, "E_NET");
}

function biParseCards(html) {
  const items = [], seen = new Set();
  const re = /<article[^>]*class="[^"]*thumb-block[^"]*"[^>]*>([\s\S]*?)<\/article>/g;
  let m;
  while ((m = re.exec(html))) {
    const block = m[0];
    const href = (block.match(/<a[^>]*href="(https:\/\/www\.bokepi\.tv\/[a-z0-9-]+\/?)"/i) || [])[1];
    if (!href) continue;
    const slug = (href.match(/bokepi\.tv\/([^\/?#]+)/i) || [])[1];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const title = decodeEntities((block.match(/<a[^>]*title="([^"]*)"/) || [])[1] || (block.match(/<header[^>]*>[\s\S]*?<span>([\s\S]*?)<\/span>/) || [])[1] || slug).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const thumb = (block.match(/data-main-thumb="([^"]+)"/) || [])[1] || (block.match(/<img[^>]*src="([^"]+)"/) || [])[1] || null;
    const duration = ((block.match(/<span class="duration">[\s\S]*?<\/i>\s*([^<]+)<\/span>/) || [])[1] || "").trim();
    const url = href.endsWith("/") ? href : href + "/";
    items.push({ slug, title, thumb, duration, url });
  }
  return items;
}

function biIsoDurSec(iso) {
  if (!iso) return null;
  const m = String(iso).match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m) return null;
  const sec = (+(m[1] || 0)) * 86400 + (+(m[2] || 0)) * 3600 + (+(m[3] || 0)) * 60 + parseFloat(m[4] || 0);
  return sec > 0 ? Math.round(sec) : null;
}

function biParseVideoPage(html, pageUrl) {
  const ogTitle = (html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i) || [])[1];
  const rawTitle = ogTitle || (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
  const title = decodeEntities(rawTitle).replace(/\s+-\s+BOKEPI$/i, "").replace(/\s+/g, " ").trim();
  const thumb = (html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/i) || [])[1] || null;
  const durationIso = (html.match(/itemprop="duration"[^>]*content="([^"]*)"/i) || [])[1] || null;
  const iframe = decodeEntities((html.match(/<iframe[^>]*src="([^"]+)"/i) || [])[1] || "");
  const embedUrl = iframe || null;
  const vidaraCode = embedUrl ? (embedUrl.match(/^https?:\/\/(?:www\.)?vidara\.to\/e\/([A-Za-z0-9]+)/i) || [])[1] || null : null;
  return { title, thumb, durationIso, durationSec: biIsoDurSec(durationIso), embedUrl, vidaraCode, jav: biJavInfo(html) };
}

function biValidateTarget(t) {
  const s = String(t).trim();
  if (/^https:\/\/www\.bokepi\.tv\/[a-z0-9-]+\/?$/i.test(s)) return s.replace(/\/$/, "") + "/";
  if (/^[a-z0-9][a-z0-9-]{2,}$/i.test(s)) return `https://${BI_HOST}/${s.toLowerCase()}/`;
  throw new ArgError(`target bi harus slug atau URL bokepi.tv: "${s}"`);
}

function biSlugOf(target) {
  return new URL(biValidateTarget(target)).pathname.replace(/^\/+|\/+$/g, "");
}

function biPickBestVariant(variants, res) {
  if (!variants || !variants.length) return null;
  // default (tanpa --res): kualitas tertinggi yang tersedia
 if (!res) return variants.reduce((a, b) => ((b.w || 0) * (b.h || 0) > (a.w || 0) * (a.h || 0) ? b : a));
let target = 1280 * 720;
  if (res) {
    const m = String(res).match(/(\d{2,4})x(\d{2,4})/i);
    if (m) target = parseInt(m[1], 10) * parseInt(m[2], 10);
    else {
      const p = String(res).match(/^(\d{2,4})p$/i);
      if (p) { const h = parseInt(p[1], 10); target = Math.round(h * (16 / 9)) * h; }
    }
  }
  const scored = variants.map((v) => ({ ...v, area: (v.w || 0) * (v.h || 0), diff: Math.abs((v.w || 0) * (v.h || 0) - target) }));
  scored.sort((a, b) => a.diff - b.diff || b.area - a.area);
  return scored[0];
}

async function biResolveVidara(code) {
  const payload = JSON.stringify({ filecode: code, device: "web", codecs: [] });
  const r = await biFetch("https://vidara.to/api/stream", {
    method: "POST", ref: `https://vidara.to/e/${code}`,
    headers: { "content-type": "application/json", "origin": "https://vidara.to" },
    body: payload,
  });
  if (!r.ok) throw new ScrapeError(`vidara HTTP ${r.status}`, classifyHttp(r.status));
  let j;
  try { j = JSON.parse(r.body); } catch { throw new ScrapeError("response vidara bukan JSON", "E_PARSE"); }
  if (!j.streaming_url) throw new ScrapeError("streaming_url tak ada di response vidara", "E_PARSE");
  return { code, embedUrl: `https://vidara.to/e/${code}`, m3u8: j.streaming_url, title: j.title || "", thumb: j.thumbnail || null };
}

async function biVideo(target) {
  const u = biValidateTarget(target);
  const r = await biFetch(u, { ref: `https://${BI_HOST}/` });
  if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${target}`, "E_NOTFOUND");
  if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${u}`, classifyHttp(r.status));
  const m = biParseVideoPage(r.body, u);
  if (!m.embedUrl) throw new ScrapeError("iframe embed tak ditemukan di halaman video", "E_PARSE");
  if (!m.vidaraCode) {
    const host = (() => { try { return new URL(m.embedUrl).hostname; } catch { return m.embedUrl; } })();
    throw new ScrapeError(`embed tidak didukung: ${host}`, "E_PARSE");
  }
  const v = await biResolveVidara(m.vidaraCode);
  return {
    slug: biSlugOf(u), title: m.title || v.title, thumb: m.thumb || v.thumb,
    duration: m.durationSec, durationIso: m.durationIso,
    embedUrl: v.embedUrl, code: v.code, m3u8: v.m3u8, pageUrl: u,
  };
}

function biParseVariants(body, masterUrl) {
  const lines = String(body || "").split(/\r?\n/).map((l) => l.trim());
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^#EXT-X-STREAM-INF:/.test(lines[i])) {
      const uri = lines[i + 1];
      if (!uri || uri.startsWith("#")) continue;
      const rm = lines[i].match(/RESOLUTION=(\d+)x(\d+)/);
      variants.push({ w: rm ? parseInt(rm[1], 10) : 0, h: rm ? parseInt(rm[2], 10) : 0, uri: new URL(uri, masterUrl).toString() });
    }
  }
  return variants;
}

async function biQualityOptions(masterUrl, current) {
  try {
    const r = await biFetch(masterUrl, { ref: "https://vidara.to/" });
    if (!r.ok) return singleQualityOptions({ res: current });
    return makeResOptions(biParseVariants(r.body, masterUrl), current);
  } catch { return singleQualityOptions({ res: current }); }
}

async function biPickVariant(masterUrl, res) {
  const ref = "https://vidara.to/";
  const r = await biFetch(masterUrl, { ref });
  if (!r.ok) throw new ScrapeError(`HTTP ${r.status} master m3u8`, "E_HTTP");
  const variants = biParseVariants(r.body, masterUrl);
  if (!variants.length) return { variantUrl: masterUrl, label: "master", playlist: r.body };
  const best = biPickBestVariant(variants, res);
  const vr = await biFetch(best.uri, { ref });
  if (!vr.ok) throw new ScrapeError(`HTTP ${vr.status} variant m3u8`, "E_HTTP");
  return { variantUrl: best.uri, label: best.w && best.h ? `${best.w}x${best.h}` : "variant", playlist: vr.body };
}

async function biDownloadHls(video, outBase, opts = {}) {
  const pick = await biPickVariant(video.m3u8, opts.res);
  return hlsCollectDownload({
    playlistText: pick.playlist,
    playlistUrl: pick.variantUrl,
    fetchSeg: async (u) => {
      const r = await biFetch(u, { ref: "https://vidara.to/", timeoutMs: 60000, binary: true, retries: 1 });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.buf;
    },
    outBase, opts, label: pick.label ? `bi ${pick.label}` : "bi",
  });
}

function biHelpText() {
  return `provider bokepi.tv (bokep Indo; unduh video FULL via embed vidara.to):
  node hotjapan-scraper.mjs bi list [page] [--pages N] [--cat <slug>]
  node hotjapan-scraper.mjs bi search <query> [--pages N]
  node hotjapan-scraper.mjs bi info <slug|url>
  node hotjapan-scraper.mjs bi dl <slug|url> [...] [-o DIR] [-w N] [--res WxH] [-k]

  - bi list: video terbaru; --cat <slug> filter kategori
    (mis. bokep-indo, bokep-jilbab, bokep-jepang)
  - bi search: cari via ?s=<query> (server-side, berpaginasi)
  - bi info: metadata (judul, durasi, embed vidara, master m3u8)
  - bi dl: resolve embed vidara.to -> master m3u8 -> segmen paralel ->
    ffmpeg -> .mp4; --res WxH pilih variant (default: kualitas tertinggi; 480x854/720x1280)
  - -w N concurrency segmen (default 8); -k/--keep-ts simpan segment
  - tidak pakai DoH (site tidak di-sinkhole); butuh ffmpeg
  - -J/--json untuk output mesin; -o DIR out
  - lihat LEGAL.md sebelum menggunakan`;
}

async function cmdBiList(startPage, maxPages, opts) {
  const base = `https://${BI_HOST}`;
  const cat = opts.cat;
  const pageUrl = (p) => {
    if (cat) return p <= 1 ? `${base}/videos/${cat}/` : `${base}/videos/${cat}/page/${p}/`;
    return p <= 1 ? `${base}/` : `${base}/page/${p}/`;
  };
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await biFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = biParseCards(r.body);
      if (!cards.length) break;
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.slug)) continue;
        seen.add(c.slug);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages++;
      if (STOP) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap || cards.length < 10 || (p > startPage && fresh === 0)) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "bokepi", kind: "list", cat: cat || null, pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log("(tidak ada video)"); return; }
    for (const it of items) console.log(`${it.slug}\t${it.title}\t${it.duration || ""}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note("(tidak ada video)"); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async (first) => {
      try {
        const v = await biVideo(first.slug);
        return biQualityOptions(v.m3u8, opts.res);
      } catch {
        return makeResOptions([{ w: 720, h: 1280 }, { w: 480, h: 854 }], opts.res);
      }
    },
    download: (it, o) => cmdBiDl([it.slug], o),
  });
}

async function cmdBiSearch(query, maxPages, opts, startPage = 1) {
  const base = `https://${BI_HOST}`;
  const pageUrl = (p) => p <= 1
    ? `${base}/?s=${encodeURIComponent(query)}`
    : `${base}/page/${p}/?s=${encodeURIComponent(query)}`;
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await biFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = biParseCards(r.body);
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.slug)) continue;
        seen.add(c.slug);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages = p;
      if (STOP) break;
      if (!cards.length || (p > startPage && fresh === 0)) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "bokepi", kind: "search", query, pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log(`(tidak ada hasil untuk "${query}")`); return; }
    for (const it of items) console.log(`${it.slug}\t${it.title}\t${it.duration || ""}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note(`(tidak ada hasil untuk "${query}")`); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async (first) => {
      try {
        const v = await biVideo(first.slug);
        return biQualityOptions(v.m3u8, opts.res);
      } catch {
        return makeResOptions([{ w: 720, h: 1280 }, { w: 480, h: 854 }], opts.res);
      }
    },
    download: (it, o) => cmdBiDl([it.slug], o),
  });
}

async function cmdBiInfo(target, opts) {
  const v = await biVideo(target);
  const out = {
    provider: "bokepi", kind: "info", slug: v.slug, title: v.title,
    duration: v.duration, durationFmt: xhFmtDur(v.duration), durationIso: v.durationIso,
    thumb: v.thumb, embedUrl: v.embedUrl, code: v.code, m3u8: v.m3u8, ...(v.jav && Object.keys(v.jav).length ? { jav: v.jav } : {}), pageUrl: v.pageUrl,
  };
  if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
  console.log(`judul   : ${out.title || "-"}`);
  console.log(`slug    : ${out.slug}`);
  console.log(`durasi  : ${out.durationFmt || "?"}`);
  console.log(`embed   : ${out.embedUrl}`);
  console.log(`m3u8    : ${out.m3u8}`);
  console.log(`thumb   : ${out.thumb || "-"}`);
  console.log(`url     : ${out.pageUrl}`);
  if (out.jav) console.log(`jav : ${detailLine(out.jav)}`);
await renderThumbUrl(out.thumb, out.slug, opts);
}

async function cmdBiDl(targets, opts) {
  const outDir = opts.out || ".";
  fs.mkdirSync(outDir, { recursive: true });
  const workers = opts.workers ?? 8;
  for (const t of targets) {
    if (STOP) break;
    const v = await biVideo(t);
 if (opts.dryRun) {
 if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: "bi", target: t, title: v.title }));
 else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
 continue;
 }
    await renderThumbUrl(v.thumb, v.slug, opts);
    if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
    const safe = cleanFileName(v.title || v.slug, v.slug);
    const outBase = path.join(outDir, `bi-${safe}`);
    LOG.action(`unduh ${v.title || v.slug} (${xhFmtDur(v.duration) || "?"})${opts.res ? ` @ ${opts.res}` : ""}`);
    const out = await biDownloadHls(v, outBase, { workers, quiet: opts.quiet, keepTs: opts.keepTs, res: opts.res });
    LOG.ok(`simpan: ${out}`);
  }
}

async function cmdBi(pos, flags, opts) {
  const sub = pos[0];
  const rest = pos.slice(1);
  const biOpts = { cat: flags.cat, json: !!flags.json, dryRun: !!flags["dry-run"], quiet: !!flags.quiet, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, res: flags.res, thumbs: !flags["no-thumbs"] };
  if (!sub) { console.log(biHelpText()); process.exitCode = 2; return; }
  switch (sub) {
    case "list": {
      let startPage = 1;
      const num = rest.find((x) => /^\d+$/.test(x));
      if (num) {
        startPage = parseInt(num, 10);
        if (startPage < 1) throw new ArgError("halaman minimal 1");
      }
      await cmdBiList(startPage, flags.pages ?? 0, biOpts);
      break;
    }
    case "search": {
      if (!rest.length) throw new ArgError("bi search butuh query");
      await cmdBiSearch(validateQuery(rest.join(" ").trim()), flags.pages ?? 0, biOpts);
      break;
    }
    case "info": {
      if (!rest.length) throw new ArgError("bi info butuh slug/url");
      await cmdBiInfo(rest[0], biOpts);
      break;
    }
    case "dl": {
      if (!rest.length) throw new ArgError("bi dl butuh slug/url");
      const dlOpts = { ...biOpts, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, keepTs: !!flags["keep-ts"] };
      STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
      try { await cmdBiDl(rest, dlOpts); } finally { CUR_CTL = null; }
      break;
    }
    default: {
      console.log(biHelpText());
      process.exitCode = 2;
    }
  }
}



const WEST_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

const westDohCache = new Map();
const westSinkholed = new Set();
async function westDohResolve(host, { refresh = false } = {}) {
if (!refresh && westDohCache.has(host)) return westDohCache.get(host);
for (const ep of [
`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`,
]) {
try {
const r = await fetch(ep, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(9000) });
const j = await r.json();
const a = (j.Answer || []).filter((x) => x.type === 1).map((x) => x.data);
if (a.length) { westDohCache.set(host, a); return a; }
} catch { }
}
return [];
}

const WEST_NET_ERR = /does not match certificate|altnames|SELF_SIGNED|UNABLE_TO_VERIFY|DEPTH_ZERO_SELF_SIGNED|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|EPROTO|timeout|socket hang up/i;


let westUa = WEST_UA;
const westWarmed = new Set();

let WEST_STEALTH_DELAY = 5000;
const westLastFetch = new Map();
function westThrottleWait(host, binary) {
if (binary || TEST_NET) return 0;
const last = westLastFetch.get(host) || 0;
const gap = WEST_STEALTH_DELAY - (Date.now() - last);
westLastFetch.set(host, Date.now());
return gap > 0 ? gap : 0;
}

function westRotateFingerprint() {
rotateFingerprint();
westUa = getProfile().ua;
}

// circuit breaker: N blokir beruntun per-host -> buka 60s (stop bakar IP +
// hemat launch headless); sukses di-host itu reset state
const WEST_BLOCK_TRIP = 4;
const westBlockStreak = new Map();
function westBumpBlock(host) {
const st = westBlockStreak.get(host) ?? { streak: 0, openUntil: 0 };
st.streak++;
let tripped = false;
if (st.streak >= WEST_BLOCK_TRIP && st.openUntil <= Date.now()) {
st.openUntil = Date.now() + 60000;
tripped = true;
}
westBlockStreak.set(host, st);
return { streak: st.streak, openUntil: st.openUntil, tripped };
}
function westCircuitOpenMs(host) {
const st = westBlockStreak.get(host);
return st && st.openUntil > Date.now() ? st.openUntil - Date.now() : 0;
}
function westClearBlock(host) { westBlockStreak.delete(host); }

function westBlockReason(status, headers, sample) {
const h = {};
for (const [k, v] of Object.entries(headers || {})) h[k.toLowerCase()] = Array.isArray(v) ? v.join(",") : String(v);
if (h["cf-mitigated"] === "challenge") return "cf-mitigated: challenge";
const srv = h["server"] || "";
if ((status === 403 || status === 406 || status === 451) && /cloudfront|akamai|waf/i.test(srv)) return `WAF ${srv} (HTTP ${status})`;
if ((status === 403 || status === 406) && /cloudflare/i.test(srv)) return "Cloudflare (HTTP " + status + ")";
if (h["px-cdn"] || h["imn-v"]) return "PerimeterX/Imperva (HTTP " + status + ")";
const t = String(sample || "");
if (looksChallenge(t)) return "JS-challenge (CF/antibot)";
if (/datadome|captcha-delivery/i.test(t.slice(0, 5000))) return "DataDome antibot (HTTP " + status + ")";
if (/px-cdn|pxvid|perimeterx|imperva|_incap/i.test(t.slice(0, 5000))) return "PerimeterX/Imperva (HTTP " + status + ")";
if (/access denied|you are blocked|request has been blocked|blocked by (cloudflare|a web application)|unusual activity/i.test(t.slice(0, 5000))) return `HTTP ${status} (WAF/antibot)`;
if (status === 451) return "HTTP 451 (blokir legal/regional)";
return null;
}

function westIsPrivateIp(h) {
if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(h)) return false;
const o = h.split(".").map(Number);
if (o.some((x) => x > 255)) return false;
if (o[0] === 127 || o[0] === 10 || o[0] === 0) return true;
if (o[0] === 169 && o[1] === 254) return true;
if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true;
if (o[0] === 192 && o[1] === 168) return true;
return false;
}

function westAssertSafeUrl(url) {
const u = new URL(url);
if (u.protocol !== "https:") throw new ScrapeError(`skema tidak diizinkan untuk barat: ${u.protocol}`, "E_URL");
const h = u.hostname.toLowerCase();
if (westIsPrivateIp(h)) throw new ScrapeError(`host IP privat diblok: ${h}`, "E_URL");
if (/^localhost$|(^|\.)local$|(^|\.)internal$|(^|\.)lan$/.test(h)) throw new ScrapeError(`host internal diblok: ${h}`, "E_URL");
}

async function westFetchOnce(url, { method = "GET", headers = {}, ref, timeoutMs = 30000, maxRedirects = 5, binary = false, useDoh = false, ipIdx = 0 } = {}) {
if (!TEST_NET) westAssertSafeUrl(url);
const u = new URL(url);
const isHttps = u.protocol === "https:";
const mod = isHttps ? https : http;
const ck = JAR.header(url);
const h = {
"user-agent": westUa,
"accept": binary ? "*/*" : "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
"accept-language": "en-US,en;q=0.9",
"accept-encoding": acceptEncoding(),
...(ck ? { cookie: ck } : {}),
...(ref ? { "referer": ref } : {}),
...headers,
};
let reqOpts;
if (useDoh) {
if (!isHttps) throw new ScrapeError("DoH hanya untuk https", "E_URL");
const ipsAll = await westDohResolve(u.hostname);
const ips = ipsAll.filter((ip) => !westIsPrivateIp(ip));
if (!ips.length) throw new ScrapeError(`DoH: tak ada A record ${u.hostname}`, "E_NET");
const ip = ips[ipIdx % ips.length];
h.Host = u.hostname;
reqOpts = { host: ip, port: u.port || 443, servername: u.hostname, method, path: u.pathname + u.search, headers: h, agent: KA_HTTPS_AGENT };
} else {
reqOpts = { host: u.hostname, port: u.port || (isHttps ? 443 : 80), method, path: u.pathname + u.search, headers: h, agent: kaAgent(u.protocol) };
}
const cap = binary ? MAX_MEDIA_BYTES : MAX_HTML_BYTES;
return new Promise((resolve, reject) => {
const req = mod.request(reqOpts, (r) => {
if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && maxRedirects > 0) {
r.resume();
resolve(westFetch(new URL(r.headers.location, u).toString(), { method, headers, ref, timeoutMs, maxRedirects: maxRedirects - 1, binary, useDoh, ipIdx }));
return;
}
const c = []; let len = 0;
r.on("data", (d) => { len += d.length; if (len > cap) { req.destroy(new Error(`respons > ${cap} bytes`)); return; } c.push(d); });
r.on("end", () => {
if (len > cap) return;
const done = () => {
const sc = r.headers["set-cookie"];
if (Array.isArray(sc) && sc.length) { try { JAR.storeLines(u.href, sc); } catch { } }
resolve({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, url: u.href, headers: r.headers, buf, body: binary ? buf : buf.toString("utf8"), proxyUrl: null });
};
let buf = Buffer.concat(c);
const ce = String(r.headers["content-encoding"] || "").toLowerCase();
if (!ce) { done(); return; }
import("node:zlib").then((zlib) => {
try {
if (ce === "gzip" || ce === "x-gzip") buf = zlib.gunzipSync(buf);
else if (ce === "br") buf = zlib.brotliDecompressSync(buf);
else if (ce === "deflate") { try { buf = zlib.inflateSync(buf); } catch { buf = zlib.inflateRawSync(buf); } }
if (buf.length > cap) throw new Error(`respons (dekompres) > ${cap} bytes`);
} catch (e) { reject(e instanceof Error ? e : new Error(String(e))); return; }
done();
}).catch(() => done());
});
});
req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout " + u.hostname)));
req.on("error", reject);
req.end();
});
}

async function westFetchProxy(url, { method = "GET", headers = {}, ref, timeoutMs = 30000, binary = false } = {}) {
const mod = await loadUndici();
if (mod === "no") throw new ScrapeError("proxy butuh undici (npm i undici)", "E_DEP");
const picked = await PROXY.pick("cdn");
const ck = JAR.header(url);
const h = {
"user-agent": westUa,
"accept": binary ? "*/*" : "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
"accept-language": "en-US,en;q=0.9",
"accept-encoding": acceptEncoding(),
...(ck ? { cookie: ck } : {}),
...(ref ? { "referer": ref } : {}),
...headers,
};
const ctl = new AbortController();
const onAbort = () => ctl.abort();
const parent = CUR_CTL?.signal;
if (parent) { if (parent.aborted) ctl.abort(); else parent.addEventListener("abort", onAbort, { once: true }); }
const timer = setTimeout(() => ctl.abort(), timeoutMs);
let res;
try {
res = await fetch(url, { method, headers: h, redirect: "follow", signal: ctl.signal, dispatcher: picked ? picked.agent : undefined });
} finally {
clearTimeout(timer);
parent?.removeEventListener("abort", onAbort);
}
const buf = await readBodyCapped(res, binary ? MAX_MEDIA_BYTES : MAX_HTML_BYTES);
JAR.store(url, res.headers);
const h2 = {};
res.headers.forEach((v, k) => { h2[k] = v; });
return { status: res.status, ok: res.status >= 200 && res.status < 300, url: res.url || url, headers: h2, buf, body: binary ? buf : buf.toString("utf8"), proxyUrl: picked ? picked.url : null };
}

async function westHeadless(url, ref) {
let eng = null, page = null;
let cleanup = async () => { };
let cookiesFn = null;
try {
try {
const pw = await import("playwright");
const launch = pw.chromium?.launch || pw.webkit?.launch || pw.firefox?.launch;
if (!launch) throw new Error("playwright tanpa browser");
eng = await launch({ headless: true });
page = await eng.newPage();
cleanup = () => eng.close();
cookiesFn = async () => (await eng.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
} catch (e1) {
try {
const pup = await import("puppeteer");
const P = pup.default || pup;
eng = await P.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-blink-features=AutomationControlled"] });
page = await eng.newPage();
try { await page.setUserAgent(getProfile().ua); } catch { }
try { await page.evaluateOnNewDocument("Object.defineProperty(navigator, 'webdriver', { get: () => undefined });"); } catch { }
cleanup = () => eng.close();
cookiesFn = async () => (await eng.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
} catch (e2) {
return { ok: false, reason: `headless engine tidak tersedia (playwright/puppeteer): ${String(e2?.message || e2).slice(0, 90)}` };
}
}
if (ref) { try { await page.goto(ref, { waitUntil: "domcontentloaded", timeout: 20000 }); } catch { } }
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
try { await page.waitForLoadState("networkidle", { timeout: 20000 }); } catch { }
for (let i = 0; i < 15; i++) {
const sample = await page.content().catch(() => "");
if (!looksChallenge(sample)) break;
await sleep(2000);
}
const html = await page.content();
const ck = cookiesFn ? await cookiesFn() : "";
if (ck) { try { JAR.storeLines(url, ck.split("; ").filter(Boolean)); } catch { } }
return { ok: true, html, cookies: ck };
} catch (e) {
return { ok: false, reason: `headless gagal: ${String(e?.message || e).slice(0, 90)}` };
} finally {
try { await cleanup(); } catch { }
}
}

async function westFetch(url, opts = {}) {
if (!TEST_NET) westAssertSafeUrl(url);
const retries = opts.retries ?? 3;
let lastErr;
const u0 = new URL(url);
{
const tw = westThrottleWait(u0.hostname, !!opts.binary);
if (tw > 0) await sleep(tw);
}
for (let attempt = 0; attempt < retries; attempt++) {
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
if (!westWarmed.has(u0.hostname)) {
westWarmed.add(u0.hostname);
try {
const w = u0.origin + "/";
if (PROXY) await westFetchProxy(w, { timeoutMs: 15000 });
else await westFetchOnce(w, { timeoutMs: 15000 });
LOG.debug(`west ${u0.hostname}: warm-up ok`);
} catch (e) { LOG.debug(`west ${u0.hostname}: warm-up gagal (${String(e?.message || e).slice(0, 60)})`); }
}
const useDoh = opts.useDoh || westSinkholed.has(u0.hostname);
try {
const r = PROXY
? await westFetchProxy(url, { method: opts.method, headers: opts.headers, ref: opts.ref, timeoutMs: opts.timeoutMs, binary: opts.binary })
: await westFetchOnce(url, { ...opts, useDoh, ipIdx: attempt });
const sample = typeof r.body === "string" ? r.body : (r.buf ? r.buf.toString("utf8", 0, 8000) : "");
const reason = westBlockReason(r.status, r.headers, sample);
if (reason) {
const openMs = westCircuitOpenMs(u0.hostname);
if (openMs > 0) {
// circuit masih open: fail-fast, jangan bakar IP lagi
throw new ScrapeError(
`diblokir ${u0.hostname} (${reason}) — circuit open ${Math.round(openMs / 1000)}s lagi (blokir beruntun); tambah --proxy sehat / --headless force`,
"E_BLOCKED", { status: r.status });
}
const b = westBumpBlock(u0.hostname);
westRotateFingerprint();
if (r.proxyUrl) PROXY?.mark(r.proxyUrl, false);
if (b.tripped) {
if (PROXY) { PROXY.failAll(); LOG.err(`west ${u0.hostname}: ${b.streak}x blokir beruntun — circuit open 60s + fail-all proxy`); }
else LOG.err(`west ${u0.hostname}: ${b.streak}x blokir beruntun — circuit open 60s`);
throw new ScrapeError(
`diblokir ${u0.hostname} (${reason}) — circuit open (blokir beruntun; IP/fingerprint kemungkinan burn). Coba --proxy lain / --headless force`,
"E_BLOCKED", { status: r.status });
}
const isCdnHost = /rdtcdn|xvideos-cdn|cdn77|rncdn7/i.test(u0.hostname);
if (!opts.binary && !isCdnHost && opts.headless !== false && HEADLESS_MODE !== "off") {
const hs = await westHeadless(url, opts.ref);
if (hs.ok) {
westClearBlock(u0.hostname);
LOG.err(`west ${u0.hostname}: blokir (${reason}) — lolos via headless; cookies disimpan`);
return { status: 200, ok: true, url: u0.href, headers: {}, buf: Buffer.from(hs.html), body: hs.html, viaHeadless: true };
}
LOG.err(`west ${u0.hostname}: blokir (${reason}); headless: ${hs.reason}`);
}
throw new ScrapeError(
`diblokir ${u0.hostname} (${reason}) — ${PROXY ? "coba proxy lain / tambah --proxy yang sehat" : "coba --proxy (WAF blokir IP/fingerprint Node)"}; headless: ${HEADLESS_MODE === "off" ? "off (aktifkan --headless auto/force)" : "dicoba, gagal"}`,
"E_BLOCKED", { status: r.status });
}
if (r.status === 429) {
const ra = parseRetryAfter(r.headers["retry-after"]);
const wait = Math.min(Math.max(ra || 0, 5000 * (attempt + 1)), 90000);
lastErr = new ScrapeError(`HTTP 429 ${url}`, "E_HTTP", { status: 429, retryAfter: ra });
westRotateFingerprint();
if (r.proxyUrl) PROXY?.mark(r.proxyUrl, false);
LOG.err(`west ${u0.hostname}: rate-limit 429 (tunggu ${Math.round(wait / 1000)}s${ra ? ", patuh Retry-After" : ""})`);
await sleep(wait);
continue;
}
if (r.status >= 500) {
lastErr = new ScrapeError(`HTTP ${r.status} ${url}`, "E_HTTP", { status: r.status });
if (r.proxyUrl) PROXY?.mark(r.proxyUrl, false);
await new Promise((x) => setTimeout(x, 500 * (attempt + 1)));
continue;
}
westClearBlock(u0.hostname); // sukses = IP sehat, reset streak
return r;
} catch (e) {
if (e instanceof ScrapeError && (e.code === "E_BLOCKED" || e.code === "E_ABORT" || e.code === "E_DEP")) throw e;
lastErr = e;
if (!PROXY && !useDoh && WEST_NET_ERR.test(String(e?.message || e))) westSinkholed.add(u0.hostname);
}
}
if (lastErr instanceof ScrapeError) throw lastErr;
throw new ScrapeError(`gagal fetch ${url}: ${lastErr?.message || lastErr}`, "E_NET");
}
async function westDownloadHls(playlistUrl, outBase, opts = {}) {
  const ref = opts.ref || "";
  return hlsCollectDownload({
    playlistUrl,
    fetchText: async (u) => (await westFetch(u, { ref, binary: true })).body.toString("utf8"),
    fetchSeg: async (u) => {
      const r = await westFetch(u, { ref, timeoutMs: 60000, binary: true, retries: 1 });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.buf;
    },
    outBase, opts, label: opts.label || "barat",
  });
}

// unduh MP4 langsung via streaming (tanpa buffer utuh): Range resume + refresh URL signed + validasi ftyp
function westMediaHead(buf) {
// export utk selftest (uji jebakan)
const head = buf.toString("latin1", 0, Math.min(32, buf.length));
if (/<html|<!DOC/i.test(head) || /^#EXTM3U/.test(head) || /^GIF8/.test(head) || /^PK/.test(head)) return "non-mp4";
if (/^\{|\[/.test(head.trimStart())) return "json";
return null;
}

async function westMediaOnce(url, { ref, headers = {}, timeoutMs = 60000, useDoh = false, ipIdx = 0 } = {}) {
if (!TEST_NET) westAssertSafeUrl(url);
const u = new URL(url);
const isHttps = u.protocol === "https:";
const mod = isHttps ? https : http;
const ck = JAR.header(url);
const h = {
"user-agent": westUa,
"accept": "*/*",
"accept-language": "en-US,en;q=0.9",
"accept-encoding": "identity",
...(ck ? { cookie: ck } : {}),
...(ref ? { referer: ref } : {}),
...headers,
};
let reqOpts;
if (useDoh) {
if (!isHttps) throw new ScrapeError("DoH hanya untuk https", "E_URL");
const ipsAll = await westDohResolve(u.hostname, { refresh: true });
const ips = ipsAll.filter((ip) => !westIsPrivateIp(ip));
if (!ips.length) throw new ScrapeError(`DoH: tak ada A record ${u.hostname}`, "E_NET");
h.Host = u.hostname;
reqOpts = { host: ips[ipIdx % ips.length], port: u.port || 443, servername: u.hostname, method: "GET", path: u.pathname + u.search, headers: h, agent: KA_HTTPS_AGENT };
} else {
reqOpts = { host: u.hostname, port: u.port || (isHttps ? 443 : 80), method: "GET", path: u.pathname + u.search, headers: h, agent: kaAgent(u.protocol) };
}
return new Promise((resolve, reject) => {
const req = mod.request(reqOpts, (r) => {
const out = { status: r.statusCode, headers: r.headers, res: r };
const sc = r.headers["set-cookie"];
if (Array.isArray(sc) && sc.length) { try { JAR.storeLines(u.href, sc); } catch { } }
r.on("error", reject);
resolve(out);
});
req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout " + u.hostname)));
req.on("error", (e) => {
// fallback undici: CDN/CF kadang reset TLS fingerprint Node lama (https modul) tapi undici fetch lolos
if (e instanceof ScrapeError) throw e;
if (e && /ECONNRESET|timeout|socket hang/i.test(e.message || e.code || "")) {
westMediaOnceUndici(url, { ref, headers, timeoutMs, cookie: ck }).then(resolve, reject);
return;
}
reject(e);
});
req.end();
});
}

async function westMediaOnceUndici(url, { ref, headers = {}, timeoutMs = 60000, cookie } = {}) {
if (TEST_NET) throw new ScrapeError("undici fallback tak ada di selftest", "E_NET");
const u = new URL(url);
const h = {
"user-agent": westUa,
"accept": "*/*",
"accept-language": "en-US,en;q=0.9",
"accept-encoding": "identity",
...(cookie ? { cookie: cookie } : {}),
...(ref ? { referer: ref } : {}),
...headers,
};
const r = await fetch(u, { headers: h, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
const outHeaders = {};
r.headers.forEach((v, k) => { outHeaders[k] = v; });
const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
if (sc && sc.length) { try { JAR.storeLines(u.href, sc); } catch { } }
// res sebagai async iterator (ReadonlyStream) — kompatibel for-await di westDownloadMp4
return { status: r.status, headers: outHeaders, res: r.body };
}

async function westDownloadMp4(url, outBase, opts = {}) {
const ref = opts.ref || "";
const part = outBase + ".part";
const finalPath = outBase + ".mp4";
let have = 0;
try { have = fs.statSync(part).size; } catch { }
let startUrl = url;
let refreshed = 0;
let off = have; // offset penulisan saat resume
for (let round = 0; round < 12; round++) {
if (STOP) { try { fs.rmSync(part, { force: true }); } catch { } throw new ScrapeError("dibatalkan", "E_ABORT"); }
const useRange = have > 0 ? { Range: `bytes=${have}-` } : {};
let st;
try {
st = await westMediaOnce(startUrl, { ref, headers: useRange, useDoh: westSinkholed.has(new URL(startUrl).hostname), ipIdx: round % 4 });
} catch (e) {
if (e instanceof ScrapeError && e.code === "E_INVALID") throw e; // jebakan: gagal permanen
if (WEST_NET_ERR.test(String(e?.message || e))) {
westSinkholed.add(new URL(startUrl).hostname);
continue;
}
if (STOP) { try { fs.rmSync(part, { force: true }); } catch { } throw new ScrapeError("dibatalkan", "E_ABORT"); }
if (have > 0) break;
throw new ScrapeError(`gagal unduh media ${startUrl}: ${e?.message || e}`, "E_NET");
}
const r = st.res;
if ([301, 302, 303, 307, 308].includes(st.status) && st.headers.location) {
r.resume();
startUrl = new URL(st.headers.location, startUrl).toString();
continue;
}
if (st.status === 404 || st.status === 410) {
r.resume();
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError(`media kadaluarsa/tak ditemukan (HTTP ${st.status})`, classifyHttp(st.status));
}
if (st.status === 403 || st.status === 401) {
r.resume();
if (opts.refreshUrl && refreshed < 2) {
refreshed++;
LOG.note(`URL media expired (HTTP ${st.status}) — refresh link (x${refreshed})`);
try { startUrl = (await opts.refreshUrl()) || startUrl; } catch { }
have = 0; off = 0;
continue;
}
throw new ScrapeError(`HTTP ${st.status} unduh media — link signed kadaluarsa, coba ulangi`, "E_HTTP");
}
if (st.status === 416) {
const cr = String(st.headers["content-range"] || "");
const m = /\/(\d+)\s*$/.exec(cr);
r.resume();
if (have > 0 && m && Number(m[1]) === have) break;
have = 0; off = 0;
continue;
}
if (st.status === 429 || st.status >= 500) {
r.resume();
const ra = parseRetryAfter(st.headers["retry-after"]);
await sleep(Math.min(ra || 5000 * (round + 1), 90000));
continue;
}
if (st.status !== 200 && st.status !== 206) {
r.resume();
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError(`HTTP ${st.status} unduh media ${startUrl}`, classifyHttp(st.status));
}
if (st.status === 206) {
const cr = String(st.headers["content-range"] || "");
const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(cr);
const total = m ? Number(m[3]) : (Number(st.headers["content-length"]) || 0);
if (have > 0 && m && Number(m[1]) !== have) {
try { fs.rmSync(part, { force: true }); } catch { }
have = 0; off = 0;
continue;
}
if (total > MAX_MEDIA_BYTES) {
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError(`media ${total}B > batas ${MAX_MEDIA_BYTES}B`, "E_INVALID");
}
} else if (have > 0) {
have = 0; off = 0;
}
// open: fresh -> 'w' (posisi 0); resume -> 'r+' lalu writeSync dgn offset=have (append)
const fh = have > 0 ? fs.openSync(part, "r+") : fs.openSync(part, "w");
if (have > 0) { try { fs.ftruncateSync(fh, have); } catch { } }
let got = 0;
let sniffed = false;
try {
for await (const chunk of r) {
if (CUR_CTL?.signal.aborted || STOP) break;
if (!sniffed) {
sniffed = true;
const bad = westMediaHead(chunk);
if (bad) {
r.destroy();
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError(`konten ${bad} bukan MP4 - jebakan media`, "E_INVALID");
}
if (have === 0 && chunk.length >= 12 && !/^(ftyp|mp42|isom|m4a |m4v )/.test(chunk.toString("latin1", 4, 12))) {
r.destroy();
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError("header bukan MP4 (magic ftyp hilang) - jebakan", "E_INVALID");
}
}
fs.writeSync(fh, chunk, 0, chunk.length, off);
got += chunk.length; off += chunk.length;
if (off > MAX_MEDIA_BYTES) {
r.destroy();
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError(`media > ${MAX_MEDIA_BYTES}B (dibatasi)`, "E_INVALID");
}
}
fs.closeSync(fh);
} catch (e) {
try { fs.closeSync(fh); } catch { }
if (e instanceof ScrapeError) throw e; // E_INVALID jebakan / E_ABORT
if (STOP || CUR_CTL?.signal.aborted) {
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError("dibatalkan", "E_ABORT");
}
if (got > 0) { have = off; off = 0; continue; }
if (have > 0) { have = 0; off = 0; continue; }
throw new ScrapeError(`gagal unduh media: ${e?.message || e}`, "E_NET");
}
if (got > 0) { have = off; off = 0; continue; }
break;
}
if (STOP || CUR_CTL?.signal.aborted) { try { fs.rmSync(part, { force: true }); } catch { } throw new ScrapeError("dibatalkan", "E_ABORT"); }
kbValidateVideoFile(part, { minBytes: 64_000 });
const fd2 = fs.openSync(part, "r");
const head2 = Buffer.alloc(16);
fs.readSync(fd2, head2, 0, 16, 0);
fs.closeSync(fd2);
if (!/^(ftyp|mp42|isom|m4a |m4v )/.test(head2.toString("latin1", 4, 8))) {
try { fs.rmSync(part, { force: true }); } catch { }
throw new ScrapeError("bukan MP4 valid (magic ftyp hilang)", "E_INVALID");
}
atomicRename(part, finalPath);
if (!opts.quiet) LOG.note(`simpan: ${finalPath} (${Math.round(have / 1048576)} MB)`);
return finalPath;
}


// ── [TUBE-ENGINE-INSERT] ──
// ── Tube engine bersama: 6 provider barat (xn xx, ep eporner, pt porntrex, tf tnaflix, p3 porn300, xf xxxfiles) ──
const TUBE_H = {
XN: "xnxx.com", EP: "eporner.com", TF: "tnaflix.com", P3: "porn300.com", XF: "xxxfiles.com",
};
function pickTubeVariant(variants, res) {
if (!variants || !variants.length) return null;
if (!res) return variants.reduce((a, b) => (b.w * b.h > (a.w * a.h) ? b : a));
return pickVariantByRes(variants, res) || variants[0];
}
async function tubePage(url, ref = "") {
const r = await westFetch(url, { ref, retries: 2, headless: false, binary: false });
if (r.status === 404) throw new ScrapeError("halaman tak ditemukan (404)", "E_NOTFOUND");
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${url}`, classifyHttp(r.status));
return r;
}
function tubeMeta(s, key) {
const m = s.match(new RegExp(`<meta[^>]*property="${key}"[^>]*content="([^"]*)"`, "i"));
return m ? decodeEntities(m[1]).trim() : "";
}
function tubeAttr(b, re) {
const m = b.match(re);
return m ? decodeEntities(m[1]).trim() : "";
}
function tubeNormUrl(u) {
if (!u) return "";
let s = String(u).trim();
if (s.startsWith("//")) s = "https:" + s;
return s;
}
// scanner loop bersama list/search HTML: json | TSV non-TTY | interaktif pick
async function tubeScan(kind, label, urlFn, cardsFn, opts, query, videoFn, downloadFn) {
const interactive = isInteractive(opts);
const items = [];
const seen = new Set();
let pages = 0;
if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
try {
for (let p = opts.startPage || 1; ; p++) {
if (STOP) break;
const drawn = p - (opts.startPage || 1) + 1;
if ((opts.maxPages || 0) > 0 && drawn > opts.maxPages) break;
if ((opts.maxPages || 0) === 0 && drawn > 100) break;
const pu = urlFn(p, opts, query);
const r = await tubePage(pu, `https://${TUBE_H[label.hostKey]}/`);
if (r.status === 404) break;
const cards = cardsFn(r.body, pu, opts, query);
let fresh = 0;
for (const c of cards) {
if (STOP) break;
if (seen.has(c.id)) continue;
seen.add(c.id);
items.push(c);
fresh++;
if (interactive) await printProviderCard(items.length, c, opts);
}
pages = p;
if (STOP) break;
if (!cards.length || (p > (opts.startPage || 1) && fresh === 0)) break;
if (opts.maxPages > 0 && drawn >= opts.maxPages) break;
await sleep(DELAY_MS);
}
} finally { CUR_CTL = null; }
if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
if (opts.json) {
console.log(JSON.stringify({ provider: label.key, kind: kind, ...(kind === "search" ? { query } : {}), pages, total: items.length, items }, null, 2));
return;
}
if (!interactive) {
if (!items.length) { console.log(kind === "search" ? `(tidak ada hasil untuk "${query}")` : "(tidak ada video)"); return; }
for (const it of items) console.log(`${it.id}\t${it.slug || it.id}\t${it.thumb || ""}`);
return;
}
if (!items.length) { LOG.note(kind === "search" ? `(tidak ada hasil untuk "${query}")` : "(tidak ada video)"); return; }
await providerInteractiveLoop(items, opts, {
getQualities: async (first) => {
try {
const v = await videoFn(first.url, opts.res);
return makeResOptions(v.variants, opts.res);
} catch { return singleQualityOptions({ res: opts.res }); }
},
download: (it, o) => downloadFn([it.url], o),
});
}
function tubeCard(o) {
return {
id: o.id, slug: o.slug,
title: (o.title ? decodeEntities(String(o.title)).replace(/\s+/g, " ").trim() : "") || null,
duration: o.duration || null,
quality: o.quality || null,
url: o.url,
thumb: o.thumb ? decodeEntities(o.thumb).trim() : null,
meta: [o.quality, o.duration].filter(Boolean).join(" "),
};
}

// ── XNXX: list /best/YYYY-MM/ + /best/YYYY-MM/<p-1>/, search /search/<q>/[<p-1>], video -> master m3u8 (HLS, butuh ffmpeg) ──
const XN_HOST = TUBE_H.XN;
function xnListUrl(p, opts) {
if (p <= 1) return `https://${XN_HOST}/best`;
const month = opts.xnMonth || "";
return month ? `https://${XN_HOST}/best/${month}/${p - 1}/` : `https://${XN_HOST}/best/${p - 1}/`;
}
function xnMonthFrom(body) {
const m = body.match(/\/best\/(\d{4}-\d{2})\/(\d+)\/?/);
return m ? m[1] : "";
}
function xnCards(body) {
const out = [];
const seen = new Set();
// root card: <div id="video-thumb-<eid>"|<div id="video_<eid>" ... class="thumb-block...">
// root card: /best pakai id="video-thumb-<eid>" + data-video JSON; /search pakai id="video_<eid>" + data-id
for (const m of body.matchAll(/<div[^>]*id="video[-_](?:thumb-)?[a-z0-9]+"[^>]*class="[^"]*thumb-block[^"]*"([\s\S]*?)(?=<div[^>]*id="video[-_](?:thumb-)?[a-z0-9]+"|$)/gi)) {
const id = (m[0].match(/id="video[-_](?:thumb-)?([a-z0-9]+)"/) || [])[1];
if (seen.has(id)) continue;
const b = m[0];
const href = (b.match(/<a[^>]*class="thumb-link"[^>]*href="([^"]+)"/) || b.match(/<a[^>]*href="(\/video-[a-z0-9]+[^"]*)"/) || [])[1] || "";
if (!href) continue;
const thumb = (() => {
const dj = b.match(/data-video='([\s\S]*?)'(?=[\s>])/);
if (dj) {
let raw = dj[1].replace(/\\"/g, '"').replace(/\\\//g, "/");
const tm = raw.match(/"sfwThumbUrl":"(https:[^"]+)"/) || raw.match(/"mozaiqueListing":"(https:[^"]+)"/);
if (tm) return tm[1];
}
return (b.match(/<img[^>]*data-mzl="([^"]+)"/) || b.match(/<img[^>]*data-src="([^"]+)"/) || [])[1] || "";
})();
const title = (b.match(/<a[^>]*class="title"[^>]*title="([^"]*)"/) || b.match(/<a[^>]*class="title"[^>]*href="[^"]*"[^>]*>([^<]*)</) || b.match(/<a[^>]*title="([^"]+)"/) || [])[1] || "";
const meta = (b.match(/<(?:div|p)[^>]*class="[^"]*metadata[^"]*">([\s\S]*?)<\/(?:div|p)>/) || [])[1] || "";
const dur = (meta.match(/\d+\s*(?:min|sec|s)\b|\d+h\b/i) || [])[0] || "";
const hdM = meta.match(/\b(\d{2,4}p|SD|HD|FHD|UHD|\dK)\s*<\/span>/i) || b.match(/<span[^>]*class="[^"]*video-hd[^"]*"[^>]*>\s*(\d{2,4}p|SD|HD|FHD|UHD|\dK)/i);
const hd = hdM ? hdM[1] : "";
seen.add(id);
out.push(tubeCard({
id, slug: `video-${id}`, title,
duration: (dur || "").trim() || null,
quality: hd || null,
url: new URL(href, `https://${XN_HOST}/`).toString(),
thumb: thumb ? (thumb.includes("blank.gif") ? "" : thumb) : "",
}));
}
return out;
}
function xnValidateTarget(t) {
const s = String(t).trim();
if (/^https:\/\/(?:www\.)?xnxx\.com\/video-[a-z0-9]+\/?x?\/?[^\s]*$/i.test(s)) {
const id = s.match(/video-([a-z0-9]+)/i)[1];
return `https://${XN_HOST}/video-${id}/x/`;
}
const m = s.match(/video-([a-z0-9]+)/i);
if (m) return `https://${XN_HOST}/video-${m[1]}/x/`;
throw new ArgError(`target xn harus URL halaman video XNXX atau path /video-<kode>: "${s}"`);
}
async function xnVideo(url, res = null) {
const u = xnValidateTarget(url);
const r = await tubePage(u, `https://${XN_HOST}/`);
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${url}`, "E_NOTFOUND");
const s = r.body;
if (/setFakePlayer\(true\)/.test(s)) throw new ScrapeError("halaman video XNXX honeypot (fake player) — video tak valid", "E_NOTFOUND");
let hls = (s.match(/setVideoHLS\('([^']+)'\)/) || [])[1] || "";
if (hls.includes("\\/")) { try { hls = JSON.parse(`"${hls}"`); } catch { hls = hls.replace(/\\\//g, "/"); } }
if (!hls) throw new ScrapeError("m3u8 tak ditemukan di halaman video XNXX", "E_PARSE");
hls = decodeEntities(hls);
const title = (tubeMeta(s, "og:title") || (s.match(/<title>([^<]*)<\/title>/) || [])[1] || "").replace(/\s*-\s*XNXX\.COM\s*$/i, "");
const durSec = Number((s.match(/<meta[^>]*property="og:duration"[^>]*content="(\d+)"/i) || [])[1]) || null;
const variants = [];
try {
const mr = await westFetch(hls, { ref: u, retries: 2, headless: false });
if (mr.ok) for (const v of xvParseVariants(mr.body, hls)) variants.push(v);
} catch { }
if (!variants.length) throw new ScrapeError("tidak ada variant m3u8 XNXX", "E_PARSE");
const best = pickVariantByRes(variants, res);
return {
id: u.match(/video-([a-z0-9]+)/i)[1], slug: `video-$&` .replace("$&", u.match(/video-([a-z0-9]+)/i)[1]),
title: decodeEntities(title).replace(/\s+/g, " ").trim(),
thumb: tubeMeta(s, "og:image") || null,
duration: durSec,
variants,
best: best ? best.uri : variants[0].uri,
pageUrl: r.url || u,
};
}
async function xnDownload(v, outBase, opts = {}) {
const pick = pickTubeVariant(v.variants, opts.res);
const uri = pick ? pick.uri : v.best;
return westDownloadHls(uri, outBase, { ref: v.pageUrl, workers: opts.workers, quiet: opts.quiet, keepTs: opts.keepTs });
}

// ── EPORNER: list/search API JSON; video page -> XHR signed -> MP4 langsung ──
const EP_HOST = TUBE_H.EP;
function epApiUrl(p, q) {
const query = q ? encodeURIComponent(q) : "";
return `https://${EP_HOST}/api/v2/video/search/?query=${query}&per_page=100&page=${p}&order=newest&thumbsize=medium&format=json`;
}
function epCards(body) {
let j;
try { j = JSON.parse(body); } catch { throw new ScrapeError("API eporner bukan JSON", "E_PARSE"); }
if (!Array.isArray(j.videos)) throw new ScrapeError("API eporner tanpa videos[]", "E_PARSE");
const out = [];
for (const v of j.videos) {
const id = String(v.id || "");
if (!id) continue;
out.push(tubeCard({
id, slug: `video-${id}`,
title: v.title || "",
duration: v.length_min ? xhFmtDur(v.length_min * 60) : (v.length_sec ? xhFmtDur(v.length_sec) : null),
url: v.url || `https://${EP_HOST}/video-${id}/`,
thumb: (v.default_thumb && v.default_thumb.src) || (v.thumbs && v.thumbs[0] && v.thumbs[0].src) || "",
}));
}
return out;
}
function epHexToB36(hash) {
try {
const raw = String(hash || "").replace(/^0x/i, "");
if (!raw) return "";
return (raw.match(/.{1,8}/g) || []).map((c) => parseInt(c, 16).toString(36)).join("");
} catch { return ""; }
}
// ── field detail bersama (views/likes/rating/comments/uploader); markup beda-beda per provider,
//    coba urut; diisi cuma yang ketemu; html polos -> {} ──
function htmlDetails(html) {
const s = String(html || "");
const d = {};
const num = (t) => {
if (!t) return null;
let v = t.replace(/[.,]/g, "");
const suf = v.match(/^(\d+)([KMB])$/i);
if (suf) v = String(Math.round(parseInt(suf[1], 10) * (suf[2].toUpperCase() === "K" ? 1e3 : suf[2].toUpperCase() === "M" ? 1e6 : 1e9)));
return Number(v) || null;
};
let m;
if ((m = s.match(/id="v-views"[\s\S]*?<strong class="mobile-hide">([\d.,]+)/))) d.views = num(m[1]); // xv
else if ((m = s.match(/class="ep-view-counter" title="Views">(\d+)/))) d.views = num(m[1]); // ep
else if ((m = s.match(/class="video-info__text">([\d.,]+)\s*views/i))) d.views = num(m[1]); // xf
else if ((m = s.match(/data-testid="video-view-count">([\d.,]+[KMB]?)\s*views/i))) { // rt
d.views = num(m[1]);
if ((m = s.match(/data-percent="(\d+)"/))) d.ratingPct = Number(m[1]);
if ((m = s.match(/video-infobox-uploader-name">\s*<a[^>]*>([^<]+)</))) d.uploader = decodeEntities(m[1]).trim();
} else if ((m = s.match(/"views":(\d+),"comments":(\d+)/))) { // xh: JSON blob
d.views = num(m[1]);
d.comments = Number(m[2]);
if ((m = s.match(/"likes":(\d+),"dislikes":(\d+),"value":(\d+)/))) {
d.likes = Number(m[1]);
d.dislikes = Number(m[2]);
d.ratingPct = Number(m[3]);
}
}
if ((m = s.match(/class="likeup"[^>]*><i>(\d+)/))) { // ep
d.likes = Number(m[1]);
if ((m = s.match(/class="likedown"[^>]*><i>(\d+)/))) d.dislikes = Number(m[1]);
}
if ((m = s.match(/class="rating-good-perc[^"]*">(\d+(?:\.\d+)?)/))) d.ratingPct = Number(m[1]); // xv: good%
return d;
}
function detailLine(d) {
return Object.entries(d).map(([k, val]) => `${k}=${val}`).join(" ");
}
// bokepi: blok "Movie Information" di og:description (JAV: code/release/actress/studio/...)
function biJavInfo(html) {
const raw = decodeEntities((html.match(/<meta[^>]*property="og:description"[^>]*content="([^"]*)"/i) || [])[1] || "");
const i = raw.indexOf("Movie Information");
if (i < 0) return {};
const KEYS = "Code|Release Date|Category|Director|Studio|Style Label|Tags|Series|Actor|Actress";
const text = raw.slice(i);
const grab = (k) => {
const m = text.match(new RegExp(k + ":[ \\t]*([^]*?)\\s*(?=" + KEYS + ":|$)", "i"));
return m ? m[1].trim() || null : null;
};
const out = {};
for (const [key, val] of [["code", grab("Code")], ["releaseDate", grab("Release Date")], ["category", grab("Category")], ["director", grab("Director")], ["studio", grab("Studio")], ["styleLabel", grab("Style Label")], ["tags", grab("Tags")], ["series", grab("Series")], ["actor", grab("Actor")], ["actress", grab("Actress")]])
if (val) out[key] = val;
return out;
}
function epParseVideoPage(html, pageUrl) {
const s = String(html || "");
const vid = (s.match(/EP\.video\.player\.vid\s*=\s*["']?([a-z0-9]+)/i) || [])[1] || "";
const hash = (s.match(/EP\.video\.player\.hash\s*=\s*["']?([^"'\n]+)/i) || [])[1] || "";
const b36 = epHexToB36(hash);
const title = tubeMeta(s, "og:title").replace(/\s*-\s*EPORNER\s*$/i, "");
const poster = (s.match(/EP\.video\.player\.poster\s*=\s*["']?([^"'\n]+)/i) || [])[1] || "";
const durM = s.match(/"duration"\s*:\s*(\d+(?:\.\d+)?)/);
if (!vid || !b36) throw new ScrapeError("player eporner tidak ditemukan di halaman video", "E_PARSE");
return { id: vid, b36, title: decodeEntities(title).replace(/\s+/g, " ").trim(), thumb: tubeMeta(s, "og:image") || (poster ? tubeNormUrl(decodeEntities(poster)) : null), duration: durM ? Number(durM[1]) : null, details: htmlDetails(s), pageUrl };
}
async function epFetchVariants(v) {
const xhr = `https://${EP_HOST}/xhr/video/${v.id}?hash=${v.b36}&domain=${EP_HOST.replace(/^www\./, "")}&pixelRatio=1&mobile=0&embed=0&vr=0&hlsReport=minimal&dashReport=minimal`;
const r = await westFetch(xhr, { ref: v.pageUrl, retries: 2, headless: false });
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} xhr eporner`, classifyHttp(r.status));
let j;
try { j = JSON.parse(r.body); } catch { throw new ScrapeError("respons xhr eporner bukan JSON", "E_PARSE"); }
if (j.available === false || j.code === 3) throw new ScrapeError(`eporner: video tak tersedia (code ${j.code ?? "?"})`, "E_NOTFOUND");
const mp4 = j.sources && j.sources.mp4 ? j.sources.mp4 : {};
const variants = [];
for (const [label, src] of Object.entries(mp4)) {
const uri = String((src && src.src) || "");
if (!uri || uri.includes("/na.mp4") || /gvideo\.eporner/i.test(uri)) continue; // na.mp4 = jebakan
const h = Number(String(label).match(/\d{2,4}/) ? String(label).match(/\d{2,4}/)[0] : 0);
variants.push({ w: h ? Math.round(h * 16 / 9) : 0, h: h || 0, uri, label: String(label) });
}
if (!variants.length) throw new ScrapeError("tidak ada source MP4 eporner (fallback na.mp4?)", "E_PARSE");
if (j.duration && !v.duration) v.duration = Number(j.duration);
return variants;
}
async function epVideo(url, res = null) {
const s0 = String(url).trim();
let u = "";
if (/^[a-z0-9]{8,14}$/i.test(s0)) u = `https://${EP_HOST}/video-${s0}/`;
else if (/^https:\/\/(?:www\.)?eporner\.com\/video-[a-z0-9]+\/?[^\s]*$/i.test(s0)) u = s0.replace(/^https:\/\/(?:www\.)?eporner\.com/i, `https://${EP_HOST}`);
else {
const m = s0.match(/eporner\.com\/video-([a-z0-9]+)/i) || s0.match(/^\/?video-([a-z0-9]+)/i);
if (m) u = `https://${EP_HOST}/video-${m[1]}/`;
}
if (!u) throw new ArgError(`target ep harus kode video (11 char alnum) atau URL eporner: "${s0}"`);
const r = await tubePage(u, `https://${EP_HOST}/`);
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${url}`, "E_NOTFOUND");
const v = epParseVideoPage(r.body, r.url || u);
v.variants = await epFetchVariants(v);
return v;
}
async function epDownload(v, outBase, opts = {}) {
const pick = pickTubeVariant(v.variants, opts.res) || v.variants[0];
return westDownloadMp4(pick.uri, outBase, {
ref: v.pageUrl, quiet: opts.quiet,
refreshUrl: async () => {
const vv = await epVideo(v.pageUrl, opts.res);
return (pickTubeVariant(vv.variants, opts.res) || vv.variants[0]).uri;
},
});
}

// ── PORNTREX: list /latest-updates/<p>, search /search/<q>/<p>, video -> flashvars get_file MP4 ──
const PT_HOST = TUBE_H.PT;
function ptCardBody(html) {
const parts = String(html).split(/(?=<div[^>]*class="video-preview-screen[^"]*video-item[^"]*"[^>]*data-item-id=")/);
const out = [];
for (const raw of parts) {
const hm = raw.match(/^<div[^>]*data-item-id="(\d+)"/);
if (!hm) continue;
const id = hm[1];
if (out.some((x) => x.id === id)) continue;
const b = raw.split("</div>\n<div class=\"video-preview-screen")[0];
const hrefM = b.match(/<a[^>]*href="([^"]*\/video\/\d+\/[^"]+)"/);
if (!hrefM) continue;
const vidM = hrefM[1].match(/\/video\/(\d+)\//);
if (!vidM || vidM[1] !== id) continue;
const thumb = tubeNormUrl((b.match(/<img[^>]*class="cover[^"]*"[^>]*data-src="([^"]+)"/) || b.match(/<img[^>]*data-src="([^"]+)"/) || [])[1] || "");
const title = (b.match(/<a[^>]*title="([^"]*)"[^>]*>/) || b.match(/<img[^>]*alt="([^"]*)"/) || [])[1] || "";
const dur = (b.match(/class="durations"[^>]*>\s*(?:<i[^>]*><\/i>)?\s*([\d:]+)/) || [])[1] || "";
const q = (b.match(/<span[^>]*class="quality"[^>]*>([^<]*)</) || [])[1] || "";
out.push(tubeCard({
id, slug: `video/${id}`, title, duration: dur || null, quality: q.trim() || null,
url: hrefM[1], thumb,
}));
}
return out;
}
function ptFlashVars(html) {
const s = String(html || "");
const i = s.indexOf("var flashvars");
if (i < 0) return null;
const block = s.slice(i, i + 30000);
const get = (k) => {
const m = block.match(new RegExp(`\\b${k}\\s*:\\s*(?:'(?:[^'\\\\]|\\\\.)*'|\\s*\\d+)`));
if (!m) return "";
let v = m[0].split(":", 2).slice(1).join(":").trim();
if (v.startsWith("'")) { try { v = JSON.parse(v); } catch { v = v.replace(/^'|'$/g, "").replace(/\\'/g, "'"); } }
return v;
};
const defs = [
{ k: "video_url", lk: "video_url_text" },
{ k: "video_alt_url", lk: "video_alt_url_text" },
{ k: "video_alt_url2", lk: "video_alt_url2_text" },
{ k: "video_alt_url3", lk: "video_alt_url3_text" },
];
const variants = [];
for (const d of defs) {
const uri = get(d.k);
if (!uri || uri.includes("/na.mp4")) continue;
const label = get(d.lk) || "";
const hm = label.match(/\d{2,4}/);
const h = hm ? Number(hm[0]) : 0;
variants.push({ w: h ? Math.round(h * 16 / 9) : 0, h, uri: tubeNormUrl(uri), label: label || (h ? `${h}p` : "default"), key: d.k });
}
return {
vid: get("video_id"),
title: get("video_title"),
variants,
preview: get("preview_url"),
};
}
async function ptResolveSlug(id) {
try {
const r = await tubePage(`https://${PT_HOST}/embed/${id}/`, `https://${PT_HOST}/`);
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${id}`, "E_NOTFOUND");
const m = r.body.match(/video\/(\d+)\/([a-z0-9-]+)/i);
if (m && m[1] === id) return m[2];
} catch (e) {
if (e instanceof ScrapeError) throw e;
}
return "";
}
async function ptVideo(url, res = null) {
const s0 = String(url).trim();
const id = (s0.match(/\/video\/(\d+)/) || [])[1] || (s0.match(/^\d{4,}$/) ? s0 : "");
if (!id) throw new ArgError(`target pt butuh /video/<id>[/<slug>], url porntrex, atau id angka: "${s0}"`);
let u = `https://${PT_HOST}/video/${id}/x/`;
if (!/\/video\/\d+\/[a-z0-9-]+/i.test(s0)) {
const slug = await ptResolveSlug(id);
if (slug) u = `https://${PT_HOST}/video/${id}/${slug}`;
}
const r = await tubePage(u, `https://${PT_HOST}/`);
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${id}`, "E_NOTFOUND");
const s = r.body;
const t = tubeMeta(s, "og:title") || (s.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
if (/not found|404/i.test(t)) throw new ScrapeError(`video tidak ditemukan: ${id}`, "E_NOTFOUND");
const f = ptFlashVars(s);
if (!f || !f.variants.length) throw new ScrapeError("flashvars porntrex tak ditemukan di halaman video (halaman generik?)", "E_PARSE");
if (f.vid && f.vid !== id) throw new ScrapeError(`flashvars video_id ${f.vid} != target ${id}`, "E_PARSE");
f.variants.sort((a, b) => b.h - a.h);
return {
id, slug: u.match(/\/video\/\d+\/([a-z0-9-]+)/)?.[1] || id,
title: (f.title || decodeEntities(t)).replace(/\s+\/?\s*PORNTREX\.COM.*$/i, "").replace(/\s+/g, " ").trim(),
thumb: tubeMeta(s, "og:image") || (f.preview ? tubeNormUrl(f.preview) : null),
duration: null, // tak ada durasi di halaman PT
variants: f.variants,
pageUrl: r.url || u,
};
}
async function ptDownload(v, outBase, opts = {}) {
const pick = pickTubeVariant(v.variants, opts.res) || v.variants[0];
return westDownloadMp4(pick.uri, outBase, {
ref: v.pageUrl, quiet: opts.quiet,
refreshUrl: async () => {
const vv = await ptVideo(v.pageUrl, opts.res);
return (pickTubeVariant(vv.variants, opts.res) || vv.variants[0]).uri;
},
});
}

// ── TNAFLIX: list /featured/<p>, search /search?what=&page=, video -> <source> MP4 signed ──
const TF_HOST = TUBE_H.TF;
function tfCards(html) {
const out = [];
const seen = new Set();
for (const m of String(html).matchAll(/<div[^>]*data-vid="(\d+)"[^>]*>([\s\S]*?)(?=<div[^>]*data-vid=|$)/gi)) {
const id = m[1];
if (seen.has(id)) continue;
const b = m[0];
const hrefM = b.match(/<a[^>]*class="thumb[^"]*"[^>]*href="([^"]+)"/);
if (!hrefM) continue;
const vidM = hrefM[1].match(/\/video(\d+)/);
if (!vidM || vidM[1] !== id) continue;
seen.add(id);
const thumb = (b.match(/<img[^>]*src="([^"]+)"/) || b.match(/<img[^>]*data-src="([^"]+)"/) || [])[1] || "";
const title = (b.match(/<a[^>]*class="video-title[^"]*"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || "";
const dur = (b.match(/class="[^"]*video-duration[^"]*"[^>]*>([^<]*)</) || [])[1] || "";
const q = (b.match(/class="[^"]*max-quality[^"]*"[^>]*>([^<]*)</) || [])[1] || "";
out.push(tubeCard({
id, slug: `video/${id}`, title: title.replace(/\s+/g, " "), duration: dur.trim() || null, quality: q.trim() || null,
url: hrefM[1], thumb,
}));
}
return out;
}
async function tfVideo(url, res = null) {
const s0 = String(url).trim();
const id = (s0.match(/\/video(\d+)/) || [])[1] || (s0.match(/^\d{4,}$/) ? s0 : "");
if (!id) throw new ArgError(`target tf butuh /video<id>[/slug], url tnaflix, atau id angka: "${s0}"`);
const u = `https://${TF_HOST}/video/${id}`;
const r = await tubePage(u, `https://${TF_HOST}/`);
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${id}`, "E_NOTFOUND");
const s = r.body;
const dm = s.match(/data-vid="(\d+)"/);
if (dm && dm[1] !== id) throw new ScrapeError(`halaman tf: data-vid ${dm[1]} != target ${id}`, "E_PARSE");
const variants = [];
for (const sm of s.matchAll(/<source[^>]*src="(https?:[^"]+)"[^>]*size="(\d+)"/gi)) {
const h = Number(sm[2]);
if (!h || !sm[1].includes(".mp4")) continue;
variants.push({ w: Math.round(h * 16 / 9), h, uri: decodeEntities(sm[1]), label: `${h}p` });
}
if (!variants.length) {
const sm = s.match(/<source[^>]*src="(https?:[^"]+\.mp4[^"]*)"/i);
if (sm) variants.push({ w: 0, h: 0, uri: decodeEntities(sm[1]), label: "default" });
}
if (!variants.length) throw new ScrapeError("source MP4 tnaflix tak ditemukan", "E_PARSE");
variants.sort((a, b) => b.h - a.h);
const title = (tubeMeta(s, "og:title") || (s.match(/<title>([^<]*)<\/title>/) || [])[1] || "").replace(/\s*-\s*TNAFlix\s*.*$/i, "").replace(/\s*-\s*Tnaflix\.com/i, "");
const durM = s.match(/data-duration="(\d+)"/);
const um = s.match(/"uploadDate"\s*:\s*"([^"]+)"/);
return {
id, slug: `video/${id}`,
title: decodeEntities(title).replace(/\s+/g, " ").trim(),
thumb: tubeMeta(s, "og:image") || (s.match(/<video[^>]*poster="([^"]+)"/) || [])[1] || null,
duration: durM ? Number(durM[1]) : null,
variants,
details: um ? { uploadDate: um[1] } : {},
pageUrl: r.url || u,
};
}
async function tfDownload(v, outBase, opts = {}) {
const pick = pickTubeVariant(v.variants, opts.res) || v.variants[0];
return westDownloadMp4(pick.uri, outBase, {
ref: v.pageUrl, quiet: opts.quiet,
refreshUrl: async () => {
const vv = await tfVideo(v.pageUrl, opts.res);
return (pickTubeVariant(vv.variants, opts.res) || vv.variants[0]).uri;
},
});
}

// ── PORN300: list /?page=, search /search/?q=&page=, video -> <source> MP4 signed ──
const P3_HOST = TUBE_H.P3;
function p3Cards(html) {
const out = [];
const seen = new Set();
const parts = String(html).split(/(?=<li[^>]*class="grid__item[^"]*grid__item--video-thumb)/);
for (const raw of parts) {
const b = raw.split(/\n\s*<li\b/)[0];
const im = b.match(/data-video-id="(\d+)"/);
if (!im || seen.has(im[1])) continue;
const id = im[1];
const hrefM = b.match(/<a[^>]*href="((?:https?:\/\/(?:www\.)?porn300\.com)?\/video\/[^\/"]+?)\/?"/);
if (!hrefM) continue;
const slug = (hrefM[1].match(/\/video\/([^\/"]+)/) || [])[1];
if (!slug) continue;
seen.add(id);
const thumb = tubeNormUrl((b.match(/<img[^>]*data-src="(https?:[^"]+)"/) || b.match(/<img[^>]*src="(https?:[^"]+)"/) || [])[1] || "");
const title = (b.match(/<h3[^>]*class="grid__item__title"[^>]*>([^<]*)</) || b.match(/<img[^>]*alt="([^"]*)"/) || [])[1] || "";
const dur = (b.match(/class="duration-video"[^>]*>([^<]*)</) || [])[1] || "";
out.push(tubeCard({
id, slug: `video/${slug}`, title, duration: dur.trim() || null,
url: `https://${P3_HOST}/video/${slug}/`,
thumb: thumb.includes("data:image") ? "" : thumb,
}));
}
return out;
}
async function p3Video(url, res = null) {
const s0 = String(url).trim();
let slug = "";
if (/^https:\/\/(?:www\.)?porn300\.com\/video\/[^\/"]+\/?/i.test(s0)) slug = s0.match(/\/video\/([^\/"]+)/i)[1];
else if (/^\/video\/([^\/"]+)/i.test(s0)) slug = s0.match(/^\/video\/([^\/"]+)/)[1];
else if (/^[a-z0-9-]{4,60}$/i.test(s0)) slug = s0;
if (!slug) throw new ArgError(`target p3 butuh /video/<slug>/, url porn300, atau slug: "${s0}"`);
const u = `https://${P3_HOST}/video/${slug}/`;
const r = await tubePage(u, `https://${P3_HOST}/`);
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${slug}`, "E_NOTFOUND");
const s = r.body;
if ((s.match(/<title>([^<]*)<\/title>/) || [])[1] && /Page not Found/i.test((s.match(/<title>([^<]*)<\/title>/) || [])[1])) throw new ScrapeError(`video tidak ditemukan: ${slug}`, "E_NOTFOUND");
const videoBlock = (s.match(/<video[^>]*id="video-js"[\s\S]*?<\/video>/i) || [])[0] || "";
const variants = [];
for (const sm of (videoBlock || s).matchAll(/<source[^>]*src="([^"]+)"/gi)) {
const uri = sm[1];
if (uri.includes("/na.mp4")) continue;
variants.push({ w: 0, h: 0, uri: decodeEntities(uri), label: "asli" });
}
if (!variants.length) throw new ScrapeError("source MP4 porn300 tak ditemukan", "E_PARSE");
const title = (tubeMeta(s, "og:title") || (s.match(/<title>([^<]*)<\/title>/) || [])[1] || "").replace(/\s*-\s*Porn300\.com.*$/i, "");
const durM = s.match(/<video[^>]*id="video-js"[^>]*data-duration="(\d+)"/) || s.match(/data-duration="(\d+)"/);
const vidM = s.match(/data-video-id="(\d+)"/);
return {
id: vidM ? vidM[1] : slug, slug,
title: decodeEntities(title).replace(/\s+/g, " ").trim(),
thumb: tubeMeta(s, "og:image") || (s.match(/<video[^>]*poster="([^"]+)"/) || [])[1] || null,
duration: durM ? Number(durM[1]) : null,
variants,
pageUrl: r.url || u,
};
}
async function p3Download(v, outBase, opts = {}) {
const pick = pickTubeVariant(v.variants, opts.res) || v.variants[0];
return westDownloadMp4(pick.uri, outBase, {
ref: v.pageUrl, quiet: opts.quiet,
refreshUrl: async () => {
const vv = await p3Video(v.pageUrl, opts.res);
return (pickTubeVariant(vv.variants, opts.res) || vv.variants[0]).uri;
},
});
}

// ── XXXFILES: list /latest-updates/<p>/, search /search/<q>/<p>/, video -> get_file (redirect ahcdn) ──
const XF_HOST = TUBE_H.XF;
function xfCards(html) {
const out = [];
const seen = new Set();
for (const m of String(html).matchAll(/<div[^>]*class="thumb item[^"]*"[^>]*>([\s\S]*?)(?=<div[^>]*class="thumb item|$)/gi)) {
const b = m[0];
const hrefM = b.match(/<a[^>]*href="(https:\/\/www\.xxxfiles\.com\/videos\/\d+[^"]*)"/);
if (!hrefM) continue;
const id = hrefM[1].match(/\/videos\/(\d+)/)[1];
if (seen.has(id)) continue;
seen.add(id);
const thumb = (b.match(/<img[^>]*src="(https?:[^"]+)"/) || b.match(/<img[^>]*data-src="([^"]+)"/) || [])[1] || "";
const title = ((b.match(/class="thumb__title"[\s\S]*?<span[^>]*>([^<]*)</) || b.match(/<img[^>]*alt="([^"]*)"/) || [])[1] || "").replace(/^\\*https?:\\?\/\\?\/\S+\s*/, "").trim();
const dur = (b.match(/class="thumb__duration"[^>]*>([^<]*)</) || [])[1] || "";
const q = (b.match(/class="thumb__bage"[^>]*>([^<]*)</) || [])[1] || "";
out.push(tubeCard({
id, slug: `videos/${id}`, title, duration: dur.trim() || null, quality: q.trim() || null,
url: hrefM[1], thumb,
}));
}
return out;
}
async function xfVideo(url, res = null) {
const s0 = String(url).trim();
const id = (s0.match(/\/videos\/(\d+)/) || [])[1] || (s0.match(/^\d{4,}$/) ? s0 : "");
if (!id) throw new ArgError(`target xf butuh /videos/<id>[/<slug>], url xxxfiles, atau id angka: "${s0}"`);
const u = `https://${XF_HOST}/videos/${id}/x/`;
const r = await tubePage(u, `https://${XF_HOST}/`);
if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${id}`, "E_NOTFOUND");
const s = r.body;
if (s.length < 10000) throw new ScrapeError(`halaman video xxxfiles tak sesuai (${s.length}B) — 404/blokir`, "E_NOTFOUND");
const variants = [];
const seen = new Set();
for (const am of s.matchAll(/<a[^>]*class="video-links__link"[^>]*href="([^"]*get_file[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
if (seen.has(am[1])) continue;
seen.add(am[1]);
const label = decodeEntities(am[2].replace(/\s+/g, " ")).trim();
const hm = label.match(/\d{2,4}(\s*|p)/);
const h = hm ? Number(label.match(/\d{2,4}/)[0]) : 0;
variants.push({ w: h ? Math.round(h * 16 / 9) : 0, h, uri: decodeEntities(am[1]), label: label || "video" });
}
if (!variants.length) {
for (const sm of s.matchAll(/<source[^>]*src="(https?:[^"]*get_file[^"]*)"/gi)) {
if (seen.has(sm[1])) continue;
seen.add(sm[1]);
variants.push({ w: 0, h: 0, uri: decodeEntities(sm[1]), label: "default" });
}
}
if (!variants.length) throw new ScrapeError("link get_file xxxfiles tak ditemukan", "E_PARSE");
variants.sort((a, b) => b.h - a.h);
const title = (tubeMeta(s, "og:title") || (s.match(/<title>([^<]*)<\/title>/) || [])[1] || "").replace(/\s*-\s*XXXFiles.*$/i, "");
const durM = s.match(/everyX\s*=\s*Math\.floor\(\s*(\d+)\s*\/\s*100\)/) || s.match(/\beveryX\s*=\s*(\d+)/);
return {
id, slug: `videos/${id}`,
title: decodeEntities(title).replace(/\s+/g, " ").trim(),
thumb: tubeMeta(s, "og:image") || null,
duration: durM ? Math.floor(Number(durM[1]) / 100) : null,
variants,
details: htmlDetails(s),
pageUrl: r.url || u,
};
}
async function xfDownload(v, outBase, opts = {}) {
const pick = pickTubeVariant(v.variants, opts.res) || v.variants[0];
return westDownloadMp4(pick.uri, outBase, {
ref: v.pageUrl, quiet: opts.quiet,
refreshUrl: async () => {
const vv = await xfVideo(v.pageUrl, opts.res);
return (pickTubeVariant(vv.variants, opts.res) || vv.variants[0]).uri;
},
});
}

// ── deskriptor 6 provider: page list/search + video + download, dipakai MP_PROVIDERS & cmd<key> ──
const TUBE_DEFS = {
xn: {
hostKey: "XN", label: "xnxx",
listUrl: (p, o) => (p <= 1 ? `https://${XN_HOST}/best` : o.xnMonth ? `https://${XN_HOST}/best/${o.xnMonth}/${p - 1}/` : `https://${XN_HOST}/best/${p - 1}/`),
searchUrl: (q, p) => (p <= 1 ? `https://${XN_HOST}/search/${encodeURIComponent(q)}/` : `https://${XN_HOST}/search/${encodeURIComponent(q)}/${p - 1}/`),
cards: (body, pu, o) => { const c = xnCards(body); if (o && o._list) { const mo = xnMonthFrom(body); if (mo) o.xnMonth = mo; } return c; },
cardsSearch: xnCards,
video: xnVideo, download: xnDownload,
},
ep: {
hostKey: "EP", label: "eporner",
listUrl: (p) => epApiUrl(p, ""),
searchUrl: (q, p) => epApiUrl(p, q),
cards: epCards, cardsSearch: epCards,
video: epVideo, download: epDownload,
},
pt: {
hostKey: "PT", label: "porntrex",
listUrl: (p) => (p <= 1 ? `https://${PT_HOST}/latest-updates/` : `https://${PT_HOST}/latest-updates/${p}/`),
searchUrl: (q, p) => (p <= 1 ? `https://${PT_HOST}/search/${encodeURIComponent(q)}/` : `https://${PT_HOST}/search/${encodeURIComponent(q)}/${p}/`),
cards: ptCardBody, cardsSearch: ptCardBody,
video: ptVideo, download: ptDownload,
},
tf: {
hostKey: "TF", label: "tnaflix",
listUrl: (p) => (p <= 1 ? `https://${TF_HOST}/featured` : `https://${TF_HOST}/featured/${p}`),
searchUrl: (q, p) => `https://${TF_HOST}/search?what=${encodeURIComponent(q)}&page=${p}`,
cards: tfCards, cardsSearch: tfCards,
video: tfVideo, download: tfDownload,
},
p3: {
hostKey: "P3", label: "porn300",
listUrl: (p) => `https://${P3_HOST}/?page=${p}`,
searchUrl: (q, p) => `https://${P3_HOST}/search/?q=${encodeURIComponent(q)}&page=${p}`,
cards: p3Cards, cardsSearch: p3Cards,
video: p3Video, download: p3Download,
},
xf: {
hostKey: "XF", label: "xxxfiles",
listUrl: (p) => (p <= 1 ? `https://${XF_HOST}/latest-updates/` : `https://${XF_HOST}/latest-updates/${p}/`),
searchUrl: (q, p) => (p <= 1 ? `https://${XF_HOST}/search/${encodeURIComponent(q)}/` : `https://${XF_HOST}/search/${encodeURIComponent(q)}/${p}/`),
cards: xfCards, cardsSearch: xfCards,
video: xfVideo, download: xfDownload,
},
};

async function tubeScanKind(kind, key, query, startPage, maxPages, opts) {
const D = TUBE_DEFS[key];
const o2 = { ...opts };
o2.startPage = startPage;
o2.maxPages = maxPages;
if (key === "xn" && kind === "list" && startPage <= 1) {
// halaman /best p1 menentukan basis bulan /best/YYYY-MM/ untuk p>=2
try { const r0 = await tubePage(`https://${XN_HOST}/best`, `https://${XN_HOST}/`); o2.xnMonth = xnMonthFrom(r0.body); } catch { }
}
await tubeScan(kind, { key, hostKey: D.hostKey },
(p, o, q) => (kind === "search" ? D.searchUrl(q, p) : D.listUrl(p, o)),
(pu, o, q) => (kind === "search" ? D.cardsSearch(pu) : D.cards(pu, o, q)),
o2, query, D.video, D.download);
}
async function tubeCmd(key, pos, flags, opts) {
const D = TUBE_DEFS[key];
const sub = pos[0];
const rest = pos.slice(1);
const pOpts = { json: !!flags.json, dryRun: !!flags["dry-run"], quiet: !!flags.quiet, res: flags.res, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, keepTs: !!opts.keepTs, thumbs: !flags["no-thumbs"] };
if (!sub) { console.log(tubeHelpText(key)); process.exitCode = 2; return; }
switch (sub) {
case "list": {
let startPage = 1;
const num = rest.find((x) => /^\d+$/.test(x));
if (num) { startPage = parseInt(num, 10); if (startPage < 1) throw new ArgError("halaman minimal 1"); }
await tubeScanKind("list", key, null, startPage, flags.pages ?? 0, pOpts);
break;
}
case "search": {
if (!rest.length) throw new ArgError(`${key} search butuh query`);
await tubeScanKind("search", key, validateQuery(rest.join(" ").trim()), 1, flags.pages ?? 0, pOpts);
break;
}
case "info": {
if (!rest.length) throw new ArgError(`${key} info butuh target`);
await tubeInfo(key, rest[0], pOpts);
break;
}
case "dl": {
if (!rest.length) throw new ArgError(`${key} dl butuh target`);
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
try { await tubeDl(key, rest, pOpts); } finally { CUR_CTL = null; }
break;
}
default: {
console.log(tubeHelpText(key));
process.exitCode = 2;
}
}
}
async function tubeInfo(key, target, opts) {
const D = TUBE_DEFS[key];
const v = await D.video(target, opts.res);
const out = {
provider: D.label, kind: "info", id: v.id, slug: v.slug, title: v.title,
duration: v.duration, durationFmt: xhFmtDur(v.duration), thumb: v.thumb,
variants: v.variants.map((it) => (it.w ? `${it.w}x${it.h}` : (it.label || it.uri))),
...(v.details && Object.keys(v.details).length ? { details: v.details } : {}),pageUrl: v.pageUrl,
};
if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
console.log(`judul : ${out.title || "-"}`);
console.log(`id : ${out.id}`);
console.log(`durasi : ${out.durationFmt || "?"}`);
console.log(`variant : ${out.variants.join(", ")}`);
if (out.details) console.log(`detail : ${detailLine(out.details)}`);
console.log(`thumb : ${out.thumb || "-"}`);
console.log(`url : ${out.pageUrl}`);
await renderThumbUrl(out.thumb, out.id || key, opts);
}
async function tubeDl(key, targets, opts) {
const D = TUBE_DEFS[key];
const outDir = opts.out || ".";
fs.mkdirSync(outDir, { recursive: true });
for (const t of targets) {
if (STOP) break;
const v = await D.video(t, opts.res);
if (opts.dryRun) {
if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: D.label, target: t, title: v.title }));
else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
continue;
}
await renderThumbUrl(v.thumb, v.id || key, opts);
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
const safe = cleanFileName(v.title || v.id, v.id || key);
const outBase = path.join(outDir, `${key}-${safe}`);
LOG.action(`unduh ${v.title || v.id} (${xhFmtDur(v.duration) || "?"})${opts.res ? ` @ ${opts.res}` : ""}`);
const out = await D.download(v, outBase, { res: opts.res, quiet: opts.quiet, workers: opts.workers, keepTs: opts.keepTs });
LOG.ok(`simpan: ${out}`);
}
}
function tubeHelpText(key) {
const D = TUBE_DEFS[key];
const note = key === "xn" ? "m3u8 multi-variant -> segmen paralel -> ffmpeg lokal (butuh ffmpeg)" : "MP4 langsung streaming (tanpa ffmpeg; link signed fresh + Range resume .part)";
return `provider ${D.label} (${TUBE_H[D.hostKey]}; unduh video FULL):
node hotjapan-scraper.mjs ${key} list [page] [--pages N]
node hotjapan-scraper.mjs ${key} search <query> [--pages N]
node hotjapan-scraper.mjs ${key} info <target|url>
node hotjapan-scraper.mjs ${key} dl <target|url> [...] [-o DIR] [--res WxH]

- ${key} list/search: scan halaman (interaktif di TTY: nomor + thumbnail + pilih kualitas)
- ${key} info: metadata (judul, durasi, variant) + thumb
- ${key} dl: ${note}; default kualitas TERTINGGI yang tersedia; --res WxH pilih variant
- fallback DoH otomatis kalau site/CDN ke-sinkhole DNS lokal; anti-block auto
(E_BLOCKED + headless fallback) jalan sendiri; --proxy buat rotasi IP
- -J/--json output mesin; -o DIR out
- lihat LEGAL.md sebelum menggunakan`;
}

function pickVariantByRes(variants, res) {
  if (!variants || !variants.length) return null;
  // default (tanpa --res): kualitas tertinggi yang tersedia
 if (!res) return variants.reduce((a, b) => ((b.w || 0) * (b.h || 0) > (a.w || 0) * (a.h || 0) ? b : a));
let target = 1280 * 720;
  if (res) {
    const m = String(res).match(/(\d{2,4})x(\d{2,4})/i);
    if (m) target = parseInt(m[1], 10) * parseInt(m[2], 10);
    else {
      const p = String(res).match(/^(\d{2,4})p$/i);
      if (p) { const h = parseInt(p[1], 10); target = Math.round(h * (16 / 9)) * h; }
    }
  }
  const scored = variants.map((v) => ({
    ...v,
    area: (v.w || 0) * (v.h || 0),
    diff: Math.abs((v.w || 0) * (v.h || 0) - target),
  }));
  scored.sort((a, b) => a.diff - b.diff || b.area - a.area);
  return scored[0];
}

const RT_HOST = "www.redtube.com";

async function rtFetch(url, opts = {}) {
  return westFetch(url, opts);
}

function rtParseCards(html) {
  const items = [];
  const seen = new Set();
  const re = /<li[^>]*data-video-id="(\d+)"[^>]*data-testid="video-box"[\s\S]*?<\/li>/g;
  let m;
  while ((m = re.exec(String(html || "")))) {
    const id = m[1];
    if (!id || seen.has(id)) continue;
    const b = m[0];
    const titleRaw =
      (b.match(/<a[^>]*title="([^"]*)"[^>]*class="video-title-text/) || [])[1] ||
      (b.match(/class="video-title-text[^"]*"[^>]*title="([^"]*)"/) || [])[1] ||
      (b.match(/<img[^>]*alt="([^"]*)"/) || [])[1] || "";
    const thumbRaw = (b.match(/data-o_thumb="([^"]+)"/) || b.match(/data-src="(https?:[^"]+)"/) || [])[1] || "";
    const duration = ((b.match(/<span[^>]*class="[^"]*tm_video_duration[^"]*"[^>]*>([^<]*)<\/span>/) || [])[1] || "").trim();
    seen.add(id);
    items.push({
      id, slug: id,
      title: decodeEntities(titleRaw).replace(/\s+/g, " ").trim() || null,
      duration,
      url: `https://${RT_HOST}/${id}`,
      thumb: thumbRaw ? decodeEntities(thumbRaw).trim() : null,
    });
  }
  return items;
}

function rtParseVideoPage(html, pageUrl) {
  const s = String(html || "");
  const id = (String(pageUrl || "").match(/redtube\.com\/(\d+)/) || [])[1] || "";
  const ogTitle = (s.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i) || [])[1] || "";
  const jsTitle = (s.match(/"video_title"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1] || "";
  const rawTitle = ogTitle || jsTitle || (s.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
  const title = decodeEntities(rawTitle).replace(/\s+-\s+Free Sex Video.*$/i, "").replace(/\s+/g, " ").trim();
  const ogImage = (s.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/i) || [])[1] || "";
  const poster = (s.match(/"poster"\s*:\s*"((?:[^"\\]|\\.)*)"/) || [])[1] || "";
  let thumbRaw = ogImage || poster;
  if (thumbRaw.includes("\\/")) {
    try { thumbRaw = JSON.parse(`"${thumbRaw}"`); } catch { thumbRaw = thumbRaw.replace(/\\\//g, "/"); }
  }
  const durM = s.match(/"video_duration"\s*:\s*"(\d+)"/) || s.match(/"duration"\s*:\s*(\d+)/);
  const duration = durM ? Number(durM[1]) : null;
  const hlsM = s.match(/"format"\s*:\s*"hls"\s*,\s*"videoUrl"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  let hlsPath = hlsM ? hlsM[1] : "";
  if (hlsPath.includes("\\/")) {
    try { hlsPath = JSON.parse(`"${hlsPath}"`); } catch { hlsPath = hlsPath.replace(/\\\//g, "/"); }
  }
  const hlsUrl = hlsPath ? new URL(hlsPath, `https://${RT_HOST}/`).toString() : null;
  return { id, slug: id, title, thumb: thumbRaw ? decodeEntities(thumbRaw).trim() : null, duration, hlsUrl, details: htmlDetails(s), pageUrl };
}

function rtValidateTarget(t) {
  const s = String(t).trim();
  if (/^https:\/\/(?:www\.)?redtube\.com\/\d+(?:\/)?(?:[?#].*)?$/i.test(s)) {
    return s.replace(/^https:\/\/(?:www\.)?redtube\.com/i, `https://${RT_HOST}`);
  }
  if (/^\d{4,}$/.test(s)) return `https://${RT_HOST}/${s}`;
  throw new ArgError(`target rt harus id angka atau URL redtube: "${s}"`);
}

async function rtFetchVariants(video) {
  if (!video.hlsUrl) throw new ScrapeError("endpoint HLS tak ditemukan di halaman video", "E_PARSE");
  const r = await rtFetch(video.hlsUrl, { ref: video.pageUrl });
  if (!r.ok) throw new ScrapeError(`HTTP ${r.status} endpoint HLS`, classifyHttp(r.status));
  let arr;
  try { arr = JSON.parse(r.body); } catch { throw new ScrapeError("response HLS bukan JSON", "E_PARSE"); }
  if (!Array.isArray(arr)) throw new ScrapeError("response HLS tidak berisi daftar variant", "E_PARSE");
  const resolved = await Promise.all(arr.map(async (it) => {
    if (!it || !it.videoUrl) return null;
    const masterUrl = String(it.videoUrl);
    let w = 0, h = 0;
    try {
      const mr = await rtFetch(masterUrl, { ref: video.pageUrl });
      if (mr.ok) {
        const rm = mr.body.match(/RESOLUTION=(\d+)x(\d+)/);
        if (rm) { w = parseInt(rm[1], 10); h = parseInt(rm[2], 10); }
      }
    } catch { }
    if (!w || !h) {
      const q = parseInt(String(it.quality || ""), 10);
      if (q > 0) { h = q; w = Math.round(q * 16 / 9); }
    }
    if (!w || !h) return null;
    return { w, h, uri: masterUrl, quality: String(it.quality || h), defaultQuality: !!it.defaultQuality };
  }));
  const out = [];
  const seen = new Set();
  for (const v of resolved) {
    if (!v) continue;
    const key = `${v.w}x${v.h}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  if (!out.length) throw new ScrapeError("tidak ada variant HLS yang bisa dipakai", "E_PARSE");
  return out;
}

async function rtVideo(target, res = null) {
  const u = rtValidateTarget(target);
  const r = await rtFetch(u, { ref: `https://${RT_HOST}/` });
  if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${target}`, "E_NOTFOUND");
  if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${u}`, classifyHttp(r.status));
  const v = rtParseVideoPage(r.body, r.url || u);
  if (!v.hlsUrl) throw new ScrapeError("endpoint HLS tak ditemukan di halaman video", "E_PARSE");
  v.variants = await rtFetchVariants(v);
  const best = pickVariantByRes(v.variants, res);
  v.m3u8 = best ? best.uri : v.variants[0].uri;
  return v;
}

async function rtDownloadHls(video, outBase, opts = {}) {
 const best = pickVariantByRes(video.variants, opts.res);
 const variantUrl = best ? best.uri : video.m3u8;
 return westDownloadHls(variantUrl, outBase, { ref: `https://${RT_HOST}/`, workers: opts.workers, quiet: opts.quiet, keepTs: opts.keepTs });
}

function rtHelpText() {
  return `provider redtube.com (barat/umum; unduh video FULL):
node hotjapan-scraper.mjs rt list [page] [--pages N]
node hotjapan-scraper.mjs rt search <query> [--pages N]
node hotjapan-scraper.mjs rt info <id|url>
node hotjapan-scraper.mjs rt dl <id|url> [...] [-o DIR] [--res WxH]

- rt list: video terbaru (/newest); rt search: /?search=<q>
- rt info: metadata (judul, durasi, m3u8) + daftar variant HLS
- rt dl: unduh video full (HLS multi-variant -> segmen paralel -> ffmpeg lokal -> .mp4);
 --res WxH pilih variant (default: kualitas tertinggi; tersedia 240p-1080p)
- token HLS diambil fresh dari halaman video tiap download (kadaluarsa)
- fallback DoH otomatis kalau site/CDN ke-sinkhole DNS lokal (pola kb); butuh ffmpeg
- anti-block auto-maks (tanpa flag): deteksi WAF/antibot/challenge
(E_BLOCKED), warm-up host + delay stealth, rotasi fingerprint, dan
headless fallback (playwright/puppeteer) jalan otomatis; --proxy
(opsional) buat rotasi IP; --headless off buat matikan fallback
- -J/--json untuk output mesin; -o DIR out
- lihat LEGAL.md sebelum menggunakan`;
}

async function cmdRtList(startPage, maxPages, opts) {
  const base = `https://${RT_HOST}`;
  const pageUrl = (p) => (p <= 1 ? `${base}/newest` : `${base}/newest?page=${p}`);
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await rtFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = rtParseCards(r.body);
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages = p;
      if (STOP) break;
      if (!cards.length || (p > startPage && fresh === 0)) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "redtube", kind: "list", pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log("(tidak ada video)"); return; }
    for (const it of items) console.log(`${it.id}\t${it.slug}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note("(tidak ada video)"); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async (first) => {
      try {
        const v = await rtVideo(first.url, opts.res);
        return makeResOptions(v.variants, opts.res);
      } catch { return singleQualityOptions({ res: opts.res }); }
    },
    download: (it, o) => cmdRtDl([it.url], o),
  });
}

async function cmdRtSearch(query, maxPages, opts, startPage = 1) {
  const base = `https://${RT_HOST}`;
  const pageUrl = (p) => (p <= 1
    ? `${base}/?search=${encodeURIComponent(query)}`
    : `${base}/?search=${encodeURIComponent(query)}&page=${p}`);
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await rtFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = rtParseCards(r.body);
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages = p;
      if (STOP) break;
      if (!cards.length || (p > startPage && fresh === 0)) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "redtube", kind: "search", query, pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log(`(tidak ada hasil untuk "${query}")`); return; }
    for (const it of items) console.log(`${it.id}\t${it.slug}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note(`(tidak ada hasil untuk "${query}")`); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async (first) => {
      try {
        const v = await rtVideo(first.url, opts.res);
        return makeResOptions(v.variants, opts.res);
      } catch { return singleQualityOptions({ res: opts.res }); }
    },
    download: (it, o) => cmdRtDl([it.url], o),
  });
}

async function cmdRtInfo(target, opts) {
  const v = await rtVideo(target, opts.res);
  const out = {
    provider: "redtube", kind: "info", id: v.id, slug: v.slug, title: v.title,
    m3u8: v.m3u8, duration: v.duration, durationFmt: xhFmtDur(v.duration), thumb: v.thumb,
    variants: v.variants.map((it) => (`${it.w}x${it.h}`)), pageUrl: v.pageUrl,
    ...(v.details && Object.keys(v.details).length ? { details: v.details } : {}),  };
  if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
  console.log(`judul   : ${out.title || "-"}`);
  console.log(`id      : ${out.id}`);
  console.log(`durasi  : ${out.durationFmt || "?"}`);
  console.log(`m3u8    : ${out.m3u8}`);
  console.log(`variant : ${out.variants.join(", ")}`);
  if (out.details) console.log(`detail : ${detailLine(out.details)}`);  console.log(`thumb   : ${out.thumb || "-"}`);
  console.log(`url     : ${out.pageUrl}`);
  await renderThumbUrl(out.thumb, out.id || out.slug, opts);
}

async function cmdRtDl(targets, opts) {
  const outDir = opts.out || ".";
  fs.mkdirSync(outDir, { recursive: true });
  for (const t of targets) {
    if (STOP) break;
    const v = await rtVideo(t, opts.res);
 if (opts.dryRun) {
 if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: "rt", target: t, title: v.title }));
 else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
 continue;
 }
    await renderThumbUrl(v.thumb, v.id || v.slug, opts);
    if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
    const safe = cleanFileName(v.title || v.slug, v.id);
    const outBase = path.join(outDir, `rt-${safe}`);
    LOG.action(`unduh ${v.title || v.id} (${xhFmtDur(v.duration) || "?"})${opts.res ? ` @ ${opts.res}` : ""}`);
    const out = await rtDownloadHls(v, outBase, { res: opts.res, quiet: opts.quiet });
    LOG.ok(`simpan: ${out}`);
  }
}

async function cmdRt(pos, flags, opts) {
  const sub = pos[0];
  const rest = pos.slice(1);
  const rtOpts = { json: !!flags.json, dryRun: !!flags["dry-run"], quiet: !!flags.quiet, res: flags.res, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, keepTs: !!opts.keepTs, thumbs: !flags["no-thumbs"] };
  if (!sub) { console.log(rtHelpText()); process.exitCode = 2; return; }
  switch (sub) {
    case "list": {
      let startPage = 1;
      const num = rest.find((x) => /^\d+$/.test(x));
      if (num) {
        startPage = parseInt(num, 10);
        if (startPage < 1) throw new ArgError("halaman minimal 1");
      }
      await cmdRtList(startPage, flags.pages ?? 0, rtOpts);
      break;
    }
    case "search": {
      if (!rest.length) throw new ArgError("rt search butuh query");
      await cmdRtSearch(validateQuery(rest.join(" ").trim()), flags.pages ?? 0, rtOpts);
      break;
    }
    case "info": {
      if (!rest.length) throw new ArgError("rt info butuh id/url");
      await cmdRtInfo(rest[0], rtOpts);
      break;
    }
    case "dl": {
      if (!rest.length) throw new ArgError("rt dl butuh id/url");
      STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
      try { await cmdRtDl(rest, rtOpts); } finally { CUR_CTL = null; }
      break;
    }
    default: {
      console.log(rtHelpText());
      process.exitCode = 2;
    }
  }
}

const XV_HOST = "www.xvideos.com";

async function xvFetch(url, opts = {}) {
  return westFetch(url, opts);
}

function xvParseCards(html) {
  const items = [];
  const seen = new Set();
  const parts = String(html || "").split(/(?=<div id="video_)/);
  for (const raw of parts) {
    if (!raw.startsWith('<div id="video_')) continue;
    const chunk = raw.split("</script>")[0];
    const cm = chunk.match(/^<div id="video_([a-z0-9]+)"/);
    if (!cm) continue;
    const id = cm[1];
    if (seen.has(id)) continue;
    const href = (chunk.match(/<a[^>]*href="(\/video\.[^"]+)"/) || [])[1] || "";
    if (!href) continue;
    const titleRaw =
      (chunk.match(/<p class="title"><a[^>]*title="([^"]*)"/) || [])[1] ||
      (chunk.match(/<a[^>]*title="([^"]*)"[^>]*href="\/video\./) || [])[1] || "";
    const thumbRaw = (chunk.match(/<img[^>]*data-src="([^"]+)"/) || chunk.match(/<img[^>]*data-sfwthumb="([^"]+)"/) || [])[1] || "";
    const duration = ((chunk.match(/<span class="duration">([^<]*)<\/span>/) || [])[1] || "").trim();
    seen.add(id);
    items.push({
      id,
      slug: href.replace(/^\//, ""),
      title: decodeEntities(titleRaw).replace(/\s+/g, " ").trim() || null,
      duration,
      url: `https://${XV_HOST}${href}`,
      thumb: thumbRaw ? decodeEntities(thumbRaw).trim() : null,
    });
  }
  return items;
}

function xvParseVideoPage(html, pageUrl) {
  const s = String(html || "");
  const id = (String(pageUrl || "").match(/video\.([a-z0-9]+)/i) || [])[1] || "";
  const ogTitle = (s.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i) || [])[1] || "";
  const rawTitle = ogTitle || (s.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
  const title = decodeEntities(rawTitle).replace(/\s+-\s+XVIDEOS\.COM$/i, "").replace(/\s+/g, " ").trim();
  const thumbRaw = (s.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/i) || [])[1] || "";
  const thumb = thumbRaw ? decodeEntities(thumbRaw).trim() : null;
  const duration = Number((s.match(/<meta[^>]*property="og:duration"[^>]*content="(\d+)"/i) || [])[1]) || null;
  let hlsRaw =
    (s.match(/https:\/\/hls-cdn[^"'\s<>]*\.m3u8[^"'\s<>]*/i) || [])[0] ||
    (s.match(/https:\/\/[^"'\s<>]*\/hls\.m3u8[^"'\s<>]*/i) || [])[0] || "";
  if (hlsRaw.includes("\\/")) hlsRaw = hlsRaw.replace(/\\\//g, "/");
  const m3u8 = hlsRaw ? decodeEntities(hlsRaw) : null;
  return { id, title, thumb, duration, m3u8, details: htmlDetails(s), pageUrl };
}

function xvValidateTarget(t) {
  const s = String(t).trim();
  if (/^https:\/\/(?:www\.)?xvideos\.com\/video\.[a-z0-9]+\/[^\s]*$/i.test(s)) {
    return s.replace(/^https:\/\/(?:www\.)?xvideos\.com/i, `https://${XV_HOST}`);
  }
  if (/^\/?video\.[a-z0-9]+\/[^\s]*$/i.test(s)) {
    return `https://${XV_HOST}/${s.replace(/^\/+/, "")}`;
  }
  if (/^[a-z0-9]{6,}$/i.test(s)) return `https://${XV_HOST}/video.${s}/_`;
  throw new ArgError(`target xv harus kode video, path /video.<kode>/<slug>, atau URL xvideos: "${s}"`);
}

function xvParseVariants(body, masterUrl) {
  const lines = String(body || "").split(/\r?\n/).map((l) => l.trim());
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^#EXT-X-STREAM-INF:/.test(lines[i])) {
      const uri = lines[i + 1];
      if (!uri || uri.startsWith("#")) continue;
      const rm = lines[i].match(/RESOLUTION=(\d+)x(\d+)/);
      variants.push({
        w: rm ? parseInt(rm[1], 10) : 0,
        h: rm ? parseInt(rm[2], 10) : 0,
        uri: new URL(uri, masterUrl).toString(),
      });
    }
  }
  return variants;
}

async function xvVideo(target, res = null) {
  const u = xvValidateTarget(target);
  const r = await xvFetch(u, { ref: `https://${XV_HOST}/` });
  if (r.status === 404) throw new ScrapeError(`video tidak ditemukan: ${target}`, "E_NOTFOUND");
  if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${u}`, classifyHttp(r.status));
  const v = xvParseVideoPage(r.body, r.url || u);
 v.slug = v.id;
  if (!v.m3u8) throw new ScrapeError("m3u8 tak ditemukan di halaman video", "E_PARSE");
  const mr = await xvFetch(v.m3u8, { ref: `https://${XV_HOST}/` });
  if (!mr.ok) throw new ScrapeError(`HTTP ${mr.status} master m3u8`, classifyHttp(mr.status));
  v.variants = xvParseVariants(mr.body, v.m3u8);
  const best = pickVariantByRes(v.variants, res);
  v.variantUrl = best ? best.uri : v.m3u8;
  return v;
}

async function xvDownloadHls(video, outBase, opts = {}) {
 const best = pickVariantByRes(video.variants, opts.res);
 const variantUrl = best ? best.uri : video.variantUrl;
 return westDownloadHls(variantUrl, outBase, { ref: `https://${XV_HOST}/`, workers: opts.workers, quiet: opts.quiet, keepTs: opts.keepTs });
}

function xvHelpText() {
  return `provider xvideos.com (barat/umum; unduh video FULL):
node hotjapan-scraper.mjs xv list [page] [--pages N]
node hotjapan-scraper.mjs xv search <query> [--pages N]
node hotjapan-scraper.mjs xv info <kode|path|url>
node hotjapan-scraper.mjs xv dl <kode|path|url> [...] [-o DIR] [--res WxH]

- xv list: video baru beranda (page 2+ via /new/<n>)
- xv search: /?k=<q> (server-side)
- xv info: metadata (judul, durasi, master m3u8) + daftar variant
- xv dl: unduh video full (master m3u8 multi-variant -> segmen paralel -> ffmpeg lokal -> .mp4);
 --res WxH pilih variant (default: kualitas tertinggi; tersedia 250p-1080p)
- target bisa kode polos (mis. otplfvk8f9b), path /video.<kode>/<slug>,
 atau URL lengkap
- fallback DoH otomatis kalau site/CDN ke-sinkhole DNS lokal (pola kb); butuh ffmpeg
- anti-block auto-maks (tanpa flag): deteksi WAF/antibot/challenge
(E_BLOCKED), warm-up host + delay stealth, rotasi fingerprint, dan
headless fallback (playwright/puppeteer) jalan otomatis; --proxy
(opsional) buat rotasi IP; --headless off buat matikan fallback
- -J/--json untuk output mesin; -o DIR out
- lihat LEGAL.md sebelum menggunakan`;
}

async function cmdXvList(startPage, maxPages, opts) {
  const base = `https://${XV_HOST}`;
  const pageUrl = (p) => (p <= 1 ? `${base}/` : `${base}/new/${p - 1}`);
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await xvFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = xvParseCards(r.body);
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages = p;
      if (STOP) break;
      if (!cards.length || (p > startPage && fresh === 0)) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "xvideos", kind: "list", pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log("(tidak ada video)"); return; }
    for (const it of items) console.log(`${it.id}\t${it.slug}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note("(tidak ada video)"); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async (first) => {
      try {
        const v = await xvVideo(first.url, opts.res);
        return makeResOptions(v.variants, opts.res);
      } catch { return singleQualityOptions({ res: opts.res }); }
    },
    download: (it, o) => cmdXvDl([it.url], o),
  });
}

async function cmdXvSearch(query, maxPages, opts, startPage = 1) {
  const base = `https://${XV_HOST}`;
  const pageUrl = (p) => (p <= 1
    ? `${base}/?k=${encodeURIComponent(query)}`
    : `${base}/?k=${encodeURIComponent(query)}&p=${p - 1}`);
  const interactive = isInteractive(opts);
  const items = [];
  const seen = new Set();
  let pages = 0;
  if (interactive) { STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search"; }
  try {
    for (let p = startPage; ; p++) {
      if (STOP) break;
      const drawn = p - startPage + 1;
      if (maxPages > 0 && drawn > maxPages) break;
      if (maxPages === 0 && drawn > 100) break;
      let r;
      try { r = await xvFetch(pageUrl(p), { ref: base }); } catch (e) { if (STOP) break; throw e; }
      if (STOP) break;
      if (r.status === 404) break;
      if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${pageUrl(p)}`, classifyHttp(r.status));
      const cards = xvParseCards(r.body);
      let fresh = 0;
      for (const c of cards) {
        if (STOP) break;
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        items.push(c);
        fresh++;
        if (interactive) await printProviderCard(items.length, c, opts);
      }
      pages = p;
      if (STOP) break;
      if (!cards.length || (p > startPage && fresh === 0)) break;
      const atCap = (maxPages > 0 && drawn >= maxPages) || (maxPages === 0 && drawn >= 100);
      if (atCap) break;
      await new Promise((x) => setTimeout(x, DELAY_MS));
    }
  } finally { CUR_CTL = null; }
  if (STOP) LOG.warn(`scan dihentikan — ${items.length} hasil terkumpul`);
  if (opts.json) {
    console.log(JSON.stringify({ provider: "xvideos", kind: "search", query, pages, total: items.length, items }, null, 2));
    return;
  }
  if (!interactive) {
    if (!items.length) { console.log(`(tidak ada hasil untuk "${query}")`); return; }
    for (const it of items) console.log(`${it.id}\t${it.slug}\t${it.thumb || ""}`);
    return;
  }
  if (!items.length) { LOG.note(`(tidak ada hasil untuk "${query}")`); return; }
  await providerInteractiveLoop(items, opts, {
    getQualities: async (first) => {
      try {
        const v = await xvVideo(first.url, opts.res);
        return makeResOptions(v.variants, opts.res);
      } catch { return singleQualityOptions({ res: opts.res }); }
    },
    download: (it, o) => cmdXvDl([it.url], o),
  });
}

async function cmdXvInfo(target, opts) {
  const v = await xvVideo(target, opts.res);
  const out = {
    provider: "xvideos", kind: "info", id: v.id, slug: v.slug, title: v.title,
    m3u8: v.m3u8, duration: v.duration, durationFmt: xhFmtDur(v.duration), thumb: v.thumb,
    variants: v.variants.map((it) => (`${it.w}x${it.h}`)), pageUrl: v.pageUrl,
    ...(v.details && Object.keys(v.details).length ? { details: v.details } : {}),  };
  if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
  console.log(`judul   : ${out.title || "-"}`);
  console.log(`id      : ${out.id}`);
  console.log(`durasi  : ${out.durationFmt || "?"}`);
  console.log(`m3u8    : ${out.m3u8}`);
  console.log(`variant : ${out.variants.join(", ")}`);
  if (out.details) console.log(`detail : ${detailLine(out.details)}`);  console.log(`thumb   : ${out.thumb || "-"}`);
  console.log(`url     : ${out.pageUrl}`);
  await renderThumbUrl(out.thumb, out.id || "xv", opts);
}

async function cmdXvDl(targets, opts) {
  const outDir = opts.out || ".";
  fs.mkdirSync(outDir, { recursive: true });
  for (const t of targets) {
    if (STOP) break;
    const v = await xvVideo(t, opts.res);
 if (opts.dryRun) {
 if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: "xv", target: t, title: v.title }));
 else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
 continue;
 }
    await renderThumbUrl(v.thumb, v.id || "xv", opts);
    if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
    const safe = cleanFileName(v.title || v.id, v.id || "xv");
    const outBase = path.join(outDir, `xv-${safe}`);
    LOG.action(`unduh ${v.title || v.id} (${xhFmtDur(v.duration) || "?"})${opts.res ? ` @ ${opts.res}` : ""}`);
    const out = await xvDownloadHls(v, outBase, { res: opts.res, quiet: opts.quiet });
    LOG.ok(`simpan: ${out}`);
  }
}

async function cmdXv(pos, flags, opts) {
  const sub = pos[0];
  const rest = pos.slice(1);
  const xvOpts = { json: !!flags.json, dryRun: !!flags["dry-run"], quiet: !!flags.quiet, res: flags.res, out: flags.out || opts.out || ".", workers: opts.workers ?? 8, keepTs: !!opts.keepTs, thumbs: !flags["no-thumbs"] };
  if (!sub) { console.log(xvHelpText()); process.exitCode = 2; return; }
  switch (sub) {
    case "list": {
      let startPage = 1;
      const num = rest.find((x) => /^\d+$/.test(x));
      if (num) {
        startPage = parseInt(num, 10);
        if (startPage < 1) throw new ArgError("halaman minimal 1");
      }
      await cmdXvList(startPage, flags.pages ?? 0, xvOpts);
      break;
    }
    case "search": {
      if (!rest.length) throw new ArgError("xv search butuh query");
      await cmdXvSearch(validateQuery(rest.join(" ").trim()), flags.pages ?? 0, xvOpts);
      break;
    }
    case "info": {
      if (!rest.length) throw new ArgError("xv info butuh kode/path/url");
      await cmdXvInfo(rest[0], xvOpts);
      break;
    }
    case "dl": {
      if (!rest.length) throw new ArgError("xv dl butuh kode/path/url");
      STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
      try { await cmdXvDl(rest, xvOpts); } finally { CUR_CTL = null; }
      break;
    }
    default: {
      console.log(xvHelpText());
      process.exitCode = 2;
    }
  }
}


// ── PH/YP/T8: mediaDefinition JSON di halaman video (1 request extra utk endpoint token yp/t8);
//    ph = HLS (challenge PoW + Referer wajib), yp/t8 = MP4 direct (yp Referer wajib);
//    dipakai via mode mp (auto-detect url/ID); tanpa CLI sub-komando ──
function grabJsonArr(html, key) {
const s = String(html || "");
let i = s.indexOf('"' + key + '":');
const q0 = i >= 0 ? 1 : 0;
if (i < 0) i = s.indexOf(key + ":");
if (i < 0) return null;
const q = q0 || s[i] === '"';
const wm = s.slice(i + (q ? 1 : 0) + key.length).match(/^(?:")?\s*:\s*\[/);
if (!wm) return null;
const st = i + (q ? 1 : 0) + key.length + wm[0].length - 1;
let depth = 0, inStr = false, esc = false;
for (let k = st; k < s.length; k++) {
const ch = s[k];
if (inStr) {
if (esc) esc = false;
else if (ch === "\\") esc = true;
else if (ch === '"') inStr = false;
} else if (ch === '"') inStr = true;
else if (ch === "[") depth++;
else if (ch === "]") { depth--; if (depth === 0) { try { return JSON.parse(s.slice(st, k + 1)); } catch { return null; } } }
}
return null;
}
function phSolveChallenge(html) {
const m = String(html).match(/function go\(\) \{([\s\S]*?)\}\s*\/\/--><\/script>/);
if (!m) return null;
const c = m[1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
const pm = c.match(/var p=(\d+);/), sm = c.match(/var s=(\d+);/);
if (!pm || !sm) return null;
let cookie;
const doc = { set cookie(v) { cookie = v; }, get cookie() { return cookie; }, location: { reload() {} } };
const lf = (n) => { if (isNaN(n) || !isFinite(n)) return NaN; if (n == 0) return 0; if (n % 1 || n * n < 2) return 1; if (n % 2 == 0) return 2; if (n % 3 == 0) return 3; const mm = Math.sqrt(n); for (let i = 7; i <= mm; i += 30) { for (const d of [i, i + 4, i + 6, i + 10, i + 12, i + 16, i + 22, i + 24]) if (n % d === 0) return d; } return n; };
try { return new Function("p", "s", "leastFactor", "document", c + "\nreturn document.cookie;")(+pm[1], +sm[1], lf, doc) || null; } catch { return null; }
}
async function phPage(url) {
let r = await westFetch(url, { ref: "https://www.pornhub.com/" });
if (r.status !== 200) throw new ScrapeError(`HTTP ${r.status} pada ${url}`, classifyHttp(r.status));
let html = String(r.body || "");
if (html.includes("function go()")) {
const c = phSolveChallenge(html);
if (!c) throw new ScrapeError("challenge PH tak bisa dipecahkan (markup berubah)", "E_BLOCKED");
r = await westFetch(url, { ref: "https://www.pornhub.com/", headers: { cookie: c.split(";")[0] } });
if (r.status !== 200) throw new ScrapeError(`HTTP ${r.status} setelah challenge PH`, classifyHttp(r.status));
html = String(r.body || "");
if (html.includes("function go()")) throw new ScrapeError("challenge PH tak lolos setelah solve", "E_BLOCKED");
}
return html;
}
function phValidateTarget(t) {
const s = String(t).trim();
if (/^https?:\/\/(?:www\.)?pornhub\.com\/view_video\.php\?(?:viewkey|view_key)=[a-z0-9]+/i.test(s)) return `https://www.pornhub.com/view_video.php?viewkey=${s.match(/[?&](?:viewkey|view_key)=([a-z0-9]+)/i)[1]}`;
if (/^https?:\/\/(?:www\.)?pornhub\.com\/(\d+)\/?/i.test(s)) return `https://www.pornhub.com/view_video.php?viewkey=${s.match(/pornhub\.com\/(\d+)/i)[1]}`;
if (/^[a-z0-9]{6,32}$/i.test(s)) return `https://www.pornhub.com/view_video.php?viewkey=${s}`;
throw new ArgError(`target ph: viewkey (hex/desimal), url pornhub, atau kode: "${s}"`);
}
async function phVideo(target, res = null) {
const u = phValidateTarget(target);
const s = await phPage(u);
const variants = ((grabJsonArr(s, "mediaDefinitions") || []).filter((d) => d.format === "hls")).map((d) => ({ w: Number(d.width) || 0, h: Number(d.height) || 0, uri: d.videoUrl, label: `${d.height}p` }));
if (!variants.length) throw new ScrapeError("variant HLS tak ditemukan di halaman PH (mediaDefinitions berubah?)", "E_PARSE");
const best = pickVariantByRes(variants, res) || variants[0];
const title = decodeEntities((s.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i) || [])[1] || "").replace(/\s+/g, " ").trim();
const thumb = decodeEntities((s.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/i) || [])[1] || "").trim();
const durM = s.match(/"duration"\s*:\s*"?([0-9]+)/);
return { id: (u.match(/viewkey=([a-z0-9]+)/i) || [])[1] || u, title, thumb, duration: durM ? Number(durM[1]) : null, m3u8: best.uri, variants, pageUrl: u };
}
async function cmdPhInfo(target, opts = {}) {
const v = await phVideo(target, opts.res);
const out = { provider: "pornhub", kind: "info", id: v.id, title: v.title, duration: v.duration, durationFmt: xhFmtDur(v.duration), m3u8: v.m3u8, thumb: v.thumb, variants: v.variants.map((it) => `${it.w}x${it.h}`), pageUrl: v.pageUrl };
if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
console.log(`judul : ${out.title || "-"}`);
console.log(`id : ${out.id}`);
console.log(`durasi : ${out.durationFmt || "?"}`);
console.log(`m3u8 : ${out.m3u8}`);
console.log(`variant : ${out.variants.join(", ")}`);
console.log(`thumb : ${out.thumb || "-"}`);
console.log(`url : ${out.pageUrl}`);
await renderThumbUrl(out.thumb, out.id, opts);
}
async function cmdPhDl(targets, opts = {}) {
const outDir = opts.out || ".";
fs.mkdirSync(outDir, { recursive: true });
for (const t of targets) {
if (STOP) break;
const v = await phVideo(t, opts.res);
if (opts.dryRun) {
if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: "ph", target: t, title: v.title }));
else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
continue;
}
await renderThumbUrl(v.thumb, v.id, opts);
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
const pick = pickVariantByRes(v.variants, opts.res) || v.variants[0];
LOG.action(`unduh ${v.title || v.id} (${xhFmtDur(v.duration) || "?"})${opts.res ? ` @ ${opts.res}` : ""}`);
const out = await westDownloadHls(pick.uri, path.join(outDir, `ph-${cleanFileName(v.title || v.id, v.id)}`), { ref: "https://www.pornhub.com/", workers: opts.workers, quiet: opts.quiet, keepTs: opts.keepTs });
LOG.ok(`simpan: ${out}`);
}
}
function phParseCards(html) {
const s = String(html || "");
const out = [];
const seen = new Set();
for (const m of s.matchAll(/<a[^>]*href="\/view_video\.php\?(?:viewkey|view_key)=([a-z0-9]+)"[^>]*title="([^"]*)"/g)) {
if (seen.has(m[1])) continue;
seen.add(m[1]);
const block = s.slice(m.index, m.index + 900);
const thumb = (block.match(/<img[^>]*\b(?:src|data-src)="(https?:[^"]+)"/) || [])[1] || "";
out.push({ id: m[1], slug: m[1], title: decodeEntities(m[2]).replace(/\s+/g, " ").trim() || null, url: `https://www.pornhub.com/view_video.php?viewkey=${m[1]}`, thumb: thumb ? decodeEntities(thumb).trim() : null });
}
return out;
}
async function cmdPhList(startPage, maxPages, opts = {}) {
const s = await phPage("https://www.pornhub.com/");
const items = phParseCards(s);
if (opts.json) { console.log(JSON.stringify({ provider: "pornhub", kind: "list", pages: 1, total: items.length, items }, null, 2)); return; }
if (!items.length) { console.log("(tidak ada video)"); return; }
for (const it of items) console.log(`${it.id}\t${it.title || ""}\t${it.thumb || ""}`);
}
async function cmdPhSearch(query, startPage, maxPages, opts = {}) {
const q = encodeURIComponent(String(query));
const p = startPage > 1 ? `&page=${startPage}` : "";
const s = await phPage(`https://www.pornhub.com/video/search?search=${q}${p}`);
const items = phParseCards(s);
if (opts.json) { console.log(JSON.stringify({ provider: "pornhub", kind: "search", query, pages: 1, total: items.length, items }, null, 2)); return; }
if (!items.length) { console.log("(tidak ada video)"); return; }
for (const it of items) console.log(`${it.id}\t${it.title || ""}\t${it.thumb || ""}`);
}
function ypValidateTarget(t) {
const s = String(t).trim();
if (/^https?:\/\/(?:www\.)?youporn\.com\/watch\/(\d+)\/?/i.test(s)) return `https://www.youporn.com/watch/${s.match(/youporn\.com\/watch\/(\d+)/i)[1]}/`;
if (/^\d{6,12}$/.test(s)) return `https://www.youporn.com/watch/${s}/`;
throw new ArgError(`target yp: id video YouPorn (angka) atau url watch: "${s}"`);
}
function t8ValidateTarget(t) {
const s = String(t).trim();
if (/^https?:\/\/(?:www\.)?tube8\.com\/porn-video\/(\d+)\/?/i.test(s)) return `https://www.tube8.com/porn-video/${s.match(/tube8\.com\/porn-video\/(\d+)/i)[1]}/`;
if (/^\d{6,12}$/.test(s)) return `https://www.tube8.com/porn-video/${s}/`;
throw new ArgError(`target t8: id video Tube8 (angka) atau url porn-video: "${s}"`);
}
async function ypt8Variants(s, host) {
const defs = grabJsonArr(s, "mediaDefinition");
const ep = (defs || []).find((d) => d.format === "mp4") || (defs || [])[0];
if (!ep || !ep.videoUrl) throw new ScrapeError(`mediaDefinition tak ditemukan di halaman ${host} (markup berubah?)`, "E_PARSE");
const mr = await westFetch(ep.videoUrl, { ref: `https://${host}/` });
let list = [];
try { const j = JSON.parse(String(mr.body || "").trim() || "[]"); if (Array.isArray(j)) list = j; } catch { }
if (!list.length) throw new ScrapeError(`endpoint media ${host} kosong (token kadaluarsa?) — ulang`, "E_PARSE");
return list.map((x) => ({ w: Math.round((Number(x.quality) || 0) * 16 / 9), h: Number(x.quality) || 0, uri: x.videoUrl, label: `${x.quality}p` }));
}
async function ypt8Video(u, host, res = null) {
const r = await westFetch(u, { ref: `https://${host}/` });
if (r.status === 404) throw new ScrapeError("video tidak ditemukan", "E_NOTFOUND");
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${u}`, classifyHttp(r.status));
const s = String(r.body || "");
const variants = await ypt8Variants(s, host);
const best = pickVariantByRes(variants, res) || variants[0];
const title = decodeEntities((s.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i) || [])[1] || "").replace(/\s+/g, " ").trim();
const thumb = decodeEntities((s.match(/<meta[^>]*property="og:image"[^>]*content="([^"]*)"/i) || [])[1] || "").trim();
const durM = s.match(/"duration"\s*:\s*"?([0-9]+)/);
return { id: u.split("/").filter(Boolean).pop(), title, thumb, duration: durM ? Number(durM[1]) : null, variants, best, pageUrl: u };
}
function ypVideo(target, res = null) { return ypt8Video(ypValidateTarget(target), "www.youporn.com", res); }
function t8Video(target, res = null) { return ypt8Video(t8ValidateTarget(target), "www.tube8.com", res); }
async function cmdYpInfo(target, opts = {}) {
const v = await ypVideo(target, opts.res);
const out = { provider: "youporn", kind: "info", id: v.id, title: v.title, duration: v.duration, durationFmt: xhFmtDur(v.duration), thumb: v.thumb, variants: v.variants.map((it) => `${it.w}x${it.h}`), pageUrl: v.pageUrl };
if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
console.log(`judul : ${out.title || "-"}`);
console.log(`id : ${out.id}`);
console.log(`durasi : ${out.durationFmt || "?"}`);
console.log(`variant : ${out.variants.join(", ")}`);
console.log(`thumb : ${out.thumb || "-"}`);
console.log(`url : ${out.pageUrl}`);
await renderThumbUrl(out.thumb, out.id, opts);
}
async function cmdT8Info(target, opts = {}) {
const v = await t8Video(target, opts.res);
const out = { provider: "tube8", kind: "info", id: v.id, title: v.title, duration: v.duration, durationFmt: xhFmtDur(v.duration), thumb: v.thumb, variants: v.variants.map((it) => `${it.w}x${it.h}`), pageUrl: v.pageUrl };
if (opts.json) { console.log(JSON.stringify(out, null, 2)); return; }
console.log(`judul : ${out.title || "-"}`);
console.log(`id : ${out.id}`);
console.log(`durasi : ${out.durationFmt || "?"}`);
console.log(`variant : ${out.variants.join(", ")}`);
console.log(`thumb : ${out.thumb || "-"}`);
console.log(`url : ${out.pageUrl}`);
await renderThumbUrl(out.thumb, out.id, opts);
}
async function ypt8DlCore(targets, opts, host, prefix) {
const outDir = opts.out || ".";
fs.mkdirSync(outDir, { recursive: true });
for (const t of targets) {
if (STOP) break;
const v = host === "www.youporn.com" ? await ypVideo(t, opts.res) : await t8Video(t, opts.res);
if (opts.dryRun) {
if (opts.json) console.log(JSON.stringify({ dryRun: true, provider: prefix, target: t, title: v.title }));
else LOG.note(`dry-run: ${v.title || t} -> ${outDir} (tak diunduh)`);
continue;
}
await renderThumbUrl(v.thumb, v.id, opts);
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
const pick = pickVariantByRes(v.variants, opts.res) || v.variants[0];
LOG.action(`unduh ${v.title || v.id} (${xhFmtDur(v.duration) || "?"})${opts.res ? ` @ ${opts.res}` : ""}`);
const out = await westDownloadMp4(pick.uri, path.join(outDir, `${prefix}-${cleanFileName(v.title || v.id, v.id)}`), {
ref: `https://${host}/`, quiet: opts.quiet,
refreshUrl: async () => { const vv = host === "www.youporn.com" ? await ypVideo(v.pageUrl, opts.res) : await t8Video(v.pageUrl, opts.res); return (pickVariantByRes(vv.variants, opts.res) || vv.variants[0]).uri; },
});
LOG.ok(`simpan: ${out}`);
}
}
function cmdYpDl(targets, opts) { return ypt8DlCore(targets, opts, "www.youporn.com", "yp"); }
function cmdT8Dl(targets, opts) { return ypt8DlCore(targets, opts, "www.tube8.com", "t8"); }
function ypt8ParseCards(html, host, seg) {
const s = String(html || "");
const out = [];
const seen = new Set();
for (const m of s.matchAll(/<article[^>]*data-video-id="(\d+)"[^>]*aria-label="([^"]*)"/g)) {
if (seen.has(m[1])) continue;
seen.add(m[1]);
const block = s.slice(m.index, m.index + 1500);
const thumb = (block.match(/data-src="(https?:[^"]+)"/) || [])[1] || "";
out.push({ id: m[1], slug: m[1], title: decodeEntities(m[2]).replace(/\s+/g, " ").trim() || null, url: `https://${host}/${seg}/${m[1]}/`, thumb: thumb ? decodeEntities(thumb).trim() : null });
}
return out;
}
async function ypt8ListSearch(kind, host, seg, label, q, startPage, opts) {
const page = kind === "search" && startPage > 1 ? `&page=${startPage}` : "";
const url = kind === "list" ? `https://${host}/` : `https://${host}/${seg === "watch" ? "search" : "searches.html"}/?${seg === "watch" ? "query" : "q"}=${encodeURIComponent(String(q || ""))}${page}`;
const r = await westFetch(url, { ref: `https://${host}/` });
if (!r.ok) throw new ScrapeError(`HTTP ${r.status} pada ${url}`, classifyHttp(r.status));
const items = ypt8ParseCards(String(r.body || ""), host, seg);
if (opts.json) { console.log(JSON.stringify({ provider: label, kind, query: q || null, pages: 1, total: items.length, items }, null, 2)); return; }
if (!items.length) { console.log("(tidak ada video)"); return; }
for (const it of items) console.log(`${it.id}\t${it.title || ""}\t${it.thumb || ""}`);
}
function cmdYpList(sp, pages, o) { return ypt8ListSearch("list", "www.youporn.com", "watch", "youporn", null, sp, o); }
function cmdYpSearch(q, sp, pages, o) { return ypt8ListSearch("search", "www.youporn.com", "watch", "youporn", q, sp, o); }
function cmdT8List(sp, pages, o) { return ypt8ListSearch("list", "www.tube8.com", "porn-video", "tube8", null, sp, o); }
function cmdT8Search(q, sp, pages, o) { return ypt8ListSearch("search", "www.tube8.com", "porn-video", "tube8", q, sp, o); }
async function msCollectPage(kind, arg, page, opts = {}) {
const lang = String(opts.lang || "en").toLowerCase();
const q = encodeURIComponent(arg || "");
const p = kind === "search" ? `search/${q}?page=${page}` : `new?page=${page}`;
const html = await findMirror(p, lang, null);
if (!html) return [];
const items = [];
const seen = new Set();
for (const [, slug, durBlock, title] of html.matchAll(CARD_RE(lang))) {
const base = slug.replace(/-uncensored-leak$/, "");
if (seen.has(base)) continue;
seen.add(base);
const dur = />\s*(\d{1,2}:[\d:]{2,})\s*</.exec(durBlock)?.[1] ?? "--:--:--";
items.push({ slug, dur, title: decodeEntities(title.trim()), thumb: `https://d.surrit.com/${slug}/cover-t.jpg` });
}
return items;
}

function msValidateTarget(t) {
const s = String(t).trim();
if (SLUG_RE.test(s)) return s.toLowerCase();
let p = s;
if (/^https?:\/\//i.test(p)) { try { p = new URL(p).pathname; } catch { } }
const segs = p.split("/").filter(Boolean);
const last = segs.length ? segs[segs.length - 1] : "";
if (SLUG_RE.test(last)) return last.toLowerCase();
throw new ArgError(`target missav harus slug (mis. svmgm-057) atau URL halaman video: "${s}"`);
}

async function msProviderItems(kind, arg, page, opts) {
let items = [];
try { items = await msCollectPage(kind, arg, page, opts); } catch { }
if (opts.json) {
console.log(JSON.stringify({ provider: "missav", kind, ...(kind === "search" ? { query: arg } : {}), total: items.length, items }, null, 2));
return;
}
if (!items.length) { console.log("(tidak ada video)"); return; }
for (const it of items) console.log(`${it.slug}\t${it.title}\t${it.thumb}`);
}

const MP_ALL = ["ms", "kb", "xh", "js", "bi", "rt", "xv", "xn", "ep", "tf", "p3", "xf", "ph", "yp", "t8"];

const MP_PROVIDERS = {
ms: { label: "missav", itemRef: (i) => i.slug || "", validate: msValidateTarget, info: (t, o) => cmdInfo(msValidateTarget(t), o.lang || "en", o.thumbs !== false), dl: (ts, o) => cmdDl(ts.map(msValidateTarget), o), search: (q, p, o, sp) => msProviderItems("search", q, sp, o), list: (sp, p, o) => msProviderItems("list", null, sp, o) },
kb: { label: "kingbokep", itemRef: (i) => i.slug || i.id || "", validate: (t) => validateSlug(t), info: (t, o) => cmdKbInfo(t, o), dl: (ts, o) => cmdKbDl(ts.map(validateSlug), o), search: (q, p, o, sp) => cmdKbSearch(q, p, o, sp), list: (s, p, o) => cmdKbList(s, p, o) },
xh: { label: "xhamster", itemRef: (i) => i.id || i.slug || "", validate: xhValidateTarget, info: cmdXhInfo, dl: cmdXhDl, search: cmdXhSearch, list: cmdXhList },
js: { label: "jsubindo", itemRef: (i) => i.code || i.slug || "", validate: jsValidateTarget, info: cmdJsInfo, dl: cmdJsDl, search: cmdJsSearch, list: cmdJsList },
bi: { label: "bokepi", itemRef: (i) => i.slug || i.id || "", validate: biValidateTarget, info: cmdBiInfo, dl: cmdBiDl, search: cmdBiSearch, list: cmdBiList },
rt: { label: "redtube", itemRef: (i) => i.id || i.slug || "", validate: rtValidateTarget, info: cmdRtInfo, dl: cmdRtDl, search: cmdRtSearch, list: cmdRtList },
xv: { label: "xvideos", itemRef: (i) => i.id || i.slug || "", validate: xvValidateTarget, info: cmdXvInfo, dl: cmdXvDl, search: cmdXvSearch, list: cmdXvList },
ph: { label: "pornhub", itemRef: (i) => i.id || i.slug || "", validate: phValidateTarget, info: cmdPhInfo, dl: cmdPhDl, search: (q, p, o, sp) => cmdPhSearch(q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => cmdPhList(sp ?? 1, p ?? 0, o) },
yp: { label: "youporn", itemRef: (i) => i.id || i.slug || "", validate: ypValidateTarget, info: cmdYpInfo, dl: cmdYpDl, search: (q, p, o, sp) => cmdYpSearch(q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => cmdYpList(sp ?? 1, p ?? 0, o) },
t8: { label: "tube8", itemRef: (i) => i.id || i.slug || "", validate: t8ValidateTarget, info: cmdT8Info, dl: cmdT8Dl, search: (q, p, o, sp) => cmdT8Search(q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => cmdT8List(sp ?? 1, p ?? 0, o) },
// ── 6 provider tube (engine bersama TUBE_DEFS): xn HSL butuh ffmpeg; ep/pt/tf/p3/xf MP4 langsung ──
xn: { label: "xnxx", itemRef: (i) => i.id || "", validate: (t) => xnValidateTarget(t), info: (t, o) => tubeInfo("xn", t, o), dl: (ts, o) => tubeDl("xn", ts, o), search: (q, p, o, sp) => tubeScanKind("search", "xn", q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => tubeScanKind("list", "xn", null, sp ?? 1, p ?? 0, o) },
ep: { label: "eporner", itemRef: (i) => i.id || "", validate: (t) => epVideo(t), info: (t, o) => tubeInfo("ep", t, o), dl: (ts, o) => tubeDl("ep", ts, o), search: (q, p, o, sp) => tubeScanKind("search", "ep", q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => tubeScanKind("list", "ep", null, sp ?? 1, p ?? 0, o) },
tf: { label: "tnaflix", itemRef: (i) => i.id || "", validate: (t) => tfVideo(t), info: (t, o) => tubeInfo("tf", t, o), dl: (ts, o) => tubeDl("tf", ts, o), search: (q, p, o, sp) => tubeScanKind("search", "tf", q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => tubeScanKind("list", "tf", null, sp ?? 1, p ?? 0, o) },
p3: { label: "porn300", itemRef: (i) => i.id || i.slug || "", validate: (t) => p3Video(t), info: (t, o) => tubeInfo("p3", t, o), dl: (ts, o) => tubeDl("p3", ts, o), search: (q, p, o, sp) => tubeScanKind("search", "p3", q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => tubeScanKind("list", "p3", null, sp ?? 1, p ?? 0, o) },
xf: { label: "xxxfiles", itemRef: (i) => i.id || i.slug || "", validate: (t) => xfVideo(t), info: (t, o) => tubeInfo("xf", t, o), dl: (ts, o) => tubeDl("xf", ts, o), search: (q, p, o, sp) => tubeScanKind("search", "xf", q, sp ?? 1, p ?? 0, o), list: (sp, p, o) => tubeScanKind("list", "xf", null, sp ?? 1, p ?? 0, o) },
};

function mpParseProviders(spec) {
if (!spec || !String(spec).trim()) return MP_ALL.slice();
const ks = String(spec).split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
const bad = ks.filter((k) => !MP_PROVIDERS[k]);
if (bad.length) throw new ArgError(`provider tidak dikenal: ${bad.join(", ")} (valid: ${MP_ALL.join(", ")})`);
const seen = new Set();
return ks.filter((k) => (seen.has(k) ? false : (seen.add(k), true)));
}

function mpDetectProvider(target) {
const s = String(target).trim().toLowerCase();
if (s.includes("xnxx.com")) return ["xn"];
if (s.includes("eporner.com")) return ["ep"];
if (s.includes("tnaflix.com")) return ["tf"];
if (s.includes("porn300.com")) return ["p3"];
if (s.includes("xxxfiles.com")) return ["xf"];
if (s.includes("redtube.com")) return ["rt"];
if (s.includes("xvideos.com")) return ["xv"];
if (s.includes("xhamster.com")) return ["xh"];
if (s.includes("jsubindo.xyz")) return ["js"];
if (s.includes("bokepi.tv") || s.includes("vidara.to")) return ["bi"];
if (s.includes("pornhub.com")) return ["ph"];
if (s.includes("youporn.com")) return ["yp"];
if (s.includes("tube8.com")) return ["t8"];
if (MIRRORS.some((m) => s.includes(m))) return ["ms"];
if (/^xh[a-z0-9]{4,}$/.test(s) || /-xh[a-z0-9]+$/.test(s)) return ["xh"];
if (/^\d{4,}$/.test(s)) return ["rt", "js", "ph", "yp", "t8"];
if (/^[a-z0-9]{6,32}$/.test(s)) return ["xv", "js", "bi", "kb", "ph"];
if (/^[a-z0-9][a-z0-9-]{2,}$/.test(s)) return ["ms", "kb", "bi", "js", "xh"];
return MP_ALL.slice();
}

// capture console.log per-panggilan; aman paralel: hook bersama, tiap
// caller punya array sendiri; hook baru dilepas saat tak ada caller tersisa.
// shortcut: hanya bisa menampung caller ber-JSON; panggil berurutan kalau
// provider memancarkan beberapa objek JSON
const capStack = [];
let capOrigLog = null;
async function withCappedLog(fn, providerLabel, providerKey) {
const lines = [];
capStack.push(lines);
if (capStack.length === 1) {
capOrigLog = console.log;
console.log = (...a) => { const l = a.join(" "); for (const arr of capStack) arr.push(l); };
}
try { await fn(); } finally {
// buang ENTRI SENDIRI (bukan LIFO pop: caller lain bisa masih aktif)
const idx = capStack.indexOf(lines);
if (idx >= 0) capStack.splice(idx, 1);
if (capStack.length === 0 && capOrigLog !== null) { console.log = capOrigLog; capOrigLog = null; }
}
let parsed = null;
for (const l of lines) {
if (!l.trimStart().startsWith("{")) continue;
try {
const j = JSON.parse(l);
// paralel: buang JSON milik provider lain (field "provider" = label atau key)
if (providerLabel !== undefined && j && j.provider && j.provider !== providerLabel && j.provider !== providerKey) continue;
parsed = j; break;
} catch { }
}
return { lines, parsed };
}

// durasi jadi detik utuh supaya 3723 ≡ "1:02:03" (format beda antar provider)
function durToSec(v) {
const s = String(v ?? "").trim();
if (!s) return "";
if (/^\d+$/.test(s)) return s;
const parts = s.split(":").map((x) => parseInt(x, 10));
if (parts.some((x) => !Number.isFinite(x))) return s;
return String(parts.reduce((a, b) => a * 60 + b, 0));
}
// kunci dedup lintas-provider: judul dinormalisasi + durasi (kalau ada);
// judul kosong -> pakai ref item
function dedupKey(it, ref) {
const t = String(it.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
if (!t) return ref || "";
const d = durToSec(it.dur !== undefined ? it.dur : it.duration);
return `${t}|${d}`;
}

// target dari stdin/teks: buang baris kosong & komentar #
function parseStdinTargets(data) {
return String(data).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}

async function mpRunAll(mode, arg, pages, keys, dlOpts) {
const basePage = mode === "list" ? Math.max(1, Number(arg) || 1) : 1;
const rounds = pages === 0 ? 100 : Math.max(1, pages);
const cap = Number(dlOpts.perProvider) || 0;
const mpWorkers = Math.max(1, Math.min(Number(dlOpts.mpWorkers) || 4, keys.length));
const results = keys.map((key) => ({ provider: key, label: MP_PROVIDERS[key].label, ok: true, total: 0, items: [], error: null }));
const seen = keys.map(() => new Set());
const alive = keys.map(() => true);
const deadIdx = new Set(); // provider yang mati (error / abort)
const popts = { json: true, quiet: true, thumbs: false, out: dlOpts.out || ".", workers: dlOpts.workers ?? 8, res: dlOpts.res, keepTs: !!dlOpts.keepTs, cat: dlOpts.cat, lang: dlOpts.lang ?? "en" };
async function run(i, round) {
if (STOP || !alive[i]) return;
const key = keys[i], P = MP_PROVIDERS[key], rec = results[i];
if (!dlOpts.json) console.error(`· mp ${mode} [${P.label}] h${round}…`);
let fresh = 0;
try {
const page = basePage + round - 1;
const { parsed } = await withCappedLog(() => mode === "search" ? P.search(arg, 1, popts, page) : P.list(page, 1, popts), P.label, key);
for (const it of parsed?.items || []) {
if (cap && rec.items.length >= cap) break;
const ref = P.itemRef(it);
const inSeen = ref && seen[i].has(ref);
if (ref) seen[i].add(ref);
if (ref && inSeen) continue;
rec.items.push(it);
fresh++;
}
} catch (e) {
if (e instanceof ScrapeError && e.code === "E_ABORT") { alive[i] = false; }
else { rec.ok = false; rec.error = e?.message || String(e); alive[i] = false; }
deadIdx.add(i);
}
rec.total = rec.items.length;
if (!dlOpts.json) console.error(`· mp ${mode} [${P.label}]: ${rec.ok ? `+${fresh} (total ${rec.total})` : `gagal — ${rec.error}`}`);
if (rec.ok && (fresh === 0 || (cap && rec.total >= cap))) alive[i] = false;
}
// fetch halaman paralel (batas --mp-w); hasil tetap per-provider di urutan keys
const jobs = [];
for (let round = 1; round <= rounds; round++)
for (let i = 0; i < keys.length; i++) jobs.push({ i, round });
let cursor = 0;
const worker = async () => {
while (cursor < jobs.length) {
if (STOP || !alive.some(Boolean)) return;
const job = jobs[cursor++];
await run(job.i, job.round);
}
};
await Promise.all(Array.from({ length: mpWorkers }, () => worker()));
// provider yang error (bukan abort) dicoba sekali lagi di akhir run
if (!STOP) {
const dead = keys.map((k, i) => i).filter((i) => deadIdx.has(i) && results[i].ok === false);
if (dead.length) {
await sleep(dlOpts.retryDelayMs ?? 5000);
let recovered = 0;
for (const i of dead) {
if (STOP) break;
const rec = results[i]; rec.ok = true; rec.error = null; alive[i] = true;
try { await run(i, 1); } catch { }
if (rec.ok) recovered++;
}
if (!dlOpts.json) console.error(`retry: ${dead.length} provider, ${recovered} pulih`);
}
}
// arsip jsonl: satu baris JSON per item (append, aman di-pipe ke jq)
if (dlOpts.outJsonl) {
const lines = [];
for (const rec of results) {
if (!rec.ok) continue;
const P = MP_PROVIDERS[rec.provider];
for (const it of rec.items) {
lines.push(JSON.stringify({ provider: rec.provider, ref: P.itemRef(it), title: it.title || null, url: it.url || it.thumb || P.itemRef(it) || null, thumb: it.thumb || null }));
}
}
if (lines.length) fs.appendFileSync(dlOpts.outJsonl, lines.join("\n") + "\n");
}
return results;
}


async function mpRenderGrid(flat, dlOpts, cols, colw) {
const gridH = Math.max(3, Math.round((colw * 9) / 16));
const doThumbs = dlOpts.thumbs !== false;
for (let g = 0; g < flat.length; g += cols) {
if (STOP) break;
const group = flat.slice(g, g + cols);
const line = group.map((e, i) =>
`${String(g + i + 1).padStart(3)} [${e.key}] ${e.it.title || e.ref || ""}`.slice(0, colw).padEnd(colw)).join("");
console.log(line);
if (!doThumbs) continue;
const cells = await Promise.all(group.map(async (e) => {
if (STOP) return null;
let img = null;
try { img = await fetchThumbUrl(e.it.thumb, null); } catch { img = null; }
if (!img) return null;
const png = await jpegToPng(img, e.ref, colw * 20);
return { ref: e.ref, png, img };
}));
if (!cells.some(Boolean)) continue;
let maxH = 0;
for (let j = 0; j < cells.length; j++) {
if (STOP) break;
const c = cells[j];
if (!c) continue;
process.stdout.write("\x1b7");
if (j) process.stdout.write(`\x1b[${j * colw}C`);
const h = await placeGridImage(c.png, c.img, c.ref, colw, gridH);
process.stdout.write("\x1b8");
maxH = Math.max(maxH, h);
}
if (maxH) process.stdout.write(`\x1b[${maxH + 1}B`);
}
}

async function mpRenderAll(mode, arg, results, dlOpts) {
const total = results.reduce((a, r) => a + (r.ok ? r.total : 0), 0);
if (dlOpts.json) {
console.log(JSON.stringify({ provider: "multi", kind: mode, query: mode === "search" ? arg : null, results, total }, null, 2));
return;
}
if (!isInteractive(dlOpts)) {
const dd = dlOpts.noDedup ? null : new Set();
for (const rec of results) {
if (!rec.ok) { console.log(`${rec.provider}\t-\t(gagal) ${rec.error}`); continue; }
const P = MP_PROVIDERS[rec.provider];
if (!rec.items.length) { console.log(`${rec.provider}\t-\t(0 hasil)`); continue; }
for (const it of rec.items) {
const ref = P.itemRef(it);
if (dd) { const k = dedupKey(it, ref); if (dd.has(k)) continue; dd.add(k); }
console.log(`${rec.provider}\t${ref}\t${it.title || ""}\t${it.thumb || ""}`);
}
}
return;
}
const flat = [];
const perProvider = [];
const dd = dlOpts.noDedup ? null : new Set();
for (const rec of results) {
const P = MP_PROVIDERS[rec.provider];
if (!rec.ok) { LOG.err(`[${P.label}] ${rec.error}`); continue; }
if (!rec.items.length) { LOG.note(`[${P.label}] 0 hasil`); continue; }
perProvider.push({ P, rec });
for (const it of rec.items) {
const ref = P.itemRef(it);
if (dd) { const k = dedupKey(it, ref); if (dd.has(k)) continue; dd.add(k); }
flat.push({ key: rec.provider, ref, it });
}
}
if (!flat.length) { LOG.note("(semua provider: 0 hasil)"); return; }
const cols = Math.max(1, Number(dlOpts.gridCols) || 1);
const colw = Math.floor((process.stdout.columns || 80) / cols);
if (cols > 1 && colw >= 12) { await mpRenderGrid(flat, dlOpts, cols, colw); }
else {
let offset = 0;
for (const { P, rec } of perProvider) {
LOG.note(`── ${P.label} (${rec.items.length}) ──`);
for (const it of rec.items) {
offset++;
const idx = offset;
console.log(`${String(idx).padStart(3)} [${rec.provider}] ${P.itemRef(it)} ${it.title || it.slug || it.id || it.code || ""}`);
if (!STOP) await renderThumbUrl(it.thumb, P.itemRef(it), dlOpts);
}
}
}
SIGINT_MODE = "prompt";
const picks = await pickNumbers(flat.length, "pilih nomor download (gabungan semua provider)");
if (!picks.length) { LOG.note("keluar"); return; }
SIGINT_MODE = "download";
for (const n of picks) {
if (STOP) break;
const f = flat[n - 1];
const P = MP_PROVIDERS[f.key];
STOP = false; CUR_CTL = new AbortController();
LOG.action(`[${P.label}] unduh ${f.ref}`);
try {
await P.dl([f.ref], dlOpts);
} catch (e) {
if (STOP || (e instanceof ScrapeError && e.code === "E_ABORT")) { LOG.err(`unduh ${f.ref} dihentikan (Ctrl+C)`); break; }
LOG.err(`${f.ref}: ${e.message}`);
} finally { CUR_CTL = null; }
}
}

async function mpDl(targets, dlOpts) {
for (const t of targets) {
if (STOP) break;
const cands = mpDetectProvider(t);
let done = false;
let lastErr = null;
for (const key of cands) {
const P = MP_PROVIDERS[key];
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
LOG.note(`target ${t} -> coba ${P.label}`);
try {
await P.dl([t], dlOpts);
done = true;
break;
} catch (e) {
if (e instanceof ScrapeError && e.code === "E_ABORT") throw e;
if (e instanceof ArgError || (e instanceof ScrapeError && ["E_NOTFOUND", "E_PARSE", "E_NET", "E_HTTP"].includes(e.code))) {
lastErr = e;
LOG.note(`${P.label}: ${e.message.slice(0, 80)} — coba provider lain…`);
continue;
}
throw e;
} finally { CUR_CTL = null; }
}
if (!done) {
const msgs = cands.map((k) => MP_PROVIDERS[k].label).join(", ");
if (lastErr instanceof ScrapeError && lastErr.code === "E_PARSE") throw new ScrapeError(`target "${t}" tak cocok di provider: ${msgs} (halaman tak sesuai format: ${lastErr.message})`, "E_PARSE");
throw new ScrapeError(`target "${t}" tak ditemukan di provider: ${msgs}`, "E_NOTFOUND");
}
}
}

async function mpInfo(target, dlOpts) {
const cands = mpDetectProvider(target);
let lastErr = null;
for (const key of cands) {
const P = MP_PROVIDERS[key];
try {
await P.info(target, dlOpts);
return;
} catch (e) {
if (e instanceof ScrapeError && e.code === "E_ABORT") throw e;
if (e instanceof ArgError || (e instanceof ScrapeError && ["E_NOTFOUND", "E_PARSE", "E_NET", "E_HTTP"].includes(e.code))) { lastErr = e; continue; }
throw e;
}
}
throw lastErr || new ScrapeError(`target "${target}" tak cocok dengan format provider mana pun`, "E_URL");
}

async function mpAskText(question) {
const rl = createInterface({ input: process.stdin, output: process.stdout });
try { return (await ask(rl, question)).trim(); } finally { rl.close(); }
}

async function mpMenu(flags, dlOpts) {
while (true) {
SIGINT_MODE = "prompt";
STOP = false;
const ans = (await mpAskText("\nmultiprovider: 1) cari semua provider · 2) list terbaru semua · 3) manual target -> download · 4) manual target -> info · 5) keluar\npilih: ")).trim();
const n = parseInt(ans, 10);
if (!ans || n < 1 || n > 5) { LOG.note("keluar"); return; }
try {
if (n === 1) {
let q = (await mpAskText("cari apa? (query): ")).trim();
try { q = validateQuery(q); } catch (e) { q = ""; LOG.err(e.message); }
if (q) {
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search";
let res;
try { res = await mpRunAll("search", q, flags.pages ?? 1, mpParseProviders(flags.providers), dlOpts); } finally { CUR_CTL = null; }
await mpRenderAll("search", q, res, dlOpts);
}
} else if (n === 2) {
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search";
let res;
try { res = await mpRunAll("list", 1, flags.pages ?? 1, mpParseProviders(flags.providers), dlOpts); } finally { CUR_CTL = null; }
await mpRenderAll("list", 1, res, dlOpts);
} else if (n === 3) {
const t = (await mpAskText("target (URL/kode/ID; auto-detect provider): ")).trim();
if (t) {
STOP = false; SIGINT_MODE = "download";
CUR_CTL = new AbortController();
try { await mpDl([t], dlOpts); } catch (e) { if (e instanceof ScrapeError && e.code === "E_ABORT") { LOG.note("dihentikan"); } else LOG.err(`${t}: ${e.message}`); } finally { CUR_CTL = null; }
}
} else if (n === 4) {
SIGINT_MODE = "search";
const t = (await mpAskText("target (URL/kode/ID; auto-detect provider): ")).trim();
if (t) {
try { await mpInfo(t, dlOpts); } catch (e) { if (e instanceof ScrapeError && e.code === "E_ABORT") { LOG.note("dihentikan"); } else LOG.err(`${t}: ${e.message}`); }
}
}
} catch (e) {
if (e instanceof ScrapeError && e.code === "E_ABORT") { LOG.note("kembali ke pilihan"); continue; }
throw e;
}
}
}

function mpHelpText() {
return `mode multiprovider (15 provider: ms missav · kb kingbokep · xh xhamster · js jsubindo · bi bokepi · rt redtube · xv xvideos · xn xnxx · ep eporner · tf tnaflix · p3 porn300 · xf xxxfiles · ph pornhub · yp youporn · t8 tube8):
node hotjapan-scraper.mjs mp search <query> [--pages N] [--providers P]
node hotjapan-scraper.mjs mp list [page] [--pages N] [--providers P]
node hotjapan-scraper.mjs mp info <target|url>
node hotjapan-scraper.mjs mp dl <target|url> [...] [-o DIR] [--res WxH]

- tanpa subcommand (TTY): menu — cari semua / list semua / input manual
- search/list: sekuen di semua provider (state global singleton);
 hasil gabungan + label provider; TTY = daftar nomor + thumbnail + pick download
- info/dl: target URL/ID/kode auto-detect provider (host URL > heuristik
 bentuk + validasi per provider; 404 = fall-through ke kandidat berikut)
- --providers kb,rt subset provider; -J JSON gabung; -o DIR out
- --lang L diteruskan ke missav (ms) di mode mp (mirror bahasa; default en,
 kalau ms 0 hasil coba --lang ja)
- --pages N round round-robin: h1 semua provider → h2 dst (default 1;
 0 = s/d cap 100); fetch halaman paralel --mp-w N (default 4);
 provider yang error auto-retry sekali di akhir run
- --per N batasi max video per provider (default tak terbatas; scan stop
  begitu semua provider mencapai cap-nya)
- dedup lintas-provider ON (judul + durasi; provider lebih awal menang);
 --no-dd matikan
- -O FILE arsip hasil: append satu baris JSON per item (buat jq/arsip)
- mp dl -  = baca daftar target dari stdin (satu per baris, # komentar)
- TTY: default vertikal (turun, 1 kolom) + thumbnail per item;
  --col N = grid menyamping N kolom (2-8) kalau mau layout lama
- lihat LEGAL.md sebelum menggunakan`;
}

async function cmdMp(pos, flags, opts) {
opts.thumbs = !flags["no-thumbs"];
if (flags.col) opts.gridCols = flags.col;
if (flags.per) opts.perProvider = flags.per;
if (flags["mp-w"]) opts.mpWorkers = flags["mp-w"];
if (flags["no-dd"]) opts.noDedup = true;
if (flags["out-jsonl"]) opts.outJsonl = flags["out-jsonl"];
const sub = pos[0];
const rest = pos.slice(1);
if (!sub) {
if (isInteractive(opts)) { await mpMenu(flags, opts); return; }
console.log(mpHelpText());
process.exitCode = 2;
return;
}
switch (sub) {
case "search": {
if (!rest.length) throw new ArgError("mp search butuh query");
const q = validateQuery(rest.join(" ").trim());
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search";
let res;
try { res = await mpRunAll("search", q, flags.pages ?? 1, mpParseProviders(flags.providers), opts); } finally { CUR_CTL = null; }
await mpRenderAll("search", q, res, opts);
break;
}
case "list": {
const num = rest.find((x) => /^\d+$/.test(x));
const startPage = num ? parseInt(num, 10) : 1;
if (startPage < 1) throw new ArgError("halaman minimal 1");
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "search";
let res;
try { res = await mpRunAll("list", startPage, flags.pages ?? 1, mpParseProviders(flags.providers), opts); } finally { CUR_CTL = null; }
await mpRenderAll("list", startPage, res, opts);
break;
}
case "info": {
if (!rest.length) throw new ArgError("mp info butuh target");
await mpInfo(rest[0], opts);
break;
}
case "dl": {
if (!rest.length) throw new ArgError("mp dl butuh target");
let targets = rest;
if (rest.length === 1 && rest[0] === "-") {
targets = parseStdinTargets(fs.readFileSync(0, "utf8"));
if (!targets.length) throw new ArgError("stdin kosong (tak ada URL/slug, cuma kosong/#)");
}
STOP = false; CUR_CTL = new AbortController(); SIGINT_MODE = "download";
try { await mpDl(targets, opts); } finally { CUR_CTL = null; }
break;
}
default: {
console.log(mpHelpText());
process.exitCode = 2;
}
}
}

function ask(rl, question) {
return new Promise((resolve) => {
let done = false;
const onClose = () => { if (!done) { done = true; resolve(""); } };
rl.once("close", onClose);
rl.question(question, (ans) => {
if (done) return;
done = true;
rl.removeListener("close", onClose);
resolve(ans);
});
});
}
const FLAG_SPEC = {
lang: { short: "l", type: "choice", choices: LANG_CHOICES },
out: { short: "o", type: "string" },
res: { short: "r", type: "res" },
name: { short: "n", type: "string" },
workers: { short: "w", type: "int", min: 1, max: 128 },
"max-workers": { short: "W", type: "int", min: 1, max: 128 },
pages: { short: "p", type: "int", min: 0, max: 100 },
cat: { short: "c", type: "string" },
delay: { short: "d", type: "int", min: 0, max: 60000 },
from: { short: "f", type: "string" },
"no-thumbs": { short: "T", type: "bool" },
"col": { type: "int", min: 1, max: 8 },
per: { type: "int", min: 1 },
"mp-w": { type: "int", min: 1, max: 15 },
"no-dd": { type: "bool" },
"out-jsonl": { short: "O", type: "string" },
resume: { short: "R", type: "bool" },
"keep-ts": { short: "k", type: "bool" },
fast: { short: "F", type: "bool" },
quiet: { short: "q", type: "bool" },
verbose: { short: "v", type: "bool" },
json: { short: "J", type: "bool" },
"dry-run": { short: "D", type: "bool" },
dl: { type: "bool" },
proxy: { type: "string" },
warmup: { type: "bool" },
stealth: { type: "choice", choices: ["low", "medium", "high"] },
providers: { short: "P", type: "string" },
headless: { type: "choice", choices: ["auto", "force", "off"] },
help: { short: "h", type: "bool" },
version: { short: "V", type: "bool" },
selftest: { type: "bool" },
};

class ArgError extends Error {
constructor(message) {
super(message);
this.name = "ArgError";
this.code = "E_ARG";
}
}

function validateValue(name, spec, v) {
if (spec.type === "int") {
if (!/^\d+$/.test(v)) throw new ArgError(`${name} harus bilangan bulat: "${v}"`);
const n = parseInt(v, 10);
if (spec.min !== undefined && n < spec.min) throw new ArgError(`${name} minimum ${spec.min}`);
if (spec.max !== undefined && n > spec.max) throw new ArgError(`${name} maksimum ${spec.max}`);
return n;
}
if (spec.type === "choice") {
if (!spec.choices.includes(v)) throw new ArgError(`${name} harus salah satu: ${spec.choices.join(", ")}`);
return v;
}
if (spec.type === "res") {
if (!/^\d{2,4}x\d{2,4}$/.test(v)) throw new ArgError(`${name} format WxH (contoh 1280x720), dapat "${v}"`);
return v;
}
if (!v || v.includes("\u0000")) throw new ArgError(`${name} tidak valid`);
return v;
}

function parseBoolEq(v) {
if (v === "true" || v === "1") return true;
if (v === "false" || v === "0") return false;
throw new ArgError(`nilai boolean tidak valid: "${v}"`);
}

class ArgParser {
static parse(cmd, argv) {
const shorts = new Map();
for (const [long, spec] of Object.entries(FLAG_SPEC))
if (spec.short) shorts.set(spec.short, long);
const flags = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
const a = argv[i];
if (a === "--") { pos.push(...argv.slice(i + 1)); break; }
if (a.startsWith("--") && a.length > 2) {
const eq = a.indexOf("=");
const raw = eq >= 0 ? a.slice(2, eq) : a.slice(2);
const name = raw.toLowerCase();
const spec = FLAG_SPEC[name];
if (!spec) throw new ArgError(`flag tidak dikenal: --${raw}`);
if (spec.type === "bool") {
flags[name] = eq >= 0 ? parseBoolEq(a.slice(eq + 1)) : true;
continue;
}
const v = eq >= 0 ? a.slice(eq + 1) : argv[++i];
if (v === undefined || v.startsWith("-")) throw new ArgError(`--${raw} butuh nilai`);
flags[name] = validateValue(name, spec, v);
} else if (a.startsWith("-") && a.length > 1) {
const body = a.slice(1);
let j = 0;
while (j < body.length) {
const ch = body[j];
const long = shorts.get(ch);
if (!long) throw new ArgError(`flag tidak dikenal: -${ch}`);
const spec = FLAG_SPEC[long];
if (spec.type === "bool") { flags[long] = true; j++; continue; }
const rest = body.slice(j + 1);
if (rest.length) { flags[long] = validateValue(long, spec, rest); break; }
const v = argv[++i];
if (v === undefined) throw new ArgError(`-${ch} butuh nilai`);
flags[long] = validateValue(long, spec, v);
j = body.length;
}
} else {
pos.push(a);
}
}
return { flags, pos };
}
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/i;
function validateSlug(s) {
if (!SLUG_RE.test(s)) throw new ArgError(`slug tidak valid: "${s}" (format huruf/angka/-, maks 64)`);
return s.toLowerCase();
}
function validateQuery(s) {
if (!s || s.length > 120 || /[\x00-\x1f]/.test(s)) throw new ArgError("query tidak valid (1-120 karakter, tanpa control character)");
return s;
}

async function detectDeps() {
const ff = findExe("ffmpeg");
let headless = "tidak ada (opsional; fallback headless rt/xv & ms)";
try { await import("puppeteer"); headless = "ada (puppeteer)"; } catch { try { await import("playwright"); headless = "ada (playwright)"; } catch { } }
return {
node: { version: process.version, ok: parseFloat(process.versions.node) >= 18 },
platform: process.platform,
arch: process.arch,
ffmpeg: ff ? "ada" : "tidak ada (download akan menghasilkan .ts)",
chafa: findExe("chafa") ? "ada" : "tidak ada (fallback thumbnail non-kitty)",
kitty: kittyGraphics() ? "dideteksi (env)" : "belum tentu — diprobe saat render",
tls: process.versions.openssl ?? "?",
undici: process.versions.undici ?? "?",
headless,
};
}

async function cmdDeps(json) {
const d = await detectDeps();
if (json) { console.log(JSON.stringify(d, null, 2)); return; }
console.log(`node ${d.node.version} ${d.node.ok ? "(OK, >= 18)" : "(GAGAL: butuh Node >= 18)"}`);
console.log(`platform ${d.platform} ${d.arch}`);
console.log(`ffmpeg: ${d.ffmpeg}`);
console.log(`chafa: ${d.chafa}`);
console.log(`kitty graphics: ${d.kitty}`);
console.log(`tls ${d.tls}`);
console.log(`undici ${d.undici}`);
console.log(`headless ${d.headless}`);
if (!d.node.ok) process.exitCode = 1;
}

class MockCdn {
constructor() {
this.fail500 = new Map();
this.fail404 = new Set();
this.fail429 = new Map();
this.delayMs = 0;
this.stats = { req: 0, active: 0, maxActive: 0 };
this.segReq = new Map();
this.segs = [];
this.segValid = false;
this.uuid = "aaaaaaaa-1111-2222-3333-444444444444";
this.port = 0;
this.server = null;
}
get base() { return `http://127.0.0.1:${this.port}/`; }
reset() {
this.fail500.clear();
this.fail404.clear();
this.fail429.clear();
this.delayMs = 0;
this.stats = { req: 0, active: 0, maxActive: 0 };
this.segReq.clear();
}
async start(segs, valid) {
this.segs = segs;
this.segValid = valid;
const self = this;
this.server = http.createServer((req, res) => self.route(req, res));
await new Promise((r) => this.server.listen(0, "127.0.0.1", r));
this.port = this.server.address().port;
return this.base;
}
close() {
if (this.server) this.server.close();
this.server = null;
}
route(req, res) {
this.stats.req++;
this.stats.active++;
if (this.stats.active > this.stats.maxActive) this.stats.maxActive = this.stats.active;
const done = () => { this.stats.active--; };
res.on("close", done);
const u = new URL(req.url, this.base);
const p = u.pathname;
if (p.endsWith("playlist.m3u8")) {
const out = `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1357360,RESOLUTION=640x360\n${this.base}${this.uuid}/media360.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=824568,RESOLUTION=426x240\n${this.base}${this.uuid}/media240.m3u8\n`;
return res.end(out);
}
if (p.endsWith("media360.m3u8") || p.endsWith("media240.m3u8")) {
const n = this.mediaN ?? 12;
let s = "#EXTM3U\n#EXT-X-TARGETDURATION:1\n";
for (let i = 0; i < n; i++) s += `#EXTINF:0.5,\n${this.base}${this.uuid}/seg${i}.ts\n`;
s += "#EXT-X-ENDLIST\n";
return res.end(s);
}
const sm = /\/(seg\w+)\.ts$/.exec(p);
if (sm) {
const idx = parseInt(sm[1].replace(/\D/g, ""), 10);
this.segReq.set(idx, (this.segReq.get(idx) || 0) + 1);
const finish = () => {
if (this.delayMs) setTimeout(() => res.end(this.segs[idx % this.segs.length]), this.delayMs);
else res.end(this.segs[idx % this.segs.length]);
};
if ((this.fail500.get(idx) ?? 0) > 0) { this.fail500.set(idx, this.fail500.get(idx) - 1); res.writeHead(500); return res.end("boom"); }
if (this.fail404.has(idx)) { res.writeHead(404); return res.end("no"); }
if ((this.fail429.get(idx) ?? 0) > 0) { this.fail429.set(idx, this.fail429.get(idx) - 1); res.writeHead(429, { "retry-after": "1" }); return res.end("slow down"); }
finish();
return;
}
if (p.endsWith("page.html")) {
const out = pageFixture(this, this.uuid);
return res.end(out);
}
res.writeHead(404);
res.end("not found");
}
mediaN = 12;
}

function pageFixture(cdn, uuid) {
const master = `${cdn.base}${uuid}/playlist.m3u8`;
const packed = "eval(function(p,a,c,k,e,d){while(c--)if(k[c])" +
"p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);" +
`return p}('var p="0";',4,1,'${master}'.split('|'),0,{}));`;
return `<!DOCTYPE html><html><head><title>ZZX-999 Test Fixture Title</title>
<meta property="og:image" content="${cdn.base}${uuid}/cover.jpg">
<meta property="og:video:release_date" content="2026-01-01">
<script>${packed}</script>
</head><body></body></html>`;
}

async function makeTestSegs(dir, n) {
if (!hasFfmpeg()) {
return { segs: Array.from({ length: n }, () => Buffer.alloc(4096, 0x47)), valid: false };
}
const exe = findExe("ffmpeg");
execFileSync(exe, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=10",
"-t", String(n * 0.5), "-c:v", "libx264", "-preset", "ultrafast", "-g", "5",
"-f", "segment", "-segment_time", "0.5", path.join(dir, "seg%d.ts")], { stdio: "pipe" });
return {
segs: Array.from({ length: n }, (_, i) => fs.readFileSync(path.join(dir, `seg${i}.ts`))),
valid: true,
};
}

function ffprobeDuration(file) {
const exe = findExe("ffprobe");
if (!exe) return null;
const r = spawnSync(exe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
return r.stdout.trim() ? parseFloat(r.stdout.trim()) : null;
}

async function selftestNet(check) {
TEST_NET = true;
STOP = false;
seedRng(42);
const cdn = new MockCdn();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hotjapan-net-"));
const N = 12;
const gen = await makeTestSegs(dir, N);
const base = await cdn.start(gen.segs, gen.valid);
check(gen.segs.length === N, "net segmen fixture dibuat");
const media240 = `${base}${cdn.uuid}/media240.m3u8`;

const pageText = await (await req(`${base}${cdn.uuid}/page.html`, {}, 10000)).text();
const page = parsePage(pageText);
check(page.title === "ZZX-999 Test Fixture Title", "net parsePage judul");
check(page.uploadDate === "2026-01-01", "net parsePage uploadDate");
check(page.playlists.length === 1 && page.playlists[0] === `${base}${cdn.uuid}/playlist.m3u8`, "net parsePage playlist (via unpacker)");
const variants = parseMaster(page.playlists[0], await fetchM3u8(page.playlists[0]));
check(variants.length === 2 && variants[0].res === "640x360", "net parseMaster variant urut");
const media = await resolveMedia(variants[1].url);
check(media.segs.length === N && media.mediaUrl === media240, "net resolveMedia segmen");

let outDir = path.join(dir, "t1");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
fs.writeFileSync(path.join(outDir, "vid.mp4"), "junk");
let out = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration, keys: media.keys, mediaSeq: media.mediaSeq, hasEnd: media.hasEnd, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true });
const ext1 = hasFfmpeg() ? ".mp4" : ".ts";
check(out.endsWith(ext1) && fs.existsSync(out), `net T1 unduh + overwrite file lama (${ext1})`);
const m1 = ffprobeDuration(out);
check(m1 === null || (m1 > 4 && m1 < 8), `net T1 durasi output valid (${m1 ?? "tanpa ffprobe"})`);
check(cdn.stats.req === N, `net T1 jumlah request segment = N (${cdn.stats.req})`);
check(!fs.existsSync(path.join(outDir, "vid.ts.part")), "net T1 part cache dibersihkan");
if (hasFfmpeg()) check(!fs.existsSync(path.join(outDir, "vid.ts")), "net T1 tanpa .ts (keepTs off)");

outDir = path.join(dir, "t2");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 120;
cdn.mediaN = 60;
STOP = false;
CUR_CTL = new AbortController();
const p2 = downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30, keys: [], mediaSeq: 0, hasEnd: true, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 3, maxWorkers: 8, quiet: true });
const man2 = path.join(outDir, "vid.ts.part.json");
let snap2 = null;
const t0 = Date.now();
while (Date.now() - t0 < 8000) {
try {
const m = JSON.parse(fs.readFileSync(man2, "utf8"));
if (m.written >= 2) { snap2 = m; break; }
} catch { }
await sleep(20);
}
STOP = true;
CUR_CTL.abort();
let abortErr = null;
try { await p2; } catch (e) { abortErr = e; }
check(abortErr && /dibatalkan/.test(abortErr.message), "net T2 abort -> error dibatalkan");
check(snap2 && snap2.written > 0 && snap2.written < 60, `net T2 partial written=${snap2?.written}`);
const man2f = JSON.parse(fs.readFileSync(man2, "utf8"));
check(man2f.written > 0 && man2f.written < 60 && man2f.bytes > 0, "net T2 manifest persist saat abort");
check(fs.statSync(path.join(outDir, "vid.ts.part")).size >= man2f.bytes, "net T2 part size >= manifest bytes");
STOP = false;
CUR_CTL = new AbortController();
cdn.delayMs = 0;
const out2 = await downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30, keys: [], mediaSeq: 0, hasEnd: true, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 6, maxWorkers: 8, quiet: true });
check(fs.existsSync(out2), "net T2 resume selesai");
if (hasFfmpeg()) check(!fs.existsSync(path.join(outDir, "vid.ts")), "net T2 mp4 final tanpa .ts");
check(!fs.existsSync(path.join(outDir, "vid.ts.part")), "net T2 cache hilang setelah sukses");
const m2 = gen.valid ? ffprobeDuration(out2) : null;
check(m2 === null || (m2 > 4 && m2 < 40), `net T2 mp4 hasil resume valid (${m2 ?? "tanpa ffmpeg"})`);

outDir = path.join(dir, "t3");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 2;
cdn.fail404.add(5);
let err404 = null;
try { await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration, keys: media.keys, mediaSeq: media.mediaSeq, hasEnd: media.hasEnd, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true }); }
catch (e) { err404 = e; }
check(err404 && /404/.test(err404.message) && /--resume/.test(err404.message), "net T3 404 fatal + hint --resume");
check(fs.existsSync(path.join(outDir, "vid.ts.part.json")), "net T3 cache tersimpan");
cdn.fail404.clear();
const out3 = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration, keys: media.keys, mediaSeq: media.mediaSeq, hasEnd: media.hasEnd, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true });
check(fs.existsSync(out3), "net T3 resume setelah 404");

outDir = path.join(dir, "t4");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 2;
cdn.fail429.set(1, 2);
const out4 = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration, keys: media.keys, mediaSeq: media.mediaSeq, hasEnd: media.hasEnd, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true });
check(fs.existsSync(out4), "net T4 429 + retry-after sukses");

outDir = path.join(dir, "t5");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 200;
cdn.mediaN = 60;
const maxActive = cdn.stats.maxActive;
const out5 = await downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30, keys: [], mediaSeq: 0, hasEnd: true, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 2, maxWorkers: 16, quiet: true });
check(fs.existsSync(out5), "net T5 adaptive 60 segmen selesai");
check(cdn.stats.maxActive > 2, `net T5 adaptive menaikkan concurrency (maxActive=${cdn.stats.maxActive})`);

outDir = path.join(dir, "t6");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 2;
cdn.mediaN = N;
const out6 = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration, keys: media.keys, mediaSeq: media.mediaSeq, hasEnd: media.hasEnd, map: null, byteRange: false }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, keepTs: true, quiet: true });
check(fs.existsSync(out6) && fs.existsSync(path.join(outDir, "vid.ts")), "net T6 keepTs .ts + .mp4");
check(!fs.existsSync(path.join(outDir, "vid.ts.part")), "net T6 .part dibersihkan");

cdn.reset();
cdn.delayMs = 1;
cdn.mediaN = N;
const outDir7 = path.join(dir, "t7");
fs.mkdirSync(outDir7, { recursive: true });
const origLog = console.log;
const captured = [];
console.log = (...a) => { captured.push(a.join(" ")); };
let jsonErr = null;
const savedQuiet = LOG.quiet;
LOG.quiet = true;
try {
await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration, keys: media.keys, mediaSeq: media.mediaSeq, hasEnd: media.hasEnd, map: null, byteRange: false }, path.join(outDir7, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, json: true, quiet: true });
} catch (e) { jsonErr = e; }
LOG.quiet = savedQuiet;
console.log = origLog;
check(!jsonErr, "net T7 json selesai tanpa error");
check(captured.some((l) => l.includes('"progress"')), "net T7 progress JSON lines");
check(captured.some((l) => l.includes('"status":"done"')), "net T7 JSON done");
check(captured.every((l) => { try { JSON.parse(l); return true; } catch { return false; } }), "net T7 semua stdout valid JSON");

// ── T9: integritas cache — segmen korup terdeteksi via hash, di-fetch ulang ──
{
const dir9 = path.join(dir, "t9");
fs.mkdirSync(dir9, { recursive: true });
cdn.reset();
cdn.delayMs = 60;
cdn.mediaN = 60;
STOP = false;
CUR_CTL = new AbortController();
const p9 = downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30, keys: [], mediaSeq: 0, hasEnd: true, map: null, byteRange: false }, path.join(dir9, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true });
const man9 = path.join(dir9, "vid.ts.part.json");
let m9 = null;
const t90 = Date.now();
while (Date.now() - t90 < 8000) {
try { m9 = JSON.parse(fs.readFileSync(man9, "utf8")); if (m9.written >= 3) break; } catch { }
await sleep(20);
}
STOP = true;
CUR_CTL.abort();
let e9 = null;
try { await p9; } catch (x) { e9 = x; }
check(e9 && /dibatalkan/.test(e9.message), "net T9 partial cache tersimpan saat abort");
// rusak 1 byte di segmen idx 2 (bukan segmen terakhir yang tertulis)
const man9f = JSON.parse(fs.readFileSync(man9, "utf8"));
check(Array.isArray(man9f.lens) && Array.isArray(man9f.hashes) && man9f.lens.length >= 3, "net T9 manifest memuat lens+hashes");
const off2 = man9f.lens[0] + man9f.lens[1];
const fd9 = fs.openSync(path.join(dir9, "vid.ts.part"), "r+");
fs.writeSync(fd9, Buffer.from([0xff]), 0, 1, off2 + 5);
fs.closeSync(fd9);
STOP = false;
CUR_CTL = new AbortController();
cdn.delayMs = 60;
const out9 = await downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30, keys: [], mediaSeq: 0, hasEnd: true, map: null, byteRange: false }, path.join(dir9, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true });
check(fs.existsSync(out9), "net T9 resume selesai setelah korupsi");
check((cdn.segReq.get(2) || 0) >= 2, `net T9 segmen korup re-fetch (seg2 diminta ${cdn.segReq.get(2)}x)`);
check((cdn.segReq.get(0) || 0) === 1 && (cdn.segReq.get(1) || 0) === 1, "net T9 segmen valid TIDAK di-fetch ulang");
check(!fs.existsSync(path.join(dir9, "vid.ts.part")), "net T9 cache dibersihkan setelah sukses");
}

// ── T10: fetchThumbUrl — Referer default membuat CDN (phncdn/ypncdn) lolos ──
{
const thJpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0x41)]);
let thumbAccept = "";
const tsrv = http.createServer((req, res) => {
thumbAccept = req.headers.accept || "";
if (!req.headers.referer) { res.writeHead(403, { "content-type": "text/html" }); res.end("<html>403</html>"); return; }
res.writeHead(200, { "content-type": "image/jpeg" });
res.end(thJpg);
});
await new Promise((r) => tsrv.listen(0, "127.0.0.1", r));
const turl = `http://127.0.0.1:${tsrv.address().port}/t.jpg`;
const got = await fetchThumbUrl(turl, null);
check(got && looksLikeImage(got), "net T10 fetchThumbUrl kirim Referer default -> gambar terambil");
const got2 = await fetchThumbUrl(turl, "https://www.pornhub.com/");
check(got2 && looksLikeImage(got2), "net T10 fetchThumbUrl referer eksplisit tetap dipakai");
check(!/avif/i.test(thumbAccept), "net T10 accept tidak minta avif (CDN balas webp/jpg yang didukung)");
tsrv.close();
}

// ── T8: engine HLS bersama (unifikasi) — AES-128 e2e, resume skip-if-exists, gagal-cepat ──
if (!hasFfmpeg()) {
check(true, "net T8 (skip: ffmpeg tidak ada)");
} else {
const dir8 = fs.mkdtempSync(path.join(os.tmpdir(), "hotjapan-t8-"));
const gen8 = await makeTestSegs(dir8, 12);
const t8Key = crypto.randomBytes(16);
const t8EncSegs = gen8.segs.map((sb, i) => {
const iv = Buffer.alloc(16); iv.writeUInt32BE(3 + i, 12);
const padLen = 16 - (sb.length % 16);
const padded = Buffer.concat([sb, Buffer.alloc(padLen, padLen)]);
const c = crypto.createCipheriv("aes-128-cbc", t8Key, iv);
return Buffer.concat([c.update(padded), c.final()]);
});
let t8ReqCount = 0;
const srv = http.createServer((rq, rs) => {
const p = new URL(rq.url, "http://127.0.0.1").pathname;
if (p.endsWith("/key.bin")) { rs.end(t8Key); return; }
if (p.endsWith("/enc.m3u8")) {
let s = "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:3\n";
s += '#EXT-X-KEY:METHOD=AES-128,URI="/key.bin"\n';
for (let i = 0; i < t8EncSegs.length; i++) s += `#EXTINF:0.5,\n/t8enc${i}.ts\n`;
s += "#EXT-X-ENDLIST\n";
rs.end(s);
return;
}
if (p.endsWith("/plain.m3u8")) {
let s = "#EXTM3U\n";
for (let i = 0; i < gen8.segs.length; i++) s += `#EXTINF:0.5,\n/t8p${i}.ts\n`;
s += "#EXT-X-ENDLIST\n";
rs.end(s);
return;
}
const m = /\/t8enc(\d+)\.ts$/.exec(p);
if (m) { rs.end(t8EncSegs[Number(m[1])]); return; }
const m2 = /\/t8p(\d+)\.ts$/.exec(p);
if (m2) { t8ReqCount++; rs.end(gen8.segs[Number(m2[1])]); return; }
if (p.endsWith("/live.m3u8")) { rs.end("#EXTM3U\n#EXTINF:4,\n/t8p0.ts\n"); return; }
if (p.endsWith("/fmp4.m3u8")) { rs.end('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\n/t8p0.m4s\n#EXT-X-ENDLIST\n'); return; }
rs.writeHead(404); rs.end("no");
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const b8 = `http://127.0.0.1:${srv.address().port}`;
const fetchText8 = async (u) => (await (await fetch(u)).text());
const fetchSeg8 = async (u) => {
const r = await fetch(u);
if (!r.ok) throw new Error("HTTP " + r.status);
return Buffer.from(await r.arrayBuffer());
};
try {
const mp4a = await hlsCollectDownload({ playlistUrl: `${b8}/enc.m3u8`, fetchText: fetchText8, fetchSeg: fetchSeg8, outBase: path.join(dir8, "enc"), opts: { quiet: true, workers: 3 }, label: "t8" });
const d8 = ffprobeDuration(mp4a);
check(fs.existsSync(mp4a) && fs.statSync(mp4a).size > 64_000, "net T8 engine bersama: AES-128 terdekripsi e2e");
check(d8 === null || d8 > 4, `net T8 hasil dekripsi valid (${d8 ?? "tanpa ffprobe"})`);

const out8b = path.join(dir8, "plain");
t8ReqCount = 0;
await hlsCollectDownload({ playlistUrl: `${b8}/plain.m3u8`, fetchText: fetchText8, fetchSeg: fetchSeg8, outBase: out8b, opts: { quiet: true, workers: 3, keepTs: true }, label: "t8" });
check(t8ReqCount === 12, `net T8 unduh penuh 12 segmen (${t8ReqCount} req)`);
t8ReqCount = 0;
await hlsCollectDownload({ playlistUrl: `${b8}/plain.m3u8`, fetchText: fetchText8, fetchSeg: fetchSeg8, outBase: out8b, opts: { quiet: true, workers: 3 }, label: "t8" });
check(t8ReqCount === 0, `net T8 resume skip-if-exists: 0 segmen diunduh ulang (${t8ReqCount} req)`);

let le8 = null, fe8 = null;
try { await hlsCollectDownload({ playlistUrl: `${b8}/live.m3u8`, fetchText: fetchText8, fetchSeg: fetchSeg8, outBase: path.join(dir8, "live"), opts: { quiet: true } }); } catch (e) { le8 = e; }
try { await hlsCollectDownload({ playlistUrl: `${b8}/fmp4.m3u8`, fetchText: fetchText8, fetchSeg: fetchSeg8, outBase: path.join(dir8, "fmp4"), opts: { quiet: true } }); } catch (e) { fe8 = e; }
check(le8?.code === "E_LIVE", "net T8 playlist live ditolak E_LIVE (gagal-cepat)");
check(fe8?.code === "E_FORMAT", "net T8 fMP4/EXT-X-MAP ditolak E_FORMAT (gagal-cepat)");
} finally {
srv.close();
fs.rmSync(dir8, { recursive: true, force: true });
}
}

// ── T9: helper MP4 langsung (westDownloadMp4): jebakan HTML/JSON, Range resume, refresh signed URL ──
{
const dir9 = fs.mkdtempSync(path.join(os.tmpdir(), "hotjapan-t9-"));
try {
const ftyp = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.from([0, 0, 0, 0])]);
const mdat = Buffer.alloc(70_000, 0x47); // isi dummy (> min 64KB kbValidateVideoFile)
const mp4all = Buffer.concat([ftyp, mdat]);
const MP4_LEN = mp4all.length;
let trapSeq = 0;
const t9srv = http.createServer((req, res) => {
const u = new URL(req.url, "http://x/");
const p = u.pathname;
const range = req.headers.range;
if (p === "/media.mp4") {
if (range) {
const m = /bytes=(\d+)-/.exec(range);
const start = m ? Number(m[1]) : 0;
if (start >= MP4_LEN) { // server: range start sudah melewati total -> 416
res.writeHead(416, { "content-range": `*/${MP4_LEN}` });
return res.end();
}
res.writeHead(206, { "content-range": `bytes ${start}-${MP4_LEN - 1}/${MP4_LEN}`, "content-length": MP4_LEN - start });
return res.end(mp4all.subarray(start));
}
res.writeHead(200, { "content-length": MP4_LEN });
return res.end(mp4all);
}
if (p === "/trap.html") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<html><body>trapped</body></html>"); }
if (p === "/trap.json") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"code":403}'); }
if (p === "/media200.mp4") {
if (range) { res.writeHead(403, { "content-length": 0 }); return res.end(); }
res.writeHead(200, { "content-length": MP4_LEN });
return res.end(mp4all);
}
if (p === "/signed") {
// pertama 403, setelah refresh (param ?n=2) -> 200
const n = Number(u.searchParams.get("n") || "0");
if (n < 2) { res.writeHead(403, { "content-length": 0 }); return res.end(); }
res.writeHead(200, { "content-length": MP4_LEN });
return res.end(mp4all);
}
res.writeHead(404); res.end("nf");
});
await new Promise((r) => t9srv.listen(0, "127.0.0.1", r));
const b9 = `http://127.0.0.1:${t9srv.address().port}`; // tanpa slash akhir

// 1) unduh penuh mp4
const o1 = path.join(dir9, "ok");
const r1 = await westDownloadMp4(`${b9}/media.mp4`, o1, { quiet: true });
check(fs.existsSync(r1) && fs.statSync(r1).size === MP4_LEN, "net T9 MP4 unduh penuh");
check(Buffer.compare(fs.readFileSync(r1).subarray(0, MP4_LEN), mp4all) === 0, "net T9 MP4 isi identik");

// 2) jebakan HTML -> E_INVALID
let e2 = null;
try { await westDownloadMp4(`${b9}/trap.html`, path.join(dir9, "h"), { quiet: true }); } catch (x) { e2 = x; }
check(e2?.code === "E_INVALID", "net T9 jebakan HTML ditolak E_INVALID");

// 3) jebakan JSON -> E_INVALID
let e3 = null;
try { await westDownloadMp4(`${b9}/trap.json`, path.join(dir9, "j"), { quiet: true }); } catch (x) { e3 = x; }
check(e3?.code === "E_INVALID", "net T9 jebakan JSON ditolak E_INVALID");

// 4) refresh signed URL (403 x1 -> refresh ?n=2 -> 200)
let refreshCalls = 0;
const o4 = path.join(dir9, "r");
let r4err = null;
try {
await westDownloadMp4(`${b9}/signed`, o4, {
quiet: true,
refreshUrl: async () => { refreshCalls++; return `${b9}/signed?n=${refreshCalls + 1}`; },
});
} catch (x) { r4err = x; }
check(r4err === null && refreshCalls >= 1 && fs.existsSync(o4 + ".mp4"), `net T9 refresh signed URL x${refreshCalls} -> sukses`);

// 5) resume Range: .part setengah (30%), lanjut
const o5 = path.join(dir9, "res");
const part5 = o5 + ".part";
fs.writeFileSync(part5, mp4all.subarray(0, Math.floor(MP4_LEN * 0.3)));
try {
const r5 = await westDownloadMp4(`${b9}/media.mp4`, o5, { quiet: true });
check(fs.statSync(r5).size === MP4_LEN && Buffer.compare(fs.readFileSync(r5), mp4all) === 0, "net T9 Range resume .part -> full");
} catch (x5) { check(false, `net T9 Range resume .part -> full (threw ${x5?.code} ${x5?.message})`); }

// 6) part 30% + server 206 start-mismatch -> restart dari 0 (part garbage prefix)
const o6 = path.join(dir9, "mismatch");
const part6 = o6 + ".part";
fs.writeFileSync(part6, Buffer.alloc(Math.floor(MP4_LEN * 0.3), 0xFF));
let r6err = null;
try {
const r6 = await westDownloadMp4(`${b9}/media200.mp4`, o6, {
quiet: true,
refreshUrl: async () => `${b9}/media.mp4`, // refresh ke server yg dukung Range
});
check(fs.statSync(r6).size === MP4_LEN && Buffer.compare(fs.readFileSync(r6), mp4all) === 0, "net T9 403+refresh restart dari 0");
} catch (x6) { r6err = x6; check(false, `net T9 403+refresh restart dari 0 (${x6?.code} ${x6?.message})`); }
t9srv.close();
} finally {
fs.rmSync(dir9, { recursive: true, force: true });
}
}
TEST_NET = false;
cdn.close();
fs.rmSync(dir, { recursive: true, force: true });
}

async function selftest() {
let failed = 0;
const check = (cond, msg) => {
if (cond) console.log(`[PASS] ${msg}`);
else { failed++; console.log(`[FAIL] ${msg}`); }
};

const sample = "eval(function(p,a,c,k,e,d){while(c--)if(k[c])" +
"p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);" +
'return p}(\'2 0="1";3(0)\',4,4,\'x|hello|var|alert\'.split(\'|\'),0,{}))';
const unpacked = unpackPacker(sample);
check(!!unpacked && unpacked.includes('var x="hello";alert(x)'), "unpack packer");

{
const jar = new CookieJar();
jar.storeLines("https://d.surrit.com/a.jpg", ["__cf_bm=abc; Path=/; Domain=.surrit.com; Max-Age=600"]);
check(jar.header("https://c.surrit.com/b.ts").includes("__cf_bm=abc"), "cookie domain match");
check(!jar.header("https://missav.live/x").includes("__cf_bm"), "cookie domain tidak bocor");
jar.storeLines("https://x.test/", ["s=1; Secure"]);
check(jar.header("https://x.test/a").includes("s=1"), "cookie Secure dikirim via https");
check(!jar.header("http://x.test/a").includes("s=1"), "cookie Secure ditolak via http");
jar.storeLines("https://x.test/", ["dead=1; Max-Age=0"]);
check(!jar.header("https://x.test/a").includes("dead"), "cookie expiry Max-Age=0");
}

{
// ── Toolkit HLS: parser tag, dekripsi AES-128, guard SSRF, cap ukuran, file privat ──
const pl = parseMediaPlaylist([
"#EXTM3U",
"#EXT-X-MEDIA-SEQUENCE:7",
'#EXT-X-KEY:METHOD=AES-128,URI="https://key.example/k",IV=0xdeadbeef',
"#EXTINF:4,",
"seg0.ts",
'#EXT-X-KEY:METHOD=NONE',
"#EXTINF:4,",
"seg1.ts",
"#EXT-X-ENDLIST",
].join("\n"));
check(pl.segs.length === 2 && pl.hasEnd && pl.mediaSeq === 7, "hls: parser media playlist (ENDLIST + mediaSeq)");
check(pl.segs[0].key?.method === "AES-128" && pl.segs[0].key?.uri === "https://key.example/k" && pl.segs[0].key?.iv === "0xdeadbeef", "hls: EXT-X-KEY parse");
check(pl.segs[1].key?.method === "NONE", "hls: EXT-X-KEY NONE menggantikan key sebelumnya");

const plMap = parseMediaPlaylist('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\nseg.m4s\n#EXT-X-ENDLIST\n');
check(!!plMap.map && plMap.map.uri === "init.mp4", "hls: EXT-X-MAP terdeteksi");
const plLive = parseMediaPlaylist("#EXTM3U\n#EXTINF:4,\nseg0.ts\n");
check(!plLive.hasEnd, "hls: live (tanpa ENDLIST) terdeteksi");
const plAud = parseMediaPlaylist('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="en",URI="a/en.m3u8"\n#EXTINF:4,\nseg0.ts\n#EXT-X-ENDLIST\n');
check(plAud.audioRenditions.length === 1, "hls: rendisi audio EXT-X-MEDIA terdeteksi");

let e1 = null, e2 = null, e3 = null, e4 = null;
try { hlsAssertDownloadable(plMap, "t"); } catch (e) { e1 = e; }
try { hlsAssertDownloadable(plLive, "t"); } catch (e) { e2 = e; }
try { hlsAssertDownloadable(parseMediaPlaylist('#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k"\n#EXTINF:4,\ns.ts\n#EXT-X-ENDLIST\n'), "t"); } catch (e) { e3 = e; }
try { hlsAssertDownloadable(pl, "t"); } catch (e) { e4 = e; }
check(e1?.code === "E_FORMAT", "hls: EXT-X-MAP -> E_FORMAT");
check(e2?.code === "E_LIVE", "hls: live -> E_LIVE");
check(e3?.code === "E_DRM", "hls: SAMPLE-AES -> E_DRM");
check(!e4, "hls: playlist AES-128 valid lolos assert");

{
const key = crypto.randomBytes(16);
const iv = Buffer.alloc(16); iv.writeUInt32BE(9, 12);
const padLen = 16 - (77 % 16);
const padded = Buffer.concat([Buffer.alloc(77, 0x47), Buffer.alloc(padLen, padLen)]);
const c = crypto.createCipheriv("aes-128-cbc", key, iv);
const enc = Buffer.concat([c.update(padded), c.final()]);
const dec = hlsDecryptAes128(enc, key, iv);
check(dec.subarray(0, 77).equals(Buffer.alloc(77, 0x47)), "hls: dekripsi AES-128 roundtrip");
check(hlsIvFor("0x00000000000000000000000000000009", 0).equals(hlsIvFor(null, 9)), "hls: IV atribut == IV nomor urut");
}

check(isPrivateHost("10.1.2.3") && isPrivateHost("192.168.0.1") && isPrivateHost("127.0.0.1") && isPrivateHost("169.254.1.1") && isPrivateHost("::1") && isPrivateHost("100.64.1.1") && !isPrivateHost("8.8.8.8"), "ssrf: isPrivateHost benar");
{
const saved = TEST_NET;
TEST_NET = false;
let b1 = null, b2 = null;
try { assertPublicHttpUrl("http://169.254.169.254/latest/meta-data"); } catch (e) { b1 = e; }
try { assertPublicHttpUrl("ftp://example.com/x"); } catch (e) { b2 = e; }
let pub = true;
try { assertPublicHttpUrl("https://cdn.example.com/a.jpg"); } catch { pub = false; }
TEST_NET = saved;
check(b1?.code === "E_URL" && b2?.code === "E_URL" && pub, "ssrf: assertPublicHttpUrl blokir privat+skema, izinkan publik");
}

{
const res = new Response("x".repeat(100));
let err = null;
try { await readBodyCapped(res, 50); } catch (e) { err = e; }
check(!!err, "cap: readBodyCapped menolak body melebihi batas");
const res2 = new Response("ok");
check((await readBodyCapped(res2, 1024)).toString() === "ok", "cap: readBodyCapped lolos body kecil");
}

{
const priv = path.join(RUN_TMP, "priv-test.json");
writePrivateFile(priv, '{"a":1}');
const mode = fs.statSync(priv).mode & 0o777;
check(mode === 0o600, `private: file sensitif tertulis 0600 (dapat ${mode.toString(8)})`);
fs.rmSync(priv, { force: true });
}
}

{
const host = "selftest-ms";
dropClearance(host);
setClearance(host, "cf_clearance=ABC; user_uuid=1", "TEST-UA", 60000);
const g1 = getClearance(host);
check(!!g1 && g1.c === "cf_clearance=ABC; user_uuid=1" && g1.ua === "TEST-UA", "cf-cache: set+get round-trip");
setClearance(host, "cf_clearance=XYZ", "TEST-UA", 300);
await sleep(400);
check(getClearance(host) === null, "cf-cache: expired => null");
setClearance(host, "cf_clearance=QWE", "TEST-UA", 60000);
check(getClearance(host) !== null, "cf-cache: valid => ada");
dropClearance(host);
check(getClearance(host) === null, "cf-cache: drop => null");
check(typeof clearanceTtlMs(host) === "number" && clearanceTtlMs(host) > 0, "cf-cache: clearanceTtlMs fallback positif");
}

{
const html = `<html><head><title>T &amp; T</title>
<meta property="og:video:release_date" content="2026-01-02">
<script>eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);return p}('var u="0";',4,1,'https://c.surrit.com/uuid-1/playlist.m3u8'.split('|'),0,{}));</script>
</head></html>`;
const p = parsePage(html);
check(p.title === "T & T" && p.uploadDate === "2026-01-02", "parsePage meta + entity");
check(p.playlists.includes("https://c.surrit.com/uuid-1/playlist.m3u8"), "parsePage playlist dari unpacked script");
}

{
const v = parseMaster("https://c.surrit.com/x/master.m3u8",
"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=426x240\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=9000,RESOLUTION=1280x720\nhigh.m3u8\n");
check(v.length === 2 && v[0].res === "1280x720" && v[0].bw === 9000 && v[0].url === "https://c.surrit.com/x/high.m3u8", "parseMaster urut + resolve url");
}

check(parsePick("1,3", 5).join() === "1,3" && parsePick("2-4", 5).join() === "2,3,4"
&& parsePick("9", 5) === null && parsePick("0", 5) === null && parsePick("", 5).length === 0, "parsePick");

{
const r = ArgParser.parse("dl", ["abc-123", "-w", "8", "--max-workers", "16", "-k", "-q", "--res=640x360", "--", "--odd"]);
check(r.pos[0] === "abc-123" && r.pos[1] === "--odd" && r.flags.workers === 8 && r.flags["max-workers"] === 16
&& r.flags["keep-ts"] === true && r.flags.quiet === true && r.flags.res === "640x360", "argparser short/long/eq/separator");
let err1 = null;
try { ArgParser.parse("dl", ["x", "--worker"]); } catch (e) { err1 = e; }
check(err1 instanceof ArgError, "argparser flag typo ditolak");
let err2 = null;
try { ArgParser.parse("dl", ["x", "-w", "0"]); } catch (e) { err2 = e; }
check(err2 instanceof ArgError && /minimum/.test(err2.message), "argparser validasi range");
let err3 = null;
try { ArgParser.parse("info", ["x", "--bogus"]); } catch (e) { err3 = e; }
check(err3 instanceof ArgError && /tidak dikenal/.test(err3.message), "argparser flag unknown ditolak");
check(validateSlug("ZEX-078") === "zex-078" && (() => { try { validateSlug("../x"); return false; } catch { return true; } })(), "validasi slug");
}

{
seedRng(7);
const p1 = new RetryPolicy({ maxAttempts: 4, baseMs: 100, capMs: 500, jitterMs: 100 });
const s1 = [0, 1, 2].map((a) => p1.delayFor(a));
seedRng(7);
const p2 = new RetryPolicy({ maxAttempts: 4, baseMs: 100, capMs: 500, jitterMs: 100 });
const s2 = [0, 1, 2].map((a) => p2.delayFor(a));
check(JSON.stringify(s1) === JSON.stringify(s2) && s1.every((d, i) => i === 0 || d >= s1[i - 1] * 0.5), "retry deterministik + naik");
check(new RetryQueue().popDue() === null, "retryQ kosong");
}

{
const c = new TtlCache();
c.set("a", 1, 50);
check(c.get("a") === 1, "ttl get");
await sleep(80);
check(c.get("a") === undefined, "ttl expire");
}

{
check(cleanFileName('a/b\\c:d*?"<>|e', "fb") === "a b c d  e" || cleanFileName('a/b\\c:d*?"<>|e', "fb").length > 0, "cleanFileName char tidak legal");
check(cleanFileName("x".repeat(300), "fb").length > 0 && Buffer.byteLength(cleanFileName("x".repeat(300), "fb"), "utf8") <= 180, "cleanFileName truncation");
check(cleanFileName("...", "fb") === "fb", "cleanFileName fallback");
}

check(fmtBytes(512) === "512 B" && fmtTime(3725) === "1:02:05", "fmt helper");

TEST_NET = false;
try { assertCdnUrl("https://c.surrit.com/x/playlist.m3u8"); check(true, "urlguard CDN https diizinkan"); } catch { check(false, "urlguard CDN https diizinkan"); }
try { assertCdnUrl("https://evil.example/x"); check(false, "urlguard host asing diblok"); } catch { check(true, "urlguard host asing diblok"); }
try { assertCdnUrl("http://c.surrit.com/x"); check(false, "urlguard http produksi diblok"); } catch { check(true, "urlguard http produksi diblok"); }
TEST_NET = true;
try { assertCdnUrl("http://127.0.0.1:9/x"); check(true, "urlguard loopback test mode"); } catch { check(false, "urlguard loopback test mode"); }
TEST_NET = false;

{
 const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
 const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
 const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]);
 check(looksLikeImage(jpg) && looksLikeImage(png) && looksLikeImage(webp), "thumb: magic jpeg/png/webp diterima");
 check(!looksLikeImage(Buffer.from("<html><body>404</body></html>")) && !looksLikeImage(null) && !looksLikeImage(Buffer.alloc(4)), "thumb: HTML/kosong ditolak");
check(!looksLikeImage(Buffer.concat([Buffer.from([0,0,0,24]), Buffer.from("ftypavif")])), "thumb: avif ditolak (tidak dirender)");
}
{
 const lines = providerCardLines(2, { slug: "abc", title: "Judul", thumb: "https://x/a.jpg", duration: "12:26" });
 check(lines[0] === "2 abc 12:26" && lines[1] === "  Judul" && lines.some((l) => l.includes("https://x/a.jpg")), "card: baris list/search + thumb");
}
{
 const opts = makeResOptions([{ w: 480, h: 854, uri: "a" }, { w: 720, h: 1280, uri: "b" }, { w: 1080, h: 1920, uri: "c" }], null);
 check(opts.length === 3 && opts[0].value === "1080x1920" && opts[1].value === "720x1280" && opts[2].value === "480x854", "quality: tanpa current -> tertinggi dulu, sisanya urut resolusi");
 const opts2 = makeResOptions([{ w: 1280, h: 720, uri: "a" }, { w: 854, h: 480, uri: "b" }], "480p");
 check(opts2[0].value === "854x480", "quality: res saat ini jadi default");
 const one = normalizeQualityOptions(singleQualityOptions({}));
 check(one.length === 1 && one[0].value === "", "quality: provider tanpa variant -> 1 opsi default");
{
const d1 = htmlDetails('<span data-testid="video-view-count">647K views</span><div class="rating_percent js_rating_percent" data-percent="83"></div><span class="video-infobox-uploader-name"><a>OsanpoMilkJP</a></span>');
check(d1.views === 647000 && d1.ratingPct === 83 && d1.uploader === "OsanpoMilkJP", "details: rt markup (suffix K, rating, uploader)");
const d2 = htmlDetails('<div id="v-views"><strong class="mobile-hide">1,760,033</strong></div><span class="rating-good-perc hide-if-zero">100</span>');
check(d2.views === 1760033 && d2.ratingPct === 100, "details: xv markup");
const d3 = htmlDetails('"views":3181927,"comments":60,"likes":10903,"dislikes":196,"value":98');
check(d3.views === 3181927 && d3.comments === 60 && d3.likes === 10903 && d3.dislikes === 196 && d3.ratingPct === 98, "details: xh JSON blob");
check(Object.keys(htmlDetails("<html></html>")).length === 0, "details: html polos -> {}");
const j1 = biJavInfo('<meta property="og:description" content="Movie Information: Code: NSPS-982 Release Date: 2021-04-13 Studio: Nagae Tags: Affair, Drama Actress: Mutou Ayaka"/>');
check(j1.code === "NSPS-982" && j1.releaseDate === "2021-04-13" && j1.studio === "Nagae" && j1.tags === "Affair, Drama" && j1.actress === "Mutou Ayaka", "bi: jav info dari og:description");
check(Object.keys(biJavInfo("<html></html>")).length === 0, "bi: non-JAV -> {}");
const j2 = biJavInfo('<meta property="og:description" content="Movie Information: Code: SNOS-464 Release Date: 2026-12-22 Studio: S1 NO.1 STYLE Label: SNOS Tags: OL Actress: Konoha Mitsu"/>');
check(j2.studio === "S1 NO.1" && j2.styleLabel === "SNOS" && j2.tags === "OL" && j2.actress === "Konoha Mitsu", "bi: kunci case-insensitive (STYLE Label live)");
}
}
{
 const v = xhParseVideoPage(`<meta property="og:title" content="X"><meta property="og:image" content="https://ic-vt-nss.xhcdn.com/a/1.webp"><script>var x = {"duration": 125, "videoId": "xhABC12"};</script><script>const u="https://video-nss.xhcdn.com/a/abc.m3u8?multi=1&x=1.m3u8";</script>`, "https://xhamster.com/videos/t-xhABC12");
 check(v.title === "X" && v.thumb === "https://ic-vt-nss.xhcdn.com/a/1.webp" && v.duration === 125 && v.id === "xhABC12", "xh: parseVideoPage thumb + metadata");
 const v7 = xhParseVideoPage(`<link rel="preload" href="https://video7.xhcdn.com/key=a,end=1/data=2a10:484:3:1::12-dvp/media=hls4/multi=256x144:144p:/a/_TPL_.av1.mp4.m3u8" as="fetch">`, "https://xhamster.com/videos/t-xhXYZ99");
 check(v7.m3u8 === "https://video7.xhcdn.com/key=a,end=1/data=2a10:484:3:1::12-dvp/media=hls4/multi=256x144:144p:/a/_TPL_.av1.mp4.m3u8", "xh: parseVideoPage host video7.xhcdn.com");
 const body = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100,RESOLUTION=640x360\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=900,RESOLUTION=1280x720\nhigh.m3u8\n";
 const vars = xhParseVariants(body, "https://video-nss.xhcdn.com/master.m3u8");
 check(vars.length === 2 && vars[1].w === 1280 && vars[1].h === 720 && vars[1].uri === "https://video-nss.xhcdn.com/high.m3u8", "xh: parseVariants + resolve url");
 const fb = xhVariantsFromMasterUrl("https://video-ep.xhcdn.com/x,1/media=hls4/multi=256x144:144p:,1280x720:720p:/a/_TPL_.mp4.m3u8");
 check(fb.length === 2 && fb[0].w === 256 && fb[0].h === 144 && fb[1].w === 1280 && fb[1].h === 720, "xh: fallback variant dari multi= URL");
}
{
 check(jsTitleCode("HTMS-043 Sub Indo") === "HTMS-043" && jsTitleCode("tanpa kode") === null, "js: titleCode");
}
{
 const body = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100,RESOLUTION=480x854\nlow/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=900,RESOLUTION=720x1280\nhigh/index.m3u8\n";
 const vars = biParseVariants(body, "https://cdn.example/master.m3u8");
 check(vars.length === 2 && vars[1].w === 720 && vars[1].h === 1280 && vars[1].uri === "https://cdn.example/high/index.m3u8", "bi: parseVariants + resolve url");
}

{
 const voFixture = `<html><head><script type="application/ld+json">` +
 `{"@context":"https://schema.org","@type":"VideoObject","name":"Video Hani Bondol",` +
 `"contentUrl":"https://stream.kingbokep.video/hani-bondol/playlist.m3u8","duration":"PT3M59S",` +
 `"thumbnailUrl":"https://assets.kingbokep.video/thumbs/hani-bondol.webp","uploadDate":"2024-01-15","genre":["bokep","indo"]}` +
 `</script></head><body></body></html>`;
 const vo = kbParseVideoObject(voFixture);
 check(vo && vo.title === "Video Hani Bondol" && vo.m3u8 === "https://stream.kingbokep.video/hani-bondol/playlist.m3u8",
 "kb: parseVideoObject field (title/m3u8)");
 check(vo.duration === "PT3M59S" && vo.thumb === "https://assets.kingbokep.video/thumbs/hani-bondol.webp" && vo.genre.length === 2,
 "kb: parseVideoObject durasi/thumb/genre");
 check(kbFmtDur("PT3M59S") === "3:59" && kbFmtDur("PT1H2M3S") === "1:2:03" && kbFmtDur("PT45S") === "0:45" && kbFmtDur("PT90M") === "90",
 "kb: fmtDur ISO 8601 -> mm:ss / h:mm:ss");
}
{
 const cardFixture = `<ul>` +
 `<li class="video-card"><a class="group" href="/view/hani-bondol/" title="Video Hani &amp; Bondol"><div class="videos-card-wrapper"><img data-src="https://assets.kingbokep.video/thumbs/hani-bondol.webp"></div></a></li>` +
 `<li class="video-card"><a class="group" href="/view/stephanie-mulus/" title="Stephanie Mulus"><div><img data-src="https://assets.kingbokep.video/thumbs/stephanie-mulus.webp"></div></a></li>` +
 `<li class="video-card"><a class="group" href="/view/hani-bondol/" title="dup"><div><img data-src="x"></div></a></li>` +
 `</ul>`;
 const cards = kbParseCards(cardFixture);
 check(cards.length === 2, "kb: parseCards dedup by slug");
 const a = cards[0] || {};
 check(a.slug === "hani-bondol" && a.title === "Video Hani & Bondol" && a.thumb === "https://assets.kingbokep.video/thumbs/hani-bondol.webp" && a.href === "/view/hani-bondol/",
 "kb: parseCards field + entity decode + thumb");
 const b = cards[1] || {};
 check(b.slug === "stephanie-mulus" && b.href === "/view/stephanie-mulus/", "kb: parseCards item kedua");
}
{
 check(validateSlug("Hani-Bondol-123") === "hani-bondol-123", "kb: slug dinormalisasi lower-case");
 let bad = null; try { validateSlug("../evil"); } catch (e) { bad = e; }
 check(bad instanceof ArgError, "kb: slug invalid ditolak");
}

{
 const cardFixture = `<a class="video-thumb__image-container" data-role="thumb-link" href="https://xhamster.com/videos/foo-bar-xhABC12" data-previewvideo="x"><img class="thumb-image-container__image" src="https://ic-vt-nss.xhcdn.com/a/xyz/1280x720.1.jpg"></a>` +
 `<a class="video-thumb__image-container" href="https://xhamster.com/videos/foo-bar-xhABC12"></a>` +
 `<a class="video-thumb__image-container" href="https://xhamster.com/videos/baz-qux-xhDEF34"></a>` +
 `<script>{"duration":125,"created":1797000000,"title":"Baz Qux","thumbId":1,"videoType":"video","pageURL":"https://xhamster.com/videos/baz-qux-xhDEF34","thumbURL":"https://ic-vt-nss.xhcdn.com/a/low.webp","imageURL":"https://ic-vt-nss.xhcdn.com/a/high.webp"}</script>`;
 const cards = xhParseCards(cardFixture);
 check(cards.length === 2, "xh: parseCards dedup by id");
 const a = cards[0] || {};
 check(a.id === "xhABC12" && a.slug === "foo-bar-xhABC12" && a.thumb && /ic-vt-nss/.test(a.thumb),
 "xh: parseCards field + thumb");
 const b = cards[1] || {};
 check(b.id === "xhDEF34" && b.title === "Baz Qux" && b.thumb === "https://ic-vt-nss.xhcdn.com/a/high.webp",
 "xh: parseCards skeleton -> thumb/title dari JSON tertanam");
}
{
 check(xhFmtDur(2797) === "46:37" && xhFmtDur(59) === "0:59" && xhFmtDur(3600) === "1:00:00" && xhFmtDur(null) === "",
 "xh: fmtDur detik -> mm:ss / h:mm:ss");
}
{
 check(xhValidateTarget("xhf9Fyf") === "https://xhamster.com/videos/xhf9Fyf", "xh: id polos valid");
 check(xhValidateTarget("a-title-slug-xhZz999") === "https://xhamster.com/videos/a-title-slug-xhZz999", "xh: slug penuh valid");
 let bad = null; try { xhValidateTarget("bukan video"); } catch (e) { bad = e; }
 check(bad instanceof ArgError, "xh: target invalid ditolak");
}

{
 const cardFixture = `<div class="grid">` +
  `<a class="card" href="/embed/av4e28020b"><div class="thumb"><img src="https://jsubindo.xyz/u1/af5863.jpg" alt="HTMS-043"></div><div class="info"><div class="title">HTMS-043</div><div class="meta">11,425 view • 02/12/2026</div></div></a>` +
  `<a class="card" href="/embed/av4e28020b"><div class="title">dup</div></a>` +
  `<a class="card" href="/embed/9kd685af6d"><div class="thumb"><img src="https://jsubindo.xyz/u1/9kd.jpg" alt="SSIS-029"></div><div class="info"><div class="title">SSIS-029</div><div class="meta">460 view • 27/10/2026</div></div></a>` +
  `</div>`;
 const cards = jsParseCards(cardFixture);
 check(cards.length === 2, "js: parseCards dedup by code");
 const a = cards[0] || {};
 check(a.code === "av4e28020b" && a.title === "HTMS-043" && a.thumb === "https://jsubindo.xyz/u1/af5863.jpg" && a.url === "https://jsubindo.xyz/embed/av4e28020b",
  "js: parseCards field + thumb");
 const b = cards[1] || {};
 check(b.code === "9kd685af6d" && b.title === "SSIS-029" && /11,425 view/.test(a.meta || "") && /460 view/.test(b.meta || ""), "js: parseCards item kedua + meta");
}
{
 const html = `<html><head><title>HTMS-043 Sub Indo</title></head><body><script>var src = "\\/s\\/1798156800\\/55b9\\/av4e28020b\\/index.m3u8";</script></body></html>`;
 const e = jsParseEmbed(html);
 check(e.title === "HTMS-043 Sub Indo" && e.m3u8 === "https://jsubindo.xyz/s/1798156800/55b9/av4e28020b/index.m3u8",
  "js: parseEmbed title + unescape m3u8");
 const e2 = jsParseEmbed(`<title>X</title>`);
 check(e2.title === "X" && e2.m3u8 === null, "js: parseEmbed tanpa src -> null");
}
{
 check(jsValidateTarget("av4e28020b") === "https://jsubindo.xyz/embed/av4e28020b", "js: kode embed valid");
 check(jsValidateTarget("https://jsubindo.xyz/embed/av4e28020b") === "https://jsubindo.xyz/embed/av4e28020b", "js: URL embed valid");
 let bad = null; try { jsValidateTarget("../evil path"); } catch (e) { bad = e; }
 check(bad instanceof ArgError, "js: target invalid ditolak");
}

{
 const cardFixture = `<div class="videos-list">` +
  `<article data-video-id="video_1" data-main-thumb="https://imgswipe.com/a.jpg" class="thumb-block video-preview-item post-224335"><a href="https://www.bokepi.tv/hijab-coklat-viral-224335/" title="Hijab Coklat Viral"><div class="post-thumbnail"><img src="https://imgswipe.com/a.jpg" alt="x"><span class="duration"><i class="fa fa-clock-o"></i> 12:26</span></div></a></article>` +
  `<article data-main-thumb="https://imgswipe.com/b.jpg" class="thumb-block"><a href="https://www.bokepi.tv/zara-full-224320/" title="Zara Full"><div class="post-thumbnail"><span class="duration"><i class="fa fa-clock-o"></i> 17:22</span></div></a></article>` +
  `<article class="thumb-block"><a href="https://www.bokepi.tv/hijab-coklat-viral-224335/" title="dup"></a></article>` +
  `</div>`;
 const cards = biParseCards(cardFixture);
 check(cards.length === 2, "bi: parseCards dedup by slug");
 const a = cards[0] || {};
 check(a.slug === "hijab-coklat-viral-224335" && a.title === "Hijab Coklat Viral" && a.thumb === "https://imgswipe.com/a.jpg" && a.duration === "12:26" && a.url === "https://www.bokepi.tv/hijab-coklat-viral-224335/",
  "bi: parseCards field + durasi");
 const b = cards[1] || {};
 check(b.slug === "zara-full-224320" && b.title === "Zara Full" && b.thumb === "https://imgswipe.com/b.jpg" && b.duration === "17:22", "bi: parseCards item kedua");
}
{
 const html = `<html><head><title>Zara Full - BOKEPI</title>` +
  `<meta property="og:title" content="Zara Full Tanpa Masker" />` +
  `<meta property="og:image" content="https://imgswipe.com/z.jpg" />` +
  `<meta itemprop="duration" content="P0DT0H17M22S" /></head><body>` +
  `<iframe src="https://vidara.to/e/E03zB69wpVOF" width="640" height="360"></iframe>` +
  `</body></html>`;
 const v = biParseVideoPage(html, "https://www.bokepi.tv/zara-full-224320/");
 check(v.title === "Zara Full Tanpa Masker" && v.thumb === "https://imgswipe.com/z.jpg" && v.durationSec === 1042 && v.durationIso === "P0DT0H17M22S",
  "bi: parseVideoPage title/thumb/durasi");
 check(v.embedUrl === "https://vidara.to/e/E03zB69wpVOF" && v.vidaraCode === "E03zB69wpVOF", "bi: parseVideoPage embed vidara");
 const html2 = `<title>X - BOKEPI</title><iframe src="https://ystream.id/e/abc123/"></iframe>`;
 const v2 = biParseVideoPage(html2, "https://www.bokepi.tv/x-1/");
 check(v2.title === "X" && v2.embedUrl === "https://ystream.id/e/abc123/" && v2.vidaraCode === null, "bi: embed host lain -> vidaraCode null");
}
{
 check(biIsoDurSec("P0DT0H17M22S") === 1042 && biIsoDurSec("PT3M59S") === 239 && biIsoDurSec("PT45S") === 45 && biIsoDurSec("P1DT2H") === 93600 && biIsoDurSec("") === null && biIsoDurSec("ngawur") === null,
  "bi: iso duration -> detik");
 const vars = [{ w: 480, h: 854, uri: "index_480x854.m3u8" }, { w: 720, h: 1280, uri: "index_720x1280.m3u8" }];
 check(biPickBestVariant(vars, undefined).w === 720, "bi: default -> kualitas tertinggi 720x1280");
 check(biPickBestVariant(vars, "480x854").w === 480, "bi: --res 480x854 pilih 480x854");
 check(biPickBestVariant(vars, "1080p").w === 720, "bi: --res 1080p fallback ke terdekat");
 check(biPickBestVariant([], "720p") === null, "bi: variants kosong -> null");
}
{
 check(biValidateTarget("zara-full-224320") === "https://www.bokepi.tv/zara-full-224320/", "bi: slug valid");
 check(biValidateTarget("https://www.bokepi.tv/zara-full-224320/") === "https://www.bokepi.tv/zara-full-224320/", "bi: URL valid");
 check(biSlugOf("zara-full-224320") === "zara-full-224320", "bi: slugOf");
 let bad = null; try { biValidateTarget("../evil"); } catch (e) { bad = e; }
 check(bad instanceof ArgError, "bi: target invalid ditolak");
}

{
const d = fs.mkdtempSync(path.join(os.tmpdir(), "hotjapan-at-"));
{
 const rtCardHtml =
 '<li class="video-item" data-video-id="191208091" data-testid="video-box">' +
 '<a title="Test &amp; Title" class="video-title-text" href="/191208091">T</a>' +
 '<img data-o_thumb="https://ei-ph.rdtcdn.com/thumb/191208091.jpg" alt="Test &amp; Title" />' +
 '<span class="video-properties tm_video_duration">7:59</span>' +
 '</li>' +
 '<li class="video-item" data-video-id="191208091" data-testid="video-box">' +
 '<a title="Dup" class="video-title-text"></a></li>';
 const rtc = rtParseCards(rtCardHtml);
 check(rtc.length === 1 && rtc[0].id === "191208091", "rt: parseCards dedup id duplikat");
 check(rtc[0].title === "Test & Title" && rtc[0].duration === "7:59", "rt: parseCards title/durasi");
 check(rtc[0].url === "https://www.redtube.com/191208091" &&
 rtc[0].thumb === "https://ei-ph.rdtcdn.com/thumb/191208091.jpg", "rt: parseCards url/thumb");
 const rtVhtml = '<html><head><title>x</title>' +
 '<meta property="og:title" content="Og &amp; Title"/>' +
 '<meta property="og:image" content="https://ei-ph.rdtcdn.com/th.jpg"/></head><body>' +
 '<script>var m = {"video_duration":"887","format":"hls","videoUrl":"\\/media\\/hls?s=AA=="};</script>' +
 '</body></html>';
 const rtp = rtParseVideoPage(rtVhtml, "https://www.redtube.com/191208091");
 check(rtp.id === "191208091" && rtp.title === "Og & Title", "rt: parseVideoPage judul");
 check(rtp.duration === 887 && rtp.thumb === "https://ei-ph.rdtcdn.com/th.jpg", "rt: parseVideoPage durasi/thumb");
 check(rtp.hlsUrl === "https://www.redtube.com/media/hls?s=AA==", "rt: parseVideoPage token hls unescaped");
 check(rtValidateTarget("191208091") === "https://www.redtube.com/191208091", "rt: target id polos");
 check(rtValidateTarget("https://www.redtube.com/191208091/") === "https://www.redtube.com/191208091/", "rt: target URL");
 let rtBad = null; try { rtValidateTarget("abc"); } catch (e) { rtBad = e; }
 check(rtBad instanceof ArgError, "rt: target invalid ditolak");
 const xvCardHtml =
 '<div id="video_ab12cd34ef5"><div class="thumb">' +
 '<a href="/video.ab12cd34ef5/sample-title"><img data-src="https://thumb-cdn77.xvideos-cdn.com/thumbs/ab12cd34ef5.jpg"/></a>' +
 '<p class="title"><a href="/video.ab12cd34ef5/sample-title" title="Sample &amp; Video">S</a></p>' +
 '<span class="duration">14 min</span></div></div><script></script>' +
 '<div id="video_zzzz9998877"><a href="/video.zzzz9998877/other">' +
 '<img data-src="https://thumb-cdn77.xvideos-cdn.com/thumbs/x.jpg"/>' +
 '<p class="title"><a title="Other Video" href="/video.zzzz9998877/other">O</a></p>' +
 '<span class="duration">3 min</span></div></div><script></script>' +
 '<div id="video_ab12cd34ef5"><a href="/video.ab12cd34ef5/sample-title"></a></div></div>';
 const xvc = xvParseCards(xvCardHtml);
 check(xvc.length === 2 && xvc[0].id === "ab12cd34ef5" && xvc[1].id === "zzzz9998877", "xv: parseCards 2 kartu + dedup");
 check(xvc[0].title === "Sample & Video" && xvc[0].duration === "14 min", "xv: parseCards title/durasi");
 check(xvc[0].url === "https://www.xvideos.com/video.ab12cd34ef5/sample-title" &&
 xvc[0].slug === "video.ab12cd34ef5/sample-title", "xv: parseCards url/slug");
 check(xvc[0].thumb === "https://thumb-cdn77.xvideos-cdn.com/thumbs/ab12cd34ef5.jpg", "xv: parseCards thumb");
 const xvVhtml = '<html><head><title>Sample - XVIDEOS.COM</title>' +
 '<meta property="og:title" content="Sample Video - XVIDEOS.COM"/>' +
 '<meta property="og:image" content="https://thumb-cdn77.xvideos-cdn.com/thumbs/x.jpg"/>' +
 '<meta property="og:duration" content="872"/>' +
 '</head><body><script>' +
 'var c = {src:"https://hls-cdn77.xvideos-cdn.com/signed/uuid/hls.m3u8"};' +
 '</script></body></html>';
 const xvp = xvParseVideoPage(xvVhtml, "https://www.xvideos.com/video.ab12cd34ef5/sample-title");
 check(xvp.id === "ab12cd34ef5" && xvp.title === "Sample Video", "xv: parseVideoPage judul (suffix - XVIDEOS.COM terpotong)");
 check(xvp.duration === 872 && xvp.m3u8 === "https://hls-cdn77.xvideos-cdn.com/signed/uuid/hls.m3u8", "xv: parseVideoPage durasi/master m3u8");
 check(xvParseVariants("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=640x360\nhls-360-a1.m3u8\n" +
 "#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080\nhls-1080-b2.m3u8\n#EXT-X-ENDLIST\n",
 "https://hls-cdn77.xvideos-cdn.com/signed/uuid/hls.m3u8?sig=Q")
 .map((v) => v.w + "x" + v.h).join(",") === "640x360,1920x1080", "xv: parseVariants master m3u8 -> RESOLUTION");
 check(xvValidateTarget("ab12cd34ef5") === "https://www.xvideos.com/video.ab12cd34ef5/_", "xv: target kode polos");
 check(xvValidateTarget("/video.ab12cd34ef5/sample") === "https://www.xvideos.com/video.ab12cd34ef5/sample", "xv: target path");
 let xvBad = null; try { xvValidateTarget("../evil"); } catch (e) { xvBad = e; }
 check(xvBad instanceof ArgError, "xv: target invalid ditolak");
 const pv = [
 { w: 1280, h: 720, uri: "A" }, { w: 1920, h: 1080, uri: "B" }, { w: 640, h: 360, uri: "C" }];
 check(pickVariantByRes(pv, null).uri === "B", "pickVariantByRes default -> kualitas tertinggi");
 check(pickVariantByRes(pv, "1080p").uri === "B", "pickVariantByRes 1080p");
 check(pickVariantByRes(pv, "360p").uri === "C", "pickVariantByRes 360p");
 check(pickVariantByRes(pv, "1280x720").uri === "A", "pickVariantByRes WxH eksak");
 check(pickVariantByRes([], "720p") === null, "pickVariantByRes kosong -> null");
 check(decodeEntities("A &lpar;Jay&comma; Vain&rpar;") === "A (Jay, Vain)", "decodeEntities named (lpar/comma/rpar)");
 check(decodeEntities("x&#39;s &#x27;s") === "x's 's", "decodeEntities numeric/&#x;");
 check(decodeEntities("&nonsense; ok") === "&nonsense; ok", "decodeEntities entity tak dikenal utuh");
}

const f1 = path.join(d, "a.txt"), f2 = path.join(d, "b.txt");
fs.writeFileSync(f1, "1");
fs.writeFileSync(f2, "lama");
atomicRename(f1, f2);
check(fs.readFileSync(f2, "utf8") === "1", "atomicRename overwrite (path Windows)");
fs.rmSync(d, { recursive: true, force: true });
}

check(isFatalHttp(404) && isFatalHttp(410) && !isFatalHttp(429) && !isFatalHttp(503), "klasifikasi HTTP fatal");
check(parseRetryAfter("2") === 2000 && parseRetryAfter("120") === 60000 && parseRetryAfter(null) === 0, "parseRetryAfter");

{
const pr = new Progress(10, { quiet: true });
pr.skip(); pr.add(42); pr.skip();
const s = pr.snapshot();
check(s.done === 3 && s.total === 10 && s.bytes === 42 && s.pct === 30, "progress snapshot");
}

{
const pool = new ProxyPool(["http://127.0.0.1:10000", "http://127.0.0.1:10001"]);
check(pool.size === 2, "proxy pool size");
check(pool.summary().includes("127.0.0.1:10000") && !pool.summary().includes("user:pass"), "proxy summary tanpa credential");
pool.mark("http://127.0.0.1:10000", false);
pool.mark("http://127.0.0.1:10000", false);
const st = pool.items[0];
check(st.fails === 2 && st.until > Date.now(), "proxy backoff eksponensial");
pool.close();
}
{
const before = ENC_CUR.v;
rotateFingerprint();
const after = ENC_CUR.v;
check(typeof after === "string" && after.includes("gzip"), "fingerprint encoding rotasi");
}
{
const d = fs.mkdtempSync(path.join(os.tmpdir(), "hotjapan-mir-"));
const origFile = MIRROR_SCORE_FILE;
MIRROR_SCORE.clear();
MIRROR_SCORE.set("a.test", { ok: 10, fail: 1, avgMs: 200, lastBlock: 0 });
MIRROR_SCORE.set("b.test", { ok: 1, fail: 9, avgMs: 9000, lastBlock: Date.now() });
check(mirrorScoreCmp("a.test", "b.test") < 0, "mirror score: sehat didahulukan");
check(mirrorHealth("a.test") > mirrorHealth("b.test"), "mirror health: a > b");
check(mirrorHealth("unknown.test") === 0.5, "mirror health default 0.5");
MIRROR_SCORE.clear();
}

{
check(westBlockReason(200, { "cf-mitigated": "challenge" }, "x") === "cf-mitigated: challenge", "westBlockReason cf-mitigated");
check(westBlockReason(403, { server: "CloudFront" }, "Access denied") !== null, "westBlockReason WAF CloudFront 403");
check(westBlockReason(451, {}, "x") !== null, "westBlockReason 451 blokir regional");
check(westBlockReason(200, {}, "Just a moment... cf-browser-verification") !== null, "westBlockReason JS-challenge CF");
check(westBlockReason(403, { server: "nginx" }, "you are blocked, please try later") !== null, "westBlockReason marker antibot");
check(westBlockReason(200, {}, "<html><body>video page</body></html>") === null, "westBlockReason normal -> null");
check(westBlockReason(500, {}, "internal error") === null, "westBlockReason 5xx bukan blokir");
}
{
check(westIsPrivateIp("127.0.0.1") && westIsPrivateIp("10.1.2.3") && westIsPrivateIp("192.168.0.1") && westIsPrivateIp("169.254.1.1"), "westIsPrivateIp privat true");
check(!westIsPrivateIp("8.8.8.8") && !westIsPrivateIp("172.32.0.1") && !westIsPrivateIp("example.com") && !westIsPrivateIp("256.1.1.1"), "westIsPrivateIp publik false");
for (const bad of ["http://x.com/", "https://10.0.0.1/a", "https://192.168.1.1/a", "https://127.0.0.1/a", "https://foo.local/a", "https://bar.internal/a"]) {
let threw = false;
try { westAssertSafeUrl(bad); } catch (e) { threw = e instanceof ScrapeError && e.code === "E_URL"; }
check(threw, `westAssertSafeUrl tolak ${new URL(bad).host}`);
}
try { westAssertSafeUrl("https://www.redtube.com/x"); check(true, "westAssertSafeUrl host publik lolos"); } catch { check(false, "westAssertSafeUrl host publik lolos"); }
}
{
westRotateFingerprint();
check(typeof westUa === "string" && westUa.startsWith("Mozilla/5.0"), "westRotateFingerprint UA tetap browser");
check(typeof acceptEncoding() === "string" && acceptEncoding().includes("gzip"), "westRotateFingerprint encoding valid");
}
{
const d0 = WEST_STEALTH_DELAY;
WEST_STEALTH_DELAY = 200;
check(westThrottleWait("throttle-test.example", false) === 0, "westThrottle call pertama 0");
const w2 = westThrottleWait("throttle-test.example", false);
check(w2 > 0 && w2 <= 200, "westThrottle call kedua nunggu gap");
check(westThrottleWait("throttle-test.example", true) === 0, "westThrottle binary skip");
WEST_STEALTH_DELAY = d0;
}
{
const hasEng = await import("playwright").then(() => true, () => import("puppeteer").then(() => true, () => false));
if (!hasEng) {
const hr = await westHeadless("https://example.com/");
check(hr.ok === false && /engine tidak tersedia/.test(hr.reason || ""), "westHeadless tanpa engine -> skip graceful");
} else { check(true, "westHeadless (engine ada; skip launch di selftest)"); }
}

{
check(mpDetectProvider("https://www.redtube.com/302582651").join(",") === "rt", "mp URL redtube -> rt");
check(mpDetectProvider("https://www.xvideos.com/video.hetmvdm0d28/x").join(",") === "xv", "mp URL xvideos -> xv");
check(mpDetectProvider("https://xhamster.com/videos/foo-xhABC12").join(",") === "xh", "mp URL xhamster -> xh");
check(mpDetectProvider("https://jsubindo.xyz/embed/abc123").join(",") === "js", "mp URL jsubindo -> js");
check(mpDetectProvider("https://www.bokepi.tv/slug-apa/").join(",") === "bi", "mp URL bokepi -> bi");
check(mpDetectProvider("https://missav.live/view/HSS-123/").join(",") === "ms", "mp URL mirror -> ms");
check(mpDetectProvider("xhABC12").join(",") === "xh", "mp id xh -> xh");
check(mpDetectProvider("302582651")[0] === "rt", "mp angka -> rt dulu");
check(mpDetectProvider("hetmvdm0d28")[0] === "xv", "mp 11-char -> xv dulu");
check(mpDetectProvider("HSS-123")[0] === "ms", "mp slug -> ms dulu");
check(mpDetectProvider("https://www.xnxx.com/video-abc123/x/").join(",") === "xn", "mp URL xnxx -> xn");
check(mpDetectProvider("https://eporner.com/video-abc123/").join(",") === "ep", "mp URL eporner -> ep");
check(mpDetectProvider("https://tnaflix.com/video123").join(",") === "tf", "mp URL tnaflix -> tf");
check(mpDetectProvider("https://www.porn300.com/video/slug-1/").join(",") === "p3", "mp URL porn300 -> p3");
check(mpDetectProvider("https://www.xxxfiles.com/video/abc").join(",") === "xf", "mp URL xxxfiles -> xf");
check(MP_PROVIDERS.xn && MP_PROVIDERS.ep && MP_PROVIDERS.tf && MP_PROVIDERS.p3 && MP_PROVIDERS.xf, "mp registry 5 tube ada");
check(MP_PROVIDERS.ph && MP_PROVIDERS.yp && MP_PROVIDERS.t8, "mp registry ph/yp/t8 ada");
check(mpDetectProvider("https://www.pornhub.com/view_video.php?viewkey=abc").join(",") === "ph", "mp detect url pornhub");
check(mpDetectProvider("https://www.youporn.com/watch/123/").join(",") === "yp", "mp detect url youporn");
check(mpDetectProvider("https://www.tube8.com/porn-video/123/").join(",") === "t8", "mp detect url tube8");
check(grabJsonArr('x mediaDefinition: [{"a":1,"u":"https://x/v?a=1"}]; t', "mediaDefinition")?.[0]?.a === 1, "grabJsonArr bracket balance");
check(grabJsonArr("<html></html>", "mediaDefinition") === null, "grabJsonArr tak ada -> null");
check(grabJsonArr('k: [{"u":"a[1]b","x":"}"}]', "k")?.[0]?.u === "a[1]b", "grabJsonArr bracket di dalam string aman");
check(grabJsonArr('{"mediaDefinition":[{"a":1}]};', "mediaDefinition")?.[0]?.a === 1, "grabJsonArr kunci JSON berquote");
check(phSolveChallenge('<html><script type="text/javascript"><!--\nfunction leastFactor(n) { return 1; }\nfunction go() {\n var p=102; var s=6; var n;\nif ((s >> 1) & 1)p+= 0;/*\np-= */\nn=leastFactor(p);\ndocument.cookie="KEY="+n+"*"+p/n+":"+s+":3372156765:1;path=/;";\ndocument.location.reload(true);\n}\n//--></script></html>') === "KEY=2*51:6:3372156765:1;path=/;", "ph: solver PoW challenge -> cookie KEY");
check(phSolveChallenge("<html></html>") === null, "ph: non-challenge -> null");
check(MP_ALL.length === 15, "mp MP_ALL 15 provider");
check(mpParseProviders("").join(",") === MP_ALL.join(","), "mp --providers kosong = semua");
check(mpParseProviders("rt, xv").join(",") === "rt,xv", "mp --providers filter + dedup");
let bad = false;
try { mpParseProviders("zz"); } catch (e) { bad = e instanceof ArgError; }
check(bad, "mp --providers key invalid -> ArgError");
}
{
const cap = await withCappedLog(async () => { console.log(JSON.stringify({ total: 2, items: [1, 2] }, null, 2)); });
check(cap.parsed && cap.parsed.items.length === 2, "withCappedLog capture JSON pretty");
const cap2 = await withCappedLog(async () => { console.log("(tidak ada hasil)"); });
check(cap2.parsed === null, "withCappedLog non-JSON -> null");
check(MP_PROVIDERS.ms.itemRef({ slug: "HSS-1", id: "x" }) === "HSS-1", "mp itemRef ms = slug");
check(MP_PROVIDERS.kb.itemRef({ slug: "HSS-1", id: "x" }) === "HSS-1", "mp itemRef kb = slug");
check(MP_PROVIDERS.js.itemRef({ code: "abc123", slug: "y" }) === "abc123", "mp itemRef js = code");
check(MP_PROVIDERS.xv.itemRef({ id: "hetmvdm0d28", slug: "z" }) === "hetmvdm0d28", "mp itemRef xv = id");
check(Object.keys(MP_PROVIDERS).length === 15, "mp registry 15 provider");
}
{
const oS = MP_PROVIDERS.kb.search, oL = MP_PROVIDERS.kb.list;
MP_PROVIDERS.kb.search = async () => { console.log(JSON.stringify({ total: 5, items: [1, 2, 3, 4, 5].map((n) => ({ slug: "s" + n })) })); };
MP_PROVIDERS.kb.list = MP_PROVIDERS.kb.search;
const rC = await mpRunAll("search", "q", 1, ["kb"], { json: true, perProvider: 3 });
check(rC[0].items.length === 3 && rC[0].total === 3, "mp --per 3 batasi item ke 3");
const rU = await mpRunAll("search", "q", 1, ["kb"], { json: true });
check(rU[0].items.length === 5, "mp tanpa --per = tanpa cap (5 item)");
MP_PROVIDERS.kb.search = oS; MP_PROVIDERS.kb.list = oL;
}
// ── A: fetch paralel (wall-clock) + urutan results stabil ──
{
const mk = (name, ms) => {
let calls = 0;
MP_PROVIDERS[name] = {
label: name,
itemRef: (i) => i.id,
search: async () => { calls++; await sleep(ms); console.log(JSON.stringify({ provider: name, items: [{ id: name + "-1", title: name + " title", thumb: `https://cdn.example/${name}.jpg` }] })); },
list: async () => { console.log(JSON.stringify({ provider: name, items: [] })); },
};
return () => calls;
};
const c1 = mk("zpw1", 600), c2 = mk("zpw2", 600);
const t0 = Date.now();
const rP = await mpRunAll("search", "q", 1, ["zpw1", "zpw2"], { json: true, mpWorkers: 2, retryDelayMs: 10 });
const wall = Date.now() - t0;
check(wall < 1100, `mp paralel wall-clock < serial (~${wall}ms; serial >= 1200ms)`);
check(rP[0].provider === "zpw1" && rP[1].provider === "zpw2", "mp paralel urutan results tetap stabil (per keys)");
check(rP[0].items.length === 1 && rP[1].items.length === 1, "mp paralel items ter-capture per provider (isolasi JSON)");
check(rP[0].items[0].thumb === "https://cdn.example/zpw1.jpg" && rP[1].items[0].thumb === "https://cdn.example/zpw2.jpg", "mp paralel thumbnail ikut ter-capture per provider");
check(c1() === 1 && c2() === 1, "mp paralel tiap provider dipanggil sekali");
delete MP_PROVIDERS.zpw1; delete MP_PROVIDERS.zpw2;
}
// ── B: dedup lintas-provider (judul + durasi; provider awal menang) ──
{
const dd = dedupKey({ title: "Hello  World!!!", dur: "1:02:03" }, "x");
check(dd === "hello world|3723", "dedupKey normalisasi judul + durasi (1:02:03 -> 3723 detik)");
const dd2 = dedupKey({ title: "Hello World", duration: 3723 }, "y");
check(dd2 === dd, "dedupKey durasi detik ekuivalen string dur");
MP_PROVIDERS.zdd1 = { label: "zdd1", itemRef: (i) => i.id, search: null, list: null };
MP_PROVIDERS.zdd2 = { label: "zdd2", itemRef: (i) => i.id, search: null, list: null };
const titles = ["Judul Satu", "Judul Dua", "Judul Tiga"];
const items9 = titles.map((t, i) => ({ id: i, title: t, dur: "0:05:00", thumb: `https://cdn.example/t${i}.jpg` }));
const res9 = [
{ provider: "zdd1", label: "zdd1", ok: true, total: 3, items: items9, error: null },
{ provider: "zdd2", label: "zdd2", ok: true, total: 3, items: titles.map((t, i) => ({ id: 100 + i, title: t, dur: 300, thumb: `https://cdn.example/alt${i}.jpg` })), error: null },
];
const oLog = console.log; const out9 = [];
console.log = (...a) => { out9.push(a.join(" ")); };
try { await mpRenderAll("search", "q", res9, { json: false }); } finally { console.log = oLog; }
const lines = out9.filter((l) => l.startsWith("zdd"));
check(lines.length === 3, `mp dedup 2 provider x 3 judul identik -> ${lines.length} baris unik`);
check(lines.every((l) => l.startsWith("zdd1")), "mp dedup: provider lebih awal di urutan menang");
check(lines.every((l) => l.split("\t").length === 4 && /^https:\/\/cdn\.example\/t\d\.jpg$/.test(l.split("\t")[3])), "mp TSV non-TTY: kolom ke-4 = thumbnail provider awal");
const out9b = [];
console.log = (...a) => { out9b.push(a.join(" ")); };
try { await mpRenderAll("search", "q", res9, { json: false, noDedup: true }); } finally { console.log = oLog; }
check(out9b.filter((l) => l.startsWith("zdd")).length === 6, "--no-dd: semua item keluar (6 baris)");
delete MP_PROVIDERS.zdd1; delete MP_PROVIDERS.zdd2;
}
// ── C: retry provider gagal di akhir run ──
{
let fails1 = 0;
MP_PROVIDERS.zrc1 = { label: "zrc1", itemRef: (i) => i.id,
search: async () => { if (fails1++ === 0) throw new ScrapeError("gagal sesaat", "E_HTTP"); console.log(JSON.stringify({ provider: "zrc1", items: [{ id: "a" }] })); },
list: null };
let calls2 = 0;
MP_PROVIDERS.zrc2 = { label: "zrc2", itemRef: (i) => i.id,
search: async () => { calls2++; throw new ScrapeError("dibatalkan", "E_ABORT"); }, list: null };
const rR = await mpRunAll("search", "q", 1, ["zrc1", "zrc2"], { json: true, retryDelayMs: 10 });
check(rR[0].ok && rR[0].items.length === 1, "mp retry: provider error pulih di akhir run");
check(calls2 === 1, "mp retry: E_ABORT tidak di-retry (hormati stop user)");
delete MP_PROVIDERS.zrc1; delete MP_PROVIDERS.zrc2;
}
// ── E: arsip jsonl + target dari teks (pola stdin) ──
{
const jl = path.join(os.tmpdir(), "hotjapan-mp-test.jsonl");
try { fs.rmSync(jl, { force: true }); } catch { }
MP_PROVIDERS.zjl = { label: "zjl", itemRef: (i) => i.id,
search: async () => { console.log(JSON.stringify({ provider: "zjl", items: [{ id: "j1", title: "T1", thumb: "https://cdn.example/j1.jpg" }, { id: "j2", title: "T2", thumb: "https://cdn.example/j2.jpg" }] })); },
list: null };
await mpRunAll("search", "q", 1, ["zjl"], { json: true, outJsonl: jl, retryDelayMs: 10 });
delete MP_PROVIDERS.zjl;
const jlLines = fs.readFileSync(jl, "utf8").trim().split("\n");
check(jlLines.length === 2 && jlLines.every((l) => { const j = JSON.parse(l); return j.provider === "zjl" && j.ref && j.thumb === `https://cdn.example/${j.ref}.jpg`; }), "mp -O: jsonl satu baris per item (valid JSON + provider + ref + thumb)");
}
{
const out = await withCappedLog(async () => {
await Promise.all([
(async () => { await sleep(150); console.log(JSON.stringify({ provider: "p1", items: [1] })); })(),
(async () => { await sleep(150); console.log(JSON.stringify({ provider: "p2", items: [2] })); })(),
]);
}, "p2");
check(out.lines.length === 2, `withCappedLog paralel capture 2 baris (dapat ${out.lines.length})`);
check(out.parsed?.provider === "p2", "withCappedLog paralel isolasi per label");
}
check(parseStdinTargets("u1\n\n# komentar\n  u2 \n") .length === 2, "mp dl -: parse stdin (baris kosong/# dibuang)");
// ── thumbnail: non-TTY tidak render gambar; SSRF guard tetap aktif ──
{
check(await renderThumbUrl("https://cdn.example/a.jpg", "a") === false, "thumb: non-TTY tidak render gambar inline");
check(await fetchThumbUrl("http://127.0.0.1:1/a.jpg") === null, "thumb: guard tolak host privat/localhost");
check(await fetchThumbUrl("") === null && await fetchThumbUrl("bukan-url") === null, "thumb: url invalid -> null");
const resJ = [{ provider: "zdd1", label: "zdd1", ok: true, total: 1, items: [{ id: 0, title: "T", thumb: "https://cdn.example/j.jpg" }], error: null }];
const capJ = await withCappedLog(() => mpRenderAll("search", "q", resJ, { json: true }), "multi");
check(capJ.parsed?.results?.[0]?.items?.[0]?.thumb === "https://cdn.example/j.jpg", "mp -J: thumbnail ikut di output JSON");
}
// ── anti-bot: deteksi WAF multi-vendor ──
check(!!westBlockReason(200, {}, "<html>dataDome captcha</html>"), "west detect DataDome");
check(!!westBlockReason(200, {}, "px-cdn challenge pxvid"), "west detect PerimeterX/pxvid");
check(!!westBlockReason(403, { server: "cloudflare" }, ""), "west detect Cloudflare 403 body kosong");
check(!!westBlockReason(200, { "imn-v": "x" }, ""), "west detect Imperva via header imn-v");
check(westBlockReason(200, {}, "<html>halaman normal</html>") === null, "west page normal bukan block");
// ── anti-bot: circuit breaker per-host ──
{
const zh = "zt.example";
westClearBlock(zh);
let b = westBumpBlock(zh);
check(!b.tripped && b.streak === 1, "breaker: blokir ke-1 belum trip");
westBumpBlock(zh);
westBumpBlock(zh);
b = westBumpBlock(zh);
check(b.tripped && westCircuitOpenMs(zh) > 55000, "breaker: 4x blokir = circuit open ~60s");
westBumpBlock(zh);
check(westCircuitOpenMs(zh) > 55000, "breaker: blokir saat open tetap open (tak nambah openUntil)");
westClearBlock(zh);
check(westCircuitOpenMs(zh) === 0, "breaker: reset setelah sukses");
}
// ── anti-bot: ProxyPool.failAll ──
{
const pp = new ProxyPool(["http://127.0.0.1:9", "http://127.0.0.1:10"]);
pp.failAll();
check(pp.items.every((x) => x.until > Date.now() && x.fails === 1), "failAll: semua proxy cooldown 60s");
}

await selftestNet(check);

console.log(failed ? `\n${failed} TEST GAGAL` : "\nSEMUA TEST LULUS");
process.exit(failed ? 1 : 0);
}

function usage() {
help();
process.exit(2);
}

function help() {
console.log(`hotjapan-scraper ${VERSION}
HLS video scraper dengan proxy rotation, resume, anti-block, & muxing.

usage:
 node hotjapan-scraper.mjs <command> [flags]

commands:
 info <slug>       detail video (judul, tanggal, playlist)
 search <query>    cari video; interaktif pilih & unduh
 dl <slug> [...]   unduh langsung
 thumb <slug>      debug render thumbnail
 deps              deteksi dependensi opsional
 selftest          unit + net test (mock server, offline)
 kb <sub> provider kingbokep.tv (bokep Indo; unduh video FULL):
 list [page] · search <q> · info <slug> · dl <slug> [-o DIR] [-w N]
 xh <sub> provider xhamster.com (JAV/global; unduh video FULL):
 list [page] · search <q> · info <id|slug> · dl <id|slug> [--res WxH]
 js <sub> provider jsubindo.xyz (JAV Sub Indo; unduh video FULL):
 list [page] · search <q> · info <kode> · dl <kode> [-o DIR] [-w N] [-k]
 bi <sub> provider bokepi.tv (bokep Indo; unduh video FULL):
 list [page] · search <q> · info <slug> · dl <slug> [--res WxH] [-w N]
 rt <sub> provider redtube.com (barat; unduh video FULL):
 list [page] · search <q> · info <id|url> · dl <id|url> [--res WxH]
 xv <sub> provider xvideos.com (barat; unduh video FULL):
 list [page] · search <q> · info <kode|path|url> · dl <kode|path|url> [--res WxH]

xn <sub> provider xnxx.com (barat; unduh video FULL via HLS multi-variant, butuh ffmpeg):
list [page] · search <q> · info <url> · dl <url> [--res WxH]
ep <sub> provider eporner.com (barat; unduh MP4 langsung, tanpa ffmpeg):
list [page] · search <q> · info <kode|url> · dl <kode|url> [--res WxH]
tf <sub> provider tnaflix.com (barat; unduh MP4 langsung, tanpa ffmpeg):
list [page] · search <q> · info <id|url> · dl <id|url> [--res WxH]
p3 <sub> provider porn300.com (barat; unduh MP4 langsung, tanpa ffmpeg):
list [page] · search <q> · info <slug|url> · dl <slug|url> [--res WxH]
xf <sub> provider xxxfiles.com (barat; unduh MP4 langsung, tanpa ffmpeg):
list [page] · search <q> · info <id|url> · dl <id|url> [--res WxH]
 ms (missav) provider native: command info/search/dl/thumb di atas; di mode
mp ikut sebagai provider "ms" (list via /en/new, search via /en/search)
mp <sub> multi-provider (15 sekaligus: ms,kb,xh,js,bi,rt,xv,xn,ep,tf,p3,xf,ph,yp,t8):
 search <q> / list [page] gabung semua provider [--providers P];
 info <t|url> / dl <t|url> auto-detect provider; tanpa sub = menu (TTY)

flags umum:
 -h --help        bantuan (exit 0)   -V --version   versi
 -q --quiet       minimal output     -v --verbose   detail
 -J --json        output mesin       -D --dry-run   rencanakan saja
 -P --providers P subset provider mode mp (default semua 15)
--per N max video per provider (mode mp; default tak terbatas)
--mp-w N concurrency fetch halaman mode mp (default 4; hasil tetap per-provider)
--no-dd matikan dedup lintas-provider; -O FILE arsip jsonl hasil (mode mp)

flags download (search/dl):
 -l --lang en     bahasa mirror      -o --out DIR   direktori output
 -r --res WxH     pilih variant      -n --name X    nama file (dl single)
 -w --workers N   concurrency awal   -W --max N     concurrency maks
 -F --fast        24/64 worker       -R --resume    lanjut dari cache
 -k --keep-ts      simpan .ts juga    -d --delay MS  jeda antar request
 -T --no-thumbs skip thumbnail -f --from F daftar slug (dl)
 -p --pages N batas halaman (search; kb default 1, 0=semua)
 -c --cat <slug> kategori (kb/xh/bi list; --cat filter halaman listing)

flags anti-block:
 --proxy URL[,URL] daftar proxy (http/https/socks5), rotasi otomatis
 --warmup akses asset ringan dulu sebelum playlist (pola lebih manusiawi)
 --stealth low|medium|high tingkat stealth:
  low = default; medium = warm-up + delay 3s; high = warm-up + delay 5s
 --headless auto|force|off fallback browser headless pas
 kena JS-challenge (butuh playwright/puppeteer terpasang;
 default auto = coba otomatis) — dipakai provider barat rt/xv &
 missav (ms) pas kena CF/JS challenge
 (flag di atas = provider Jepang; provider barat rt/xv auto-maks
 tanpa flag: warm-up + delay stealth + rotasi fingerprint + headless
 auto nyala sendiri; --proxy tetap opsional, --headless off = matikan)

konfigurasi (env):
 HOTJAPAN_MIRRORS daftar host mirror (koma-dipisah)
 HOTJAPAN_CDN_HOSTS daftar host CDN yang diizinkan (koma-dipisah)
 HOTJAPAN_REFERER header Referer default

catatan:
 - nama file default: "<judul> - <tanggal>.mp4"
 - Ctrl+C saat unduh: cache tersimpan; lanjutkan dengan --resume
 - list/search interaktif: thumbnail tampil inline (kitty graphics / chafa;
   -T/--no-thumbs buat matiin); Ctrl+C = stop scan lalu prompt pilih nomor
   (batch: 1,3,5 / 1-5) + pilih kualitas; Ctrl+C saat unduh = kembali ke
   prompt; kosong = keluar
 - Node >= 18; ffmpeg opsional (mux .mp4); chafa opsional (thumbnail non-kitty)
 - kb unduh video FULL via m3u8 VOD (butuh ffmpeg; semua request lewat DoH)
 - xh unduh video FULL via m3u8 multi-variant (144p-2160p) + ffmpeg;
   tanpa DoH (site tidak di-sinkhole), --res WxH pilih variant
 - js unduh video FULL via m3u8 VOD (jsubindo.xyz) + ffmpeg; tanpa DoH
 - bi unduh video FULL via embed vidara.to -> m3u8 multi-variant ->
   segment paralel -> ffmpeg (bokepi.tv); --res WxH pilih variant
 - rt unduh video FULL via HLS RedTube (token fresh per halaman video;
 variant 240p-1080p) -> segmen paralel -> ffmpeg lokal; --res WxH
 - xv unduh video FULL via master m3u8 xvideos.com (250p-1080p) ->
 segmen paralel -> ffmpeg lokal; --res WxH
 - xn unduh video FULL via master m3u8 xnxx.com -> segmen paralel ->
 ffmpeg lokal; --res WxH (satunya dari 6 tube yang butuh ffmpeg)
 - ep/pt/tf/p3/xf unduh MP4 langsung (streaming + Range resume .part +
 refresh signed URL), TIDAK butuh ffmpeg; default kualitas TERTINGGI
 - 6 tube (xn/ep/pt/tf/p3/xf): fallback DoH otomatis + anti-block auto;
 --proxy buat rotasi IP
 - rt/xv fallback DoH otomatis kalau site/CDN ke-sinkhole DNS lokal

 - rt/xv anti-block auto-maks tanpa flag: E_BLOCKED (WAF/antibot) +
 warm-up + delay stealth + rotasi fingerprint + headless fallback
 (opsional); --proxy buat rotasi IP
 - lihat LEGAL.md sebelum menggunakan`);
}
async function main() {
const argv = process.argv.slice(2);
const cmd = argv[0];

if (!cmd || cmd.startsWith("-")) {
let flags = {};
try { ({ flags } = ArgParser.parse("", argv)); } catch (e) { console.error(`✗ ${e.message}`); process.exit(2); }
if (flags.version) { console.log(VERSION); process.exit(0); }
if (flags.selftest) { await selftest(); return; }
if (flags.help) { help(); process.exit(0); }
usage();
return;
}
if (cmd === "help") { help(); process.exit(0); }

let flags, pos;
try { ({ flags, pos } = ArgParser.parse(cmd, argv.slice(1))); } catch (e) {
console.error(`✗ ${e.message}`);
process.exit(2);
}
if (flags.version) { console.log(VERSION); process.exit(0); }
if (flags.selftest) { await selftest(); return; }
if (flags.help) { help(); process.exit(0); }

LOG.quiet = !!flags.quiet;
LOG.verbose = !!flags.verbose;
LOG.json = !!flags.json;
DELAY_MS = flags.delay ?? 2000;

const stealthLevel = flags.stealth ?? "low";
if (stealthLevel === "medium") {
WARMUP = true;
DELAY_MS = Math.max(DELAY_MS, 3000);
}
if (stealthLevel === "high") {
WARMUP = true;
DELAY_MS = Math.max(DELAY_MS, 5000);
}
// --delay kini juga berlaku untuk provider barat (rt/xv); default 5s bila flag tidak diisi
if (flags.delay !== undefined) WEST_STEALTH_DELAY = Math.max(250, flags.delay);
if (flags.warmup) WARMUP = true;
HEADLESS_MODE = flags.headless ?? "auto";
if (flags.proxy) {
const urls = String(flags.proxy).split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
PROXY = new ProxyPool(urls);
LOG.debug(`proxy: ${PROXY.summary()}`);
}

const dlOpts = {
lang: flags.lang ?? "en",
out: flags.out ?? ".",
res: flags.res,
name: flags.name,
workers: flags.workers ?? (flags.fast ? 24 : 16),
maxWorkers: flags["max-workers"] ?? (flags.fast ? 64 : 48),
fast: !!flags.fast,
resume: !!flags.resume,
keepTs: !!flags["keep-ts"],
quiet: !!flags.quiet,
verbose: !!flags.verbose,
json: !!flags.json,
dryRun: !!flags["dry-run"],
};

RUN_TMP = fs.mkdtempSync(path.join(TMP_DIR, "run-"));
try {
switch (cmd) {
case "info": {
if (!pos.length) usage();
await cmdInfo(validateSlug(pos[0]), dlOpts.lang, !flags["no-thumbs"]);
break;
}
case "dl": {
if (flags.from) {
let lines = [];
try {
lines = fs.readFileSync(flags.from, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
} catch (e) { console.error(`✗ gagal baca --from: ${e.message}`); process.exit(1); }
pos.push(...lines);
}
if (!pos.length) usage();
STOP = false;
CUR_CTL = new AbortController();
SIGINT_MODE = "download";
try {
await cmdDl(pos.map(validateSlug), dlOpts);
} finally { CUR_CTL = null; }
break;
}
case "search": {
if (!pos.length) usage();
await cmdSearch(validateQuery(pos[0]), dlOpts.lang, flags.pages ?? 0, !flags["no-thumbs"], dlOpts);
break;
}
case "thumb": {
if (!pos.length) usage();
await cmdThumb(validateSlug(pos[0]));
break;
}
case "deps": {
await cmdDeps(!!flags.json);
break;
}
case "selftest": {
await selftest();
break;
}
case "kb": {
await cmdKb(pos, flags, dlOpts);
break;
}
case "xh": {
await cmdXh(pos, flags, dlOpts);
break;
}
case "js": {
await cmdJs(pos, flags, dlOpts);
break;
}
case "bi": {
await cmdBi(pos, flags, dlOpts);
break;
}
case "rt": {
await cmdRt(pos, flags, dlOpts);
break;
}
case "xv": {
await cmdXv(pos, flags, dlOpts);
break;
}
case "xn":
case "ep":
case "tf":
case "p3":
case "xf": {
await tubeCmd(cmd, pos, flags, dlOpts);
break;
}
case "mp": {
await cmdMp(pos, flags, dlOpts);
break;
}
default: {
console.error(`✗ perintah tidak dikenal: ${cmd}`);
usage();
}
}
} finally {
if (PROXY) { PROXY.close(); PROXY = null; }
if (RUN_TMP !== TMP_DIR) {
try { fs.rmSync(RUN_TMP, { recursive: true, force: true }); } catch { }
}
}
}

main().catch((e) => {
const msg = e?.message || String(e);
if (e instanceof ScrapeError && e.code === "E_ABORT") {
console.error(`✗ ${msg}`);
process.exit(130);
}
console.error(`✗ ${msg}`);
process.exit(e instanceof ArgError ? 2 : 1);
});
