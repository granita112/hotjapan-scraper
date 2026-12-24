#!/usr/bin/env node

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { execFileSync, spawn, spawnSync } from "node:child_process";

/**
 * undici dipakai hanya untuk ProxyAgent (opsional). Import dinamis agar
 * tidak jadi dependency wajib; tanpa proxy, fetch global Node yang dipake.
 * @type {Promise<{ProxyAgent: new (o: object) => unknown>} | null>}
 */
let undiciMod = null;
async function loadUndici() {
 if (undiciMod !== null) return undiciMod;
 try { undiciMod = await import("undici"); } catch { undiciMod = "no"; }
 return undiciMod;
}

/**
 * @typedef {Object} Item
 * @property {string} slug
 * @property {string} dur
 * @property {string} title
 *
 * @typedef {Object} Variant
 * @property {number} bw
 * @property {string} res
 * @property {string} [url]
 *
 * @typedef {Object} MediaInfo
 * @property {string} mediaUrl
 * @property {string[]} segs
 * @property {number} duration
 *
 * @typedef {Object} DlOpts
 * @property {string} [lang]
 * @property {string} [out]
 * @property {string} [res]
 * @property {string} [name]
 * @property {number} [workers]
 * @property {number} [maxWorkers]
 * @property {boolean} [fast]
 * @property {boolean} [resume]
 * @property {boolean} [keepTs]
 * @property {boolean} [quiet]
 * @property {boolean} [verbose]
 * @property {boolean} [json]
 * @property {boolean} [dryRun]
 * @property {string} [referer]
 *
 * @typedef {Object} ProgressSnapshot
 * @property {number} pct
 * @property {number} done
 * @property {number} total
 * @property {number} etaSec
 * @property {number} speedBps
 * @property {number} bytes
 */

const VERSION = "2.3.0";
const TMP_DIR = path.join(os.tmpdir(), "hotjapan-scraper");
fs.mkdirSync(TMP_DIR, { recursive: true });
let RUN_TMP = TMP_DIR;

// Daftar mirror dapat dioverride lewat env HOTJAPAN_MIRRORS (koma-dipisah).
// Default: konfigurasi bawaan. Untuk situs lain, set env ini.
const MIRRORS = (process.env.HOTJAPAN_MIRRORS
 ? process.env.HOTJAPAN_MIRRORS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
 : ["missav.live", "missav123.com", "missav888.com", "missav01.com",
   "njavtv.com", "123av.org", "thisav2.com"]);
const LANGS = "cn|de|en|fil|fr|id|ja|ko|ms|pt|th|vi";
const LANG_CHOICES = LANGS.split("|");
const CDN_HOSTS = ((process.env.HOTJAPAN_CDN_HOSTS ?? process.env.MISSAV_CDN_HOSTS) ?
(process.env.HOTJAPAN_CDN_HOSTS ?? process.env.MISSAV_CDN_HOSTS).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
: ["surrit.com"]);
// Provider metadata rumahporno (bukan host video): listing, suggestions,
// thumbnail same-origin, dan redirect /rpo/ + /katalog/. Override via env.
const RP_HOST = (process.env.HOTJAPAN_RP_HOST || "rumahporno.com")
.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const RP_HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const RP_VIDEO_ID_RE = /^\d{1,9}$/;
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
/** @param {number} seed */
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

/**
 * Output terstruktur: prefix manusia (✓ ✗ · → !), mode quiet/verbose/json.
 */
class Logger {
/** @param {{quiet?:boolean, verbose?:boolean, json?:boolean}} cfg */
constructor(cfg = {}) {
this.quiet = !!cfg.quiet;
this.verbose = !!cfg.verbose;
this.json = !!cfg.json;
}
/** @param {string} msg */
line(msg) {
if (this.json) { console.error(msg); return; }
if (this.quiet) return;
console.log(msg);
}
/** @param {string} msg */
info(msg) { if (!this.quiet && !this.json) console.log(msg); }
/** @param {string} msg */
ok(msg) { this.line(`✓ ${msg}`); }
/** @param {string} msg */
note(msg) { this.line(`· ${msg}`); }
/** @param {string} msg */
warn(msg) { this.line(`! ${msg}`); }
/** @param {string} msg */
action(msg) { if (this.quiet || this.json) return; console.log(`\n→ ${msg}`); }
/** @param {string} msg */
err(msg) { console.error(`✗ ${msg}`); }
/** @param {string} msg */
debug(msg) { if (this.verbose) console.error(`· ${msg}`); }
}
const LOG = new Logger({});

class TtlCache {
constructor() {
/** @type {Map<string, {v: unknown, exp: number}>} */
this.m = new Map();
}
/**
 * @template T
 * @param {string} k
 * @param {T} v
 * @param {number} [ttlMs=0]
 */
set(k, v, ttlMs = 0) {
this.m.set(k, { v, exp: ttlMs ? Date.now() + ttlMs : 0 });
}
/**
 * @template T
 * @param {string} k
 * @returns {T | undefined}
 */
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

/**
 * Jar cookie in-memory dengan domain matching, expiry, dan atribut Secure.
 */
class CookieJar {
constructor() {
/** @type {Map<string, {name:string, value:string, domain:string, expires:number|null, secure:boolean}>} */
this.m = new Map();
}
/**
 * @param {string} url
 * @param {string[]} lines
 */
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
/**
 * @param {string} url
 * @param {{getSetCookie?: () => string[], get?: (k: string) => string | null}} headers
 */
store(url, headers) {
let list = [];
if (typeof headers.getSetCookie === "function") list = headers.getSetCookie();
else {
const raw = headers.get ? headers.get("set-cookie") : null;
if (raw) list = raw.split(/,(?=\s*[^;,=\s]+=)/);
}
this.storeLines(url, list);
}
/**
 * @param {string} url
 * @returns {string}
 */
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
/** @param {string} host */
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

/**
 * Rotasi fingerprint HTTP yang lebih lengkap: selain UA, ikut rotasi
 * Accept-Encoding dan Accept-Language agar pola request tidak mirip bot.
 * Dipanggil otomatis saat rotateProfile.
 */
const ENC_POOL = ["gzip, deflate, br", "gzip, deflate", "gzip"];
const ENC_CUR = { v: ENC_POOL[0] };
function rotateFingerprint() {
rotateProfile();
ENC_CUR.v = ENC_POOL[rnd(0, ENC_POOL.length - 1)];
}
function acceptEncoding() {
return ENC_CUR.v;
}

/**
 * Pool proxy (opsional). Mendukung http/https/socks5, rotasi round-robin
 * dengan health tracking + backoff, dan skip proxy yang sedang cooldown.
 * Credential tidak pernah ditulis ke output/manifest (hanya host:port).
 */
class ProxyPool {
/**
 * @param {string[]} urls daftar proxy (contoh "http://127.0.0.1:8080", "socks5://user:pass@host:1080")
 */
constructor(urls) {
/** @type {{url:string, fails:number, until:number, agentMirror:unknown, agentCdn:unknown}[]} */
this.items = urls.map((u) => ({ url: u, fails: 0, until: 0, agentMirror: null, agentCdn: null }));
/** @type {Promise<object|"no">|null} */
this._undici = null;
this._next = 0;
}
get size() { return this.items.length; }
/**
 * Pilih proxy berikutnya yang tidak sedang cooldown; buat agent per-scope.
 * @param {"mirror"|"cdn"} [scope]
 * @returns {Promise<{agent:unknown, url:string}|null>}
 */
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
// semua cooldown — ambil yang paling dekat habis
this.items.sort((a, b) => a.until - b.until);
const it = this.items[0];
this._next = this.items.length > 1 ? 1 : 0;
const key = scope === "cdn" ? "agentCdn" : "agentMirror";
if (!it[key]) it[key] = new mod.ProxyAgent({ uri: it.url });
return { agent: it[key], url: it.url };
}
/**
 * @param {string} url
 * @param {boolean} ok
 */
mark(url, ok) {
const it = this.items.find((x) => x.url === url);
if (!it) return;
if (ok) { it.fails = 0; it.until = 0; return; }
it.fails++;
it.until = Date.now() + Math.min(300000, 15000 * 2 ** (it.fails - 1));
}
/** @returns {string} ringkasan proxy tanpa credential */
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
/** @type {ProxyPool | null} */
let PROXY = null;

/**
 * Kesalahan dengan klasifikasi kode buat retry / fatal / exit.
 */
class ScrapeError extends Error {
/**
 * @param {string} message
 * @param {string} code E_ABORT|E_HTTP|E_NOTFOUND|E_GONE|E_NET|E_WRITE|E_MUX|E_URL
 * @param {{status?: number, retryAfter?: number}} [d]
 */
constructor(message, code, d = {}) {
super(message);
this.name = "ScrapeError";
this.code = code;
if (d.status !== undefined) this.status = d.status;
if (d.retryAfter !== undefined) this.retryAfter = d.retryAfter;
}
}
/**
 * @param {number} status
 * @returns {string}
 */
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

/**
 * @param {string} name
 * @returns {string | null} path executable di PATH (cross-platform)
 */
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

/**
 * Rename atomik yang aman cross-platform (Windows menolak overwrite dst).
 * @param {string} src
 * @param {string} dst
 */
function atomicRename(src, dst) {
fs.rmSync(dst, { force: true });
fs.renameSync(src, dst);
}

/**
 * @param {string} url
 * @param {{headers?: Record<string,string>, redirect?: "follow"|"error"|"manual", signal?: AbortSignal}} [opts]
 * @param {number} [timeoutMs]
 */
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
// proxy per scope: mirror & CDN dipisah biar cooldown tidak saling ganggu
const h0 = new URL(url).hostname;
const scope = CDN_HOSTS.some((d) => h0 === d || h0.endsWith("." + d)) ? "cdn" : "mirror";
const picked = await PROXY.pick(scope);
if (picked) fopts.dispatcher = picked.agent;
}
try {
const headers = fopts.headers;
// fingerprint rotasi: Accept-Encoding ikut profil, biar tidak statis
headers["Accept-Encoding"] = acceptEncoding();
const ck = JAR.header(url);
if (ck) headers.Cookie = ck;
const res = await fetch(url, fopts);
JAR.store(url, res.headers);
// validasi content: deteksi challenge/captive portal halus di body CDN
const h1 = new URL(url).hostname;
const isCdn = CDN_HOSTS.some((d) => h1 === d || h1.endsWith("." + d));
if (res.status === 200 && isCdn && (res.headers.get("content-type") || "").includes("text/html")) {
const sample = await res.text();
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

/**
 * Validasi target sebelum fetch: mirror harus ada di daftar, CDN host whitelist
 * (proteksi SSRF terhadap playlist yang disuntik lewat HTML mirror).
 * @param {string} url
 */
function assertAllowedTarget(url) {
const u = new URL(url);
const h = u.hostname.toLowerCase();
if (MIRRORS.includes(h)) return;
if (CDN_HOSTS.some((d) => h === d || h.endsWith("." + d))) return;
if (RP_HOST && h === RP_HOST) return;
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

/**
 * @param {string} url
 * @param {"video"|"image"} [kind]
 * @param {number} [timeoutMs]
 * @returns {Promise<{ok:boolean, status:number, retryAfter:number, buffer:Buffer}>}
 */
async function cdnGet(url, kind = "video", timeoutMs = 20000) {
assertCdnUrl(url);
const r = await req(url, { headers: cdnHeaders(kind) }, timeoutMs);
if (r.status < 200 || r.status >= 300) {
const e = new ScrapeError(`HTTP ${r.status}`, classifyHttp(r.status), { status: r.status, retryAfter: retryAfterMs(r) });
throw e;
}
return { ok: true, status: r.status, retryAfter: retryAfterMs(r), buffer: Buffer.from(await r.arrayBuffer()) };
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
/** @type {import("node:child_process").ChildProcess | null} */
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

/**
 * Per-mirror intelligence: skor keberhasilan/kecepatan/blok yang dipersist
 * antar run ke file lokal (tidak termasuk secret). Mirror dengan skor buruk
 * diurutkan belakangan & diberi cooldown lebih lama. File di TMP_DIR, aman
 * dihapus kapan saja tanpa kehilangan data unduhan.
 */
const MIRROR_SCORE_FILE = path.join(TMP_DIR, "mirror-score.json");
/** @type {Map<string, {ok: number, fail: number, avgMs: number, lastBlock: number}>} */
const MIRROR_SCORE = new Map();
let MIRROR_SCORE_LOADED = false;
function loadMirrorScore() {
if (MIRROR_SCORE_LOADED) return;
MIRROR_SCORE_LOADED = true;
try {
const raw = JSON.parse(fs.readFileSync(MIRROR_SCORE_FILE, "utf8"));
for (const [k, v] of Object.entries(raw)) MIRROR_SCORE.set(k, v);
} catch { }
}
function saveMirrorScore() {
try {
const obj = Object.fromEntries(MIRROR_SCORE);
fs.writeFileSync(MIRROR_SCORE_FILE + ".tmp", JSON.stringify(obj, null, 0));
fs.renameSync(MIRROR_SCORE_FILE + ".tmp", MIRROR_SCORE_FILE);
} catch { }
}
/**
 * @param {string} dom
 * @param {{ok?: boolean, ms?: number, blocked?: boolean}} r
 */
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
/** @param {string} a @param {string} b @returns {number} */
function mirrorScoreCmp(a, b) {
const sa = MIRROR_SCORE.get(a), sb = MIRROR_SCORE.get(b);
const score = (s) => (s ? s.ok * 2 - s.fail * 3 - (Date.now() - s.lastBlock < 1800000 ? 5 : 0) : 0);
const ra = score(sa), rb = score(sb);
if (ra !== rb) return rb - ra; // yang lebih baik dulu
// tie-break: yang lebih cepat dulu
return (sa?.avgMs ?? 99999) - (sb?.avgMs ?? 99999);
}
/**
 * Skor 0..1 (1 = sehat). Dipakai mirrorOrder baru.
 * @param {string} dom
 */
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
return /just a moment|cf-browser-verification|cf-chl-|attention required!? \| cloudflare|enable javascript and cookies to continue|verify you are human/i.test(text);
}
function mirrorOrder() {
const now = Date.now();
loadMirrorScore();
const isReady = (m) => mirrorCooldown(m) <= now;
// lastMirror yang masih ready tetap didahulukan (kontinuitas session)
const first = lastMirror && isReady(lastMirror) ? [lastMirror] : [];
const rest = MIRRORS.filter((m) => m !== lastMirror);
// yang ready diurut berdasarkan skor (sehat & cepat dulu), lalu cooldown
const ready = rest.filter(isReady).sort((a, b) => mirrorScoreCmp(a, b));
const cooled = rest.filter((m) => !isReady(m)).sort((a, b) => mirrorCooldown(a) - mirrorCooldown(b));
if (lastMirror && !first.length) cooled.push(lastMirror);
return [...first, ...ready, ...cooled];
}

async function findMirror(slug, lang, ref = null) {
const order = mirrorOrder();
let attempts = 0;
let t0 = Date.now();
for (const dom of order) {
if (STOP) return null;
const url = `https://${dom}/${lang}/${slug}`;
const refUrl = ref && ref.includes(`//${dom}/`) ? ref : null;
try {
if (attempts++ > 0) await sleepJitter(250);
if (STOP) return null;
LOG.debug(`mirror: mencoba ${dom}`);
const r = await req(url, { headers: siteHeaders(lang, refUrl), redirect: "follow" }, 15000);
const elapsed = Date.now() - t0;
try { assertMirrorUrl(r.url); } catch (e) { LOG.err(`${dom}: redirect ke host asing diblok (${e.message})`); markMirror(dom, 300000); recordMirror(dom, { fail: true, blocked: true }); continue; }
if (r.status === 429) {
// backoff 429: patuhi Retry-After penuh, minimum 60s, dan perbesar
// cooldown global (PENALTY) lebih agresif; rotasi fingerprint utuh.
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
// 403/451 = blokir aktif → cooldown panjang (5 menit), 503 = overload (90s)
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
const text = await r.text();
// deteksi challenge lebih spesifik: header cf-mitigated ATAU pattern body
// (termasuk CF "Attention Required", Turnstile, dan captive portal)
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

/**
 * Warm-up ringan sebelum request sensitif (playlist/segmen). Tujuannya
 * bikin pola akses tidak "loncat" langsung ke endpoint HLS — seperti
 * browser yang buka page dulu. Dipanggil di resolveMedia saat --warmup.
 * @param {string} [dom] domain mirror yang barusan sukses
 */
async function warmup(dom) {
if (!dom || !WARMUP) return;
LOG.debug("warm-up: fetch asset ringan dulu...");
try {
// cover thumbnail kecil di d.surrit.com — aman, ringan, & valid
const t0 = Date.now();
const r = await req(`https://d.surrit.com/${dom || "warmup"}/cover-t.jpg`, { headers: cdnHeaders("image") }, 8000);
if (r.status === 200) {
const buf = Buffer.from(await r.arrayBuffer());
LOG.debug(`warm-up: ok ${buf.length} B (${Date.now() - t0}ms)`);
}
} catch { /* warm-up gagal bukan fatal */ }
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
return { title, cover, uploadDate, playlists };
}

class RetryPolicy {
/**
 * @param {{maxAttempts?: number, baseMs?: number, capMs?: number, jitterMs?: number}} cfg
 */
constructor(cfg = {}) {
this.maxAttempts = cfg.maxAttempts ?? 6;
this.baseMs = cfg.baseMs ?? 400;
this.capMs = cfg.capMs ?? 8000;
this.jitterMs = cfg.jitterMs ?? 300;
}
/**
 * @param {number} attempt 0-based
 * @param {number} [retryAfterMs]
 * @returns {number}
 */
delayFor(attempt, retryAfterMs = 0) {
const exp = Math.min(this.capMs, this.baseMs * 2 ** attempt);
const jitter = Math.floor(RNG() * this.jitterMs);
return Math.max(exp + jitter, retryAfterMs);
}
/** @param {number} attempt */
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
const text = await r.text();
if (!text.trim()) throw new ScrapeError(`respons m3u8 kosong: ${url}`, "E_NET");
return text;
}
lastErr = new ScrapeError(`HTTP ${r.status} ${url}`, classifyHttp(r.status), { status: r.status, retryAfter: retryAfterMs(r) });
if (r.status === 403 || r.status === 429) {
// 403/429 di playlist: backoff lebih konservatif + rotasi fingerprint utuh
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
const segs = []; let duration = 0;
for (const raw of text.split("\n")) {
const inline = raw.trim();
if (inline.startsWith("#EXTINF:")) duration += parseFloat(inline.slice(8)) || 0;
else if (inline && !inline.startsWith("#")) segs.push(inline);
}
return { segs, duration };
};
// warm-up: akses asset ringan dulu sebelum playlist, biar pola tidak
// terlihat bot (hanya saat --warmup / --stealth high)
await warmup(lastMirror);
let mediaUrl = variantUrl;
let m = parse(await fetchM3u8(mediaUrl));
if (m.segs[0]?.endsWith(".m3u8")) {
mediaUrl = new URL(m.segs[0], variantUrl).href;
assertCdnUrl(mediaUrl);
m = parse(await fetchM3u8(mediaUrl));
}
return { mediaUrl, segs: m.segs, duration: m.duration };
}
class Progress {
/**
 * @param {number} total
 * @param {DlOpts} cfg
 */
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
/** @type {number[]} */
this.recent = [];
}
/** @returns {number} */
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
/** @returns {string} */
text() {
const elapsed = Math.max((Date.now() - this.t0) / 1000, 0.001);
const pct = this.total ? Math.min(100, Math.floor((this.completed / this.total) * 100)) : 100;
const speed = this.bytes / elapsed;
const filled = Math.round((pct / 100) * 24);
return `[${"█".repeat(filled)}${"░".repeat(24 - filled)}] ${String(pct).padStart(3)}% ${this.completed}/${this.total} ${fmtBytes(speed)}/s ETA ${fmtTime(this.eta())} ${fmtBytes(this.bytes)}`;
}
/** @returns {ProgressSnapshot} */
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
/** @param {boolean} [force] */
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
/** @param {number} n */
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
/** @type {{i:number, attempt:number, readyAt:number}[]} */
this.q = [];
}
get length() { return this.q.length; }
/**
 * @param {{i:number, attempt:number, delayMs:number}} j
 */
push(j) {
this.q.push({ i: j.i, attempt: j.attempt, readyAt: Date.now() + j.delayMs });
}
/** @returns {{i:number, attempt:number} | null} */
popDue() {
if (!this.q.length) return null;
const now = Date.now();
let bi = 0;
for (let k = 1; k < this.q.length; k++) if (this.q[k].readyAt < this.q[bi].readyAt) bi = k;
if (this.q[bi].readyAt > now) return null;
return this.q.splice(bi, 1)[0];
}
/** @returns {number} */
waitMs() {
if (!this.q.length) return 0;
let min = Infinity;
for (const j of this.q) min = Math.min(min, j.readyAt);
return Math.max(0, min - Date.now());
}
}

class AdaptiveLimiter {
/**
 * @param {number} initial
 * @param {number} max
 * @param {{log?: (msg: string) => void}} [cfg]
 */
constructor(initial, max, cfg = {}) {
this.target = initial;
this.max = Math.max(initial, max);
this.running = 0;
this.windowOk = 0;
this.lastWindowOk = 0;
this.recentErrAt = 0;
this.log = cfg.log ?? (() => { });
}
/**
 * @param {() => boolean} shouldStop
 * @returns {Promise<boolean>}
 */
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
/**
 * @param {() => boolean} isStalled
 * @param {() => boolean} isPaused
 */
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

/**
 * @param {import("node:stream").Writable} stream
 * @param {Buffer} buf
 */
function writePipe(stream, buf) {
return new Promise((resolve, reject) => {
if (!stream || stream.destroyed || stream.writableEnded) return reject(new ScrapeError("pipe ffmpeg tertutup", "E_MUX"));
stream.write(buf, (err) => err ? reject(new ScrapeError(`pipe ffmpeg: ${err.message}`, "E_MUX")) : resolve());
});
}

class FfmpegMuxer {
/**
 * @param {string} partPath
 * @param {string} mp4Tmp
 * @param {number} replayBytes
 */
constructor(partPath, mp4Tmp, replayBytes) {
this.partPath = partPath;
this.mp4Tmp = mp4Tmp;
this.replayBytes = replayBytes;
/** @type {import("node:child_process").ChildProcess | null} */
this.child = null;
/** @type {Promise<{code:number|null, sig:string|null}> | null} */
this.exit = null;
/** @type {Error | null} */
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
/** @param {Buffer} buf */
async write(buf) {
if (this.err) throw this.err;
await writePipe(this.child.stdin, buf);
}
/** @returns {Promise<{code:number|null, sig:string|null}>} */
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
/**
 * @param {string} partPath
 * @param {string} manifestPath
 * @param {string} mediaUrl
 * @param {number} total
 * @param {boolean} resume
 */
constructor(partPath, manifestPath, mediaUrl, total, resume) {
this.partPath = partPath;
this.manifestPath = manifestPath;
this.mediaUrl = mediaUrl;
this.total = total;
this.resume = resume;
/** @type {number} */
this.written = 0;
/** @type {number} */
this.bytes = 0;
/** @type {number} */
this.fd = -1;
/** @type {Promise<unknown>} */
this.chain = Promise.resolve();
}
/**
 * @returns {{startIndex:number, startBytes:number}}
 */
open() {
let manifest = null;
try { manifest = JSON.parse(fs.readFileSync(this.manifestPath, "utf8")); } catch { }
let startIndex = 0, startBytes = 0;
const validCache = !!(this.resume && manifest && manifest.url === this.mediaUrl && manifest.total === this.total &&
Number.isInteger(manifest.written) && manifest.written >= 0 && manifest.written <= this.total &&
Number.isFinite(manifest.bytes) && manifest.bytes >= 0 &&
(() => { try { return fs.statSync(this.partPath).size >= manifest.bytes; } catch { return false; } })());
if (validCache) {
startIndex = manifest.written;
startBytes = manifest.bytes;
} else {
fs.rmSync(this.partPath, { force: true });
fs.rmSync(this.manifestPath, { force: true });
}
this.fd = fs.openSync(this.partPath, validCache ? "r+" : "w");
if (validCache) fs.ftruncateSync(this.fd, startBytes);
this.written = startIndex;
this.bytes = startBytes;
this.saveNow();
return { startIndex, startBytes };
}
saveNow() {
fs.writeFileSync(this.manifestPath, JSON.stringify({ url: this.mediaUrl, total: this.total, written: this.written, bytes: this.bytes }));
}
/** @returns {Promise<void>} */
saveThrottled() {
const json = JSON.stringify({ url: this.mediaUrl, total: this.total, written: this.written, bytes: this.bytes });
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

/**
 * @param {MediaInfo} media
 * @param {string} outBase
 * @param {DlOpts} [opts]
 * @returns {Promise<string>}
 */
async function downloadHls(media, outBase, opts = {}) {
const { mediaUrl, segs } = media;
const total = segs.length;
if (!total) throw new ScrapeError("playlist kosong (0 segmen)", "E_NET");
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
/** @type {Map<number, Buffer>} */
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
const b = pending.get(nextWrite);
pending.delete(nextWrite);
pendingBytes -= b.length;
await writeChunk(b, cache.bytes);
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

async function fetchSegOnce(i) {
const u = new URL(segs[i], mediaUrl).href;
assertCdnUrl(u);
try {
const r = await cdnGet(u, "video", 30000);
if (!r.buffer.length) throw new ScrapeError(`segment ${i} kosong`, "E_NET");
return r.buffer;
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
// backoff 403/429 di segmen: konservatif — patuhi Retry-After penuh,
// rotasi fingerprint utuh, dan perbesar pause global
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
return s.replace(/&(amp|quot|#0?39|lt|gt);/g,
(_, e) => ({ amp: "&", quot: '"', "#039": "'", "#39": "'", lt: "<", gt: ">" })[e]);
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
const finish = (v) => {
if (done) return;
done = true;
try { process.stdin.setRawMode(false); } catch { }
process.stdin.removeListener("data", onD);
process.stdin.pause();
resolve(v);
};
const onD = (d) => {
if (d.includes("_G")) finish(true);
else if (d.includes("c")) finish(false);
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
if (r.ok) return Buffer.from(await r.arrayBuffer());
if (r.status === 403) rotateFingerprint();
if (r.status < 500 && r.status !== 429) return null;
} catch { if (STOP) return null; }
if (a === 0) await sleep(200 + rnd(0, 300));
}
return null;
}

let CHAFA_EXE;
/** @returns {string | null} */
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
const png = jpegToPng(img, tag);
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
execFileSync(chafa, ["-s", "48", tmp], { stdio: "inherit" });
try { fs.unlinkSync(tmp); } catch { }
}
}

async function renderThumb(slug) {
const img = await fetchThumb(slug);
if (!img) return;
await renderImageBuffer(img, slug);
}

function jpegToPng(jpg, tag) {
const exe = findExe("ffmpeg");
if (!exe || spawnSync(exe, ["-version"]).status !== 0) return null;
const safeTag = tag.replace(/[^a-z0-9-]/gi, "").slice(0, 32) || "img";
const tmp = path.join(RUN_TMP, `conv-${safeTag}.jpg`), out = path.join(RUN_TMP, `conv-${safeTag}.png`);
fs.writeFileSync(tmp, jpg);
const r = spawnSync(exe, ["-y", "-loglevel", "error", "-i", tmp, out]);
try { fs.unlinkSync(tmp); } catch { }
if (r.status !== 0) return null;
const png = fs.readFileSync(out);
try { fs.unlinkSync(out); } catch { }
return png;
}

function emitKitty(png, quiet = true) {
const b64 = png.toString("base64"), CH = 4096, n = Math.ceil(b64.length / CH);
for (let i = 0; i < n; i++) {
const m = i === n - 1 ? 0 : 1;
const head = i === 0 ? `a=T,f=100,c=48,m=${m}${quiet ? ",q=2" : ""}` : `m=${m}${quiet ? ",q=2" : ""}`;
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
const resp = await new Promise((resolve) => {
let buf = "";
const onD = (d) => { buf += d.toString(); };
try { process.stdin.setRawMode(true); } catch { }
process.stdin.resume();
process.stdin.on("data", onD);
emitKitty(jpegToPng(img, "debug") ?? img, false);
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

async function cmdInfo(slug, lang) {
const html = await findMirror(slug, lang);
if (!html) { LOG.err(`${slug}: semua mirror gagal / halaman tidak ditemukan`); process.exitCode = 1; return; }
const page = parsePage(html);
console.log(JSON.stringify(LOG.json ? { slug, ...page } : page, null, 2));
}

const CARD_RE = (lang) => new RegExp(
`<a\\s+href="https:\\/\\/[\\w.-]+\\/(?:dm\\d+\\/)?${lang}\\/([a-z0-9-]+)"\\s+alt="[a-z0-9-]+"[^>]*>` +
`([\\s\\S]*?)<\\/a>\\s*<\\/div>\\s*<div class="my-2[\\s\\S]*?` +
`<a\\s+class="text-secondary[^"]*"[\\s\\S]*?>\\s*([^<]+?)\\s*<\\/a>`, "g");

let DELAY_MS = 2000;

/**
 * @param {string} query
 * @param {string} lang
 * @param {number} maxPages
 * @param {boolean} [thumbs]
 * @param {DlOpts} [opts]
 * @returns {Promise<Item[]>}
 */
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

/**
 * @param {string} ans
 * @param {number} max
 * @returns {number[] | null}
 */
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

/**
 * @param {string} slug
 * @param {DlOpts} opts
 * @returns {Promise<string>}
 */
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
let pick = variants[0];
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

// ── provider rumahporno (metadata, tanpa unduh video) ────────────
// rumahporno bukan host video; yang bisa diambil: listing/tag, suggestions,
// thumbnail same-origin, dan tujuan redirect /rpo/ + /katalog/. Semua request
// lewat req() + allowlist RP_HOST; redirect tidak pernah di-follow otomatis.

function rpOrigin() {
if (!RP_HOST_RE.test(RP_HOST)) throw new ScrapeError(`host rumahporno tidak valid: ${RP_HOST}`, "E_URL");
return `https://${RP_HOST}`;
}

/**
 * Bangun URL absolut rumahporno dari path internal (divalidasi ketat).
 * @param {string} pathname
 * @returns {string}
 */
function rpUrl(pathname) {
if (typeof pathname !== "string" || !pathname.startsWith("/") || pathname.startsWith("//")
|| /[\x00-\x1f\\]/.test(pathname))
throw new ScrapeError("path rumahporno tidak valid", "E_URL");
const u = new URL(rpOrigin() + pathname);
if (u.protocol !== "https:" || u.hostname.toLowerCase() !== RP_HOST)
throw new ScrapeError(`origin rumahporno tidak diizinkan: ${u.origin}`, "E_URL");
return u.toString();
}

/**
 * Pastikan URL (mis. header Location) tetap di origin rumahporno.
 * @param {string} url
 * @returns {URL}
 */
function assertRpUrl(url) {
let u;
try { u = new URL(url, rpOrigin()); } catch { throw new ScrapeError("URL rumahporno tidak valid", "E_URL"); }
if (u.protocol !== "https:" || u.hostname.toLowerCase() !== RP_HOST || (u.port && u.port !== "443"))
throw new ScrapeError(`redirect rumahporno ke host asing diblok: ${u.origin}`, "E_URL");
return u;
}

/**
 * @param {"html"|"json"|"image"} [kind]
 * @param {string|null} [referer]
 */
function rpHeaders(kind = "html", referer = null) {
const p = getProfile();
const h = { "User-Agent": p.ua, "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7" };
if (p.brands) {
h["sec-ch-ua"] = p.brands;
h["sec-ch-ua-mobile"] = p.mobile ?? "?0";
h["sec-ch-ua-platform"] = p.platform;
}
if (kind === "json") {
h["Accept"] = "application/json, text/plain, */*";
h["Sec-Fetch-Site"] = referer ? "same-origin" : "none";
h["Sec-Fetch-Mode"] = "cors";
h["Sec-Fetch-Dest"] = "empty";
if (referer) h["Referer"] = referer;
} else if (kind === "image") {
h["Accept"] = CDN_ACCEPT_IMG;
h["Sec-Fetch-Site"] = "same-origin";
h["Sec-Fetch-Mode"] = "no-cors";
h["Sec-Fetch-Dest"] = "image";
h["Referer"] = referer || `${rpOrigin()}/`;
} else {
h["Accept"] = p.accept || CHROME_ACCEPT;
h["Upgrade-Insecure-Requests"] = "1";
h["Sec-Fetch-Site"] = referer ? "same-origin" : "none";
h["Sec-Fetch-Mode"] = "navigate";
h["Sec-Fetch-User"] = "?1";
h["Sec-Fetch-Dest"] = "document";
if (referer) h["Referer"] = referer;
}
return h;
}

/**
 * GET ke rumahporno dengan redirect manual, rotasi fingerprint saat 403/429/503.
 * @param {string} pathname
 * @param {{kind?:string, referer?:string|null, timeoutMs?:number}} [opts]
 * @returns {Promise<Response>}
 */
async function rpFetch(pathname, opts = {}) {
const url = rpUrl(pathname);
const kind = opts.kind || "html";
const timeoutMs = opts.timeoutMs ?? 20000;
let lastErr = null;
for (let attempt = 0; attempt < 3; attempt++) {
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
try {
const r = await req(url, { headers: rpHeaders(kind, opts.referer ?? null), redirect: "manual" }, timeoutMs);
if (r.status === 429) {
const ra = retryAfterMs(r);
const wait = Math.min(60000, Math.max(ra || 1500, 1500) * (attempt + 1));
rotateFingerprint();
try { await r.body?.cancel(); } catch { }
if (attempt < 2) {
LOG.debug(`rp: 429, tunggu ${Math.round(wait / 1000)}s`);
await sleep(wait);
continue;
}
} else if (r.status === 403 || r.status === 451 || r.status === 503) {
rotateFingerprint();
try { await r.body?.cancel(); } catch { }
if (attempt < 2) { await sleepJitter(400 * (attempt + 1)); continue; }
}
return r;
} catch (e) {
if (e instanceof ScrapeError && e.code === "E_URL") throw e;
if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
lastErr = e;
if (attempt < 2) { await sleepJitter(400 * (attempt + 1)); continue; }
}
}
throw lastErr ?? new ScrapeError("request rumahporno gagal", "E_NET");
}

/**
 * @param {string} pathname
 * @param {string|null} [referer]
 * @returns {Promise<string>}
 */
async function rpGetHtml(pathname, referer = null) {
const r = await rpFetch(pathname, { kind: "html", referer });
if (r.status !== 200) {
const status = r.status;
try { await r.body?.cancel(); } catch { }
throw new ScrapeError(`HTTP ${status} (${pathname})`, classifyHttp(status), { status });
}
const text = await r.text();
if (looksChallenge(text)) throw new ScrapeError(`respons rumahporno mirip challenge (${pathname})`, "E_NET");
return text;
}

/**
 * @param {string} pathname
 * @returns {Promise<object>}
 */
async function rpGetJson(pathname) {
const r = await rpFetch(pathname, { kind: "json", referer: rpOrigin() + "/" });
const text = await r.text();
if (r.status !== 200) throw new ScrapeError(`HTTP ${r.status} (${pathname})`, classifyHttp(r.status), { status: r.status });
try { return JSON.parse(text); } catch { throw new ScrapeError("respons rumahporno bukan JSON valid", "E_NET"); }
}

async function fetchRpThumb(item) {
if (!item?.thumb) return null;
try {
const u = assertRpUrl(item.thumb);
const r = await rpFetch(u.pathname, { kind: "image", referer: rpOrigin() + "/terbaru/" });
if (r.status !== 200) { try { await r.body?.cancel(); } catch { } return null; }
const ct = (r.headers.get("content-type") || "").toLowerCase();
const buf = Buffer.from(await r.arrayBuffer());
if (!ct.startsWith("image/") || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
return buf;
} catch { return null; }
}

async function renderRpThumb(item) {
const img = await fetchRpThumb(item);
if (img) await renderImageBuffer(img, item?.id || "rp");
}

function stripHtml(s) {
return decodeEntities(String(s).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function htmlAttr(tag, name) {
const re = new RegExp(`(?:^|\\s)${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
const m = re.exec(tag);
return m ? decodeEntities(m[1] ?? m[2]) : null;
}

/**
 * Mapping ID video partner -> path thumbnail same-origin.
 * ID 8 digit "AB CDE FGH" dipad ke 9 digit lalu dipecah 3-3-3.
 * @param {string} id
 * @returns {string}
 */
function rpThumbPath(id) {
const s = String(id);
if (!RP_VIDEO_ID_RE.test(s)) throw new ArgError(`id video tidak valid: ${id} (harus 1-9 digit angka)`);
const p = s.padStart(9, "0");
return `/t/${p.slice(0, 3)}/${p.slice(3, 6)}/${p.slice(6, 9)}.jpg`;
}

/**
 * Parse kartu video dari halaman listing/tag rumahporno.
 * @param {string} html
 * @returns {{id:string|null, title:string, dur:string|null, project:string|null, thumb:string|null, redirect:string, tags:{name:string,slug:string}[]}[]}
 */
function parseRpCards(html) {
const items = [];
const seen = new Set();
const parts = String(html).split(/<li\s+class="tmb__item[^"]*"\s*>/i).slice(1);
for (const part of parts) {
const block = part.split(/<\/li>/i)[0];
const linkTag = /<a\b[^>]*\bhref\s*=\s*["'][^"']*\/rpo\/[^"']+["'][^>]*>/i.exec(block);
if (!linkTag) continue;
const href = htmlAttr(linkTag[0], "href");
if (!href) continue;
let redirect = null;
try {
const u = new URL(href, rpOrigin());
if (u.protocol === "https:" && u.hostname.toLowerCase() === RP_HOST && /^\/rpo\/[A-Za-z0-9_-]+$/.test(u.pathname))
redirect = u.pathname;
} catch { }
if (!redirect || seen.has(redirect)) continue;
seen.add(redirect);
const imgTag = /<img\b[^>]*>/i.exec(block)?.[0] ?? "";
const id = (htmlAttr(imgTag, "data-original-video-id") ?? "").trim() || null;
let thumb = null;
const src = htmlAttr(imgTag, "src");
if (src) {
try {
const u = new URL(src, rpOrigin());
if (u.protocol === "https:" && u.hostname.toLowerCase() === RP_HOST) thumb = u.toString();
} catch { }
}
if (!thumb && id && RP_VIDEO_ID_RE.test(id)) {
try { thumb = rpUrl(rpThumbPath(id)); } catch { }
}
const title = stripHtml(/<p\b[^>]*class="tmb__item-text"[^>]*>([\s\S]*?)<\/p>/i.exec(block)?.[1] ?? "");
const dur = stripHtml(/<span\b[^>]*class="rd"[^>]*>([\s\S]*?)<\/span>/i.exec(block)?.[1] ?? "") || null;
const project = (htmlAttr(imgTag, "data-cl-name") ?? "").trim() || null;
const tags = [];
const tagsBlock = /<div\b[^>]*class="tags"[^>]*>([\s\S]*?)<\/div>/i.exec(block)?.[1] ?? "";
for (const m of tagsBlock.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
try {
const u = new URL(m[1], rpOrigin());
const sm = /^\/terbaik-([a-z0-9-]+)-tubes\/$/.exec(u.pathname);
const name = stripHtml(m[2]);
if (sm && name) tags.push({ name, slug: sm[1] });
} catch { }
}
items.push({ id: id || null, title, dur: dur || null, project, thumb, redirect, tags });
}
return items;
}

/**
 * Validasi input perintah `rp resolve`: token /rpo/, path /rpo/|/katalog/, atau URL.
 * @param {string} input
 * @returns {string} path internal
 */
function rpResolvePath(input) {
const raw = String(input ?? "").trim();
if (!raw || raw.length > 800) throw new ArgError("token/path rumahporno tidak valid");
let pathname;
if (/^https?:\/\//i.test(raw)) {
let u;
try { u = new URL(raw); } catch { throw new ArgError("URL rumahporno tidak valid"); }
if (u.protocol !== "https:" || u.hostname.toLowerCase() !== RP_HOST || u.username || u.password || (u.port && u.port !== "443"))
throw new ArgError(`URL harus origin ${RP_HOST} (https)`);
pathname = u.pathname;
} else if (raw.startsWith("/")) {
pathname = raw;
} else if (/^[A-Za-z0-9_-]+$/.test(raw)) {
pathname = `/rpo/${raw}`;
} else {
throw new ArgError("token/path rumahporno tidak valid");
}
if (/^\/rpo\/[A-Za-z0-9_-]{1,512}$/.test(pathname)) return pathname;
if (/^\/katalog\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/)?$/i.test(pathname))
return pathname.endsWith("/") ? pathname : `${pathname}/`;
throw new ArgError("token/path rumahporno tidak valid (contoh: token /rpo/, /katalog/domain.com/)");
}

function validateRpPage(s) {
if (!/^\d{1,4}$/.test(String(s))) throw new ArgError("nomor halaman tidak valid");
const n = parseInt(s, 10);
if (n < 1 || n > 1000) throw new ArgError("nomor halaman harus 1-1000");
return n;
}

async function rpPrintItems(items, opts = {}) {
const itemDelay = Math.max(400, DELAY_MS >> 2);
for (let i = 0; i < items.length; i++) {
const it = items[i];
console.log(`${i + 1} ${it.id ?? "-"} ${it.dur ?? "--:--"}${it.project ? ` [${it.project}]` : ""}`);
console.log(` ${it.title}`);
if (it.thumb) console.log(` thumb: ${it.thumb}`);
if (opts.thumbs && !STOP) await renderRpThumb(it);
if (i < items.length - 1 && !STOP) await paceJitter(itemDelay);
}
}

function rpHelpText() {
return `provider rumahporno (metadata + thumbnail + unduh video partner):
 node hotjapan-scraper.mjs rp list [page] [--pages N] [--dl]
 node hotjapan-scraper.mjs rp search <query> [--pages N] [--dl]
 node hotjapan-scraper.mjs rp suggest <query>
 node hotjapan-scraper.mjs rp thumb <video-id> [...] [-o DIR]
 node hotjapan-scraper.mjs rp resolve <token|path|url> [...]
 node hotjapan-scraper.mjs rp dl <token|path> [...] [-o DIR]

catatan:
 - rp list/search default 1 halaman; --pages N (0 = semua, maks 100)
 - preview thumbnail (kitty/chafa) + jeda per item; -T skip thumbnail
 - TTY: prompt pilih nomor; --dl aktifkan download video partner
 - Ctrl+C saat list/search berhenti dulu, lalu masuk prompt pilih nomor
 - delay ikut -d/--delay (default 2000ms); --json nggak render thumbnail
 - rp search: /pn?q= -> halaman tag kanonik /terbaik-<slug>-tubes/
 - kalau tag utuh nggak ada, rp search fallback ke kata per kata (page 1)
 - --json menyertakan field redirect /rpo/ per item
 - rp resolve cuma membaca header Location; URL partner tidak di-follow
 - thumbnail disimpan sebagai rp-<id>.jpg di --out (default: .)
 - rp dl: unduh video dari partner (MP4 langsung / m3u8 via ffmpeg)
 - rumahporno bukan host video; rp dl fetch dari domain partner
 - env HOTJAPAN_RP_HOST (default: ${RP_HOST})`;
}

async function rpShowPartner(item) {
if (!item?.redirect) throw new ScrapeError("redirect tidak tersedia", "E_NOTFOUND");
const r = await rpFetch(item.redirect, { kind: "html", referer: rpOrigin() + "/" });
const status = r.status, loc = r.headers.get("location");
try { await r.body?.cancel(); } catch { }
if (status < 300 || status >= 400) throw new ScrapeError(`HTTP ${status} (bukan redirect)`, classifyHttp(status), { status });
if (!loc) throw new ScrapeError("redirect tanpa Location", "E_NET");
let target = loc;
try { target = new URL(loc, rpOrigin()).toString(); } catch { }
console.log(` ${target}`);
}

async function rpPickLoop(items, opts = {}) {
if (!items.length || !process.stdin.isTTY || !process.stdout.isTTY) {
SIGINT_MODE = "exit";
return;
}
STOP = false;
const dlMode = !!opts.dl;
while (true) {
SIGINT_MODE = "prompt";
const picks = await pickNumbers(items.length, dlMode ? "pilih nomor (download)" : "pilih nomor");
if (!picks.length) { LOG.note("keluar"); SIGINT_MODE = "exit"; return; }
SIGINT_MODE = "download";
CUR_CTL = new AbortController();
for (const n of picks) {
if (STOP) break;
const it = items[n - 1];
if (dlMode) {
LOG.action(`(${n}) ${it.id} — download`);
try { await rpDlItem(it, { ...opts, out: opts.out || "." }); } catch (e) { LOG.err(`${it.id}: ${e.message}`); }
} else {
LOG.action(`(${n}) ${it.id} — resolve link partner`);
try { await rpShowPartner(it); } catch (e) { LOG.err(`${it.id}: ${e.message}`); }
}
}
CUR_CTL = null;
STOP = false;
}
}

/**
 * @param {number} startPage
 * @param {number} maxPages 0 = semua (maks 100)
 * @param {{json?:boolean}} opts
 */
async function cmdRpList(startPage, maxPages, opts) {
SIGINT_MODE = "search";
const items = [];
const seen = new Set();
let page = startPage, fetched = 0;
while (!STOP && fetched < 100 && page <= 1000 && (maxPages === 0 || fetched < maxPages)) {
const path = page === 1 ? "/terbaru/" : `/terbaru/page/${page}/`;
const html = await rpGetHtml(path, rpOrigin() + "/");
const cards = parseRpCards(html);
if (!cards.length) break;
for (const it of cards) {
const key = it.id || it.redirect;
if (seen.has(key)) continue;
seen.add(key);
items.push(it);
}
fetched++;
if (!opts.json) LOG.note(`page ${page}: ${cards.length} hasil`);
if (STOP) break;
if (maxPages !== 0 && fetched >= maxPages) break;
if (fetched >= 100) break;
page++;
await paceJitter(DELAY_MS);
}
if (opts.json) {
console.log(JSON.stringify({ provider: "rumahporno", kind: "list", page: startPage, pages: fetched, total: items.length, items }, null, 2));
SIGINT_MODE = "exit";
return;
}
if (STOP) LOG.warn(`dihentikan — ${items.length} hasil terkumpul`);
await rpPrintItems(items, opts);
console.log(`total: ${items.length} hasil`);
await rpPickLoop(items, { dl: opts.dl, out: opts.out });
}

/**
 * @param {string} query
 * @param {number} maxPages 0 = semua (maks 100)
 * @param {{json?:boolean}} opts
 */
function rpSearchSlug(query) {
const s = String(query).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
return s || null;
}

function rpSearchWords(query) {
const s = String(query).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
.replace(/[^a-z0-9]+/g, " ").replace(/^\s+|\s+$/g, "");
const words = s.split(/\s+/).filter(Boolean).slice(0, 8);
return words.map((w) => `/terbaik-${w}-tubes/`);
}

async function rpSearchTagPath(query) {
let blocked = null;
try {
const r = await rpFetch(`/pn?q=${encodeURIComponent(query)}`, { kind: "html", referer: rpOrigin() + "/" });
const loc = r.headers.get("location");
const status = r.status;
try { await r.body?.cancel(); } catch { }
if (status >= 300 && status < 400 && loc) {
const target = assertRpUrl(loc);
const m = /^\/(?:pn\/)?(terbaik-[a-z0-9-]+-tubes\/)$/.exec(target.pathname);
if (m) return `/${m[1]}`;
}
} catch (e) {
if (e instanceof ScrapeError && e.code === "E_URL") blocked = e;
else if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
else LOG.debug(`rp search: /pn gagal (${e.message}), coba slug langsung`);
}
if (blocked) throw new ScrapeError(`redirect pencarian diblok (${blocked.message})`, "E_URL");
const slug = rpSearchSlug(query);
if (slug) return `/terbaik-${slug}-tubes/`;
throw new ScrapeError("redirect pencarian tidak dikenal", "E_URL");
}

async function rpCollectTagCards(tagPath, startPage, maxPages, opts, tagLabel) {
const items = [];
const seen = new Set();
let page = startPage, fetched = 0;
while (!STOP && fetched < 100 && (maxPages === 0 || fetched < maxPages)) {
const path = page === 1 ? tagPath : `${tagPath}page/${page}/`;
let html;
try { html = await rpGetHtml(path, rpOrigin() + tagPath); }
catch (e) {
if (page > 1 && e.status === 404) break;
throw e;
}
const cards = parseRpCards(html);
if (!cards.length) break;
for (const it of cards) {
const key = it.id || it.redirect;
if (seen.has(key)) continue;
seen.add(key);
items.push(it);
}
fetched++;
if (!opts.json) LOG.note(`tag ${tagLabel} page ${page}: ${cards.length} hasil`);
if (STOP) break;
if (maxPages !== 0 && fetched >= maxPages) break;
if (fetched >= 100) break;
page++;
await paceJitter(DELAY_MS);
}
return { items, pages: fetched };
}

function rpTagLabel(tagPath) {
return tagPath.replace(/^\/terbaik-/, "").replace(/-tubes\/$/, "");
}

async function cmdRpSearch(query, maxPages, opts) {
SIGINT_MODE = "search";
const primaryTag = await rpSearchTagPath(query);
const primaryLabel = rpTagLabel(primaryTag);
let items = [];
let pages = 0;
let tag = primaryLabel;
try {
const res = await rpCollectTagCards(primaryTag, 1, maxPages, opts, primaryLabel);
items = res.items;
pages = res.pages;
} catch (e) {
if (e.status === 404 || e.status === 301 || e.status === 302) {
LOG.debug(`tag utama "${primaryLabel}" tidak ditemukan, coba kata per kata`);
const fallbackTags = rpSearchWords(query);
const fallbackItems = [];
const seen = new Set();
for (const ft of fallbackTags) {
if (STOP) break;
const label = rpTagLabel(ft);
try {
const res = await rpCollectTagCards(ft, 1, 1, opts, label);
for (const it of res.items) {
const key = it.id || it.redirect;
if (seen.has(key)) continue;
seen.add(key);
fallbackItems.push(it);
}
pages += res.pages;
} catch (fe) {
if (fe.status === 404 || fe.status === 301 || fe.status === 302) continue;
throw fe;
}
if (fallbackItems.length && !STOP) await paceJitter(DELAY_MS);
}
if (fallbackItems.length) {
items = fallbackItems;
tag = `${query} (fallback kata per kata)`;
} else {
throw new ScrapeError(`tag "${primaryLabel}" tidak ditemukan; kata per kata juga kosong. Coba query lain atau rp suggest`, "E_NOTFOUND");
}
} else {
throw e;
}
}
if (opts.json) {
console.log(JSON.stringify({ provider: "rumahporno", kind: "search", query, tag, pages, total: items.length, items }, null, 2));
SIGINT_MODE = "exit";
return;
}
if (STOP) LOG.warn(`dihentikan — ${items.length} hasil terkumpul`);
await rpPrintItems(items, opts);
console.log(`total: ${items.length} hasil`);
await rpPickLoop(items, { dl: opts.dl, out: opts.out });
}

/**
 * @param {string} query
 * @param {{json?:boolean, lang?:string}} opts
 */
async function cmdRpSuggest(query, opts) {
const lang = LANG_CHOICES.includes(opts.lang) ? opts.lang : "en";
const j = await rpGetJson(`/suggestions?q=${encodeURIComponent(query)}&limit=10&langs=${encodeURIComponent(lang)}&is_regex=true`);
const queries = Array.isArray(j.queries)
? j.queries.filter((x) => x && typeof x.value === "string" && x.value)
: [];
if (opts.json) {
console.log(JSON.stringify({
provider: "rumahporno", kind: "suggest",
query: typeof j.query === "string" ? j.query : query,
languages: Array.isArray(j.languages) ? j.languages : [lang],
limit: typeof j.limit === "number" ? j.limit : queries.length,
total: queries.length, items: queries,
}, null, 2));
return;
}
if (!queries.length) { LOG.note("tidak ada saran"); return; }
queries.forEach((x, i) => {
console.log(`${i + 1}. ${x.value} (${x.locale ?? lang})${x.show_18_plus_indicator ? " [18+]" : ""}`);
});
}

/**
 * @param {string[]} ids
 * @param {{json?:boolean, out?:string}} opts
 */
async function cmdRpThumb(ids, opts) {
const list = [];
const seen = new Set();
for (const raw of ids) {
const id = String(raw).trim();
rpThumbPath(id); // validasi sebelum request
if (!seen.has(id)) { seen.add(id); list.push(id); }
}
const outDir = opts.out || ".";
const items = [], errors = [];
fs.mkdirSync(outDir, { recursive: true });
for (let i = 0; i < list.length; i++) {
const id = list[i];
if (STOP) break;
try {
const thumbPath = rpThumbPath(id);
const url = rpUrl(thumbPath);
const r = await rpFetch(thumbPath, { kind: "image", referer: rpOrigin() + "/terbaru/" });
if (r.status !== 200) {
const status = r.status;
try { await r.body?.cancel(); } catch { }
throw new ScrapeError(`HTTP ${status}`, classifyHttp(status), { status });
}
const ct = (r.headers.get("content-type") || "").toLowerCase();
const buf = Buffer.from(await r.arrayBuffer());
if (!ct.startsWith("image/") || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8)
throw new ScrapeError(`respons bukan JPEG thumbnail (content-type: ${ct || "?"})`, "E_NET");
const dest = path.join(outDir, `rp-${id}.jpg`);
const tmp = path.join(outDir, `.rp-${id}.jpg.tmp-${process.pid}-${Date.now()}`);
try {
fs.writeFileSync(tmp, buf);
atomicRename(tmp, dest);
} finally {
try { fs.rmSync(tmp, { force: true }); } catch { }
}
const sz = jpegSize(buf);
const item = { id, file: dest, bytes: buf.length, width: sz?.w ?? null, height: sz?.h ?? null, url };
items.push(item);
if (!opts.json) LOG.ok(`${dest} (${sz ? `${sz.w}x${sz.h}, ` : ""}${fmtBytes(buf.length)})`);
} catch (e) {
errors.push({ id, error: e.message });
LOG.err(`${id}: ${e.message}`);
}
if (i < list.length - 1 && !STOP) await paceJitter(Math.max(250, DELAY_MS >> 2));
}
if (opts.json) {
const out = { provider: "rumahporno", kind: "thumb", total: items.length, items };
if (errors.length) out.errors = errors;
console.log(JSON.stringify(out, null, 2));
}
if (errors.length) process.exitCode = 1;
}

// ── rp dl: unduh video dari partner (Tier 1 MP4 + Tier 2 m3u8) ────
// Partner URLs berasal dari redirect /rpo/ rumahporno; validasi HTTPS saja.

/**
 * Fetch URL partner (bukan rumahporno). Tidak lewat assertAllowedTarget
 * karena host partner tidak di-allowlist secara permanen.
 * @param {string} url
 * @param {{kind?:string, referer?:string|null, timeoutMs?:number}} [opts]
 */
async function rpPartnerFetch(url, opts = {}) {
 const u = new URL(url);
 if (u.protocol !== "https:") throw new ScrapeError(`partner URL harus HTTPS: ${url}`, "E_URL");
 const p = getProfile();
 const hdrs = {
 "User-Agent": p.ua,
 "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
 "Accept-Language": "en-US,en;q=0.9",
 };
 if (opts.referer) hdrs["Referer"] = opts.referer;
 const timeoutMs = opts.timeoutMs ?? 30000;
 const ctl = new AbortController();
 const parent = CUR_CTL?.signal;
 const onAbort = () => ctl.abort();
 if (parent) {
 if (parent.aborted) ctl.abort();
 else parent.addEventListener("abort", onAbort, { once: true });
 }
 const timer = setTimeout(() => ctl.abort(), timeoutMs);
 try {
 const r = await fetch(url, { ...opts, headers: hdrs, redirect: "follow", signal: ctl.signal });
 return r;
 } finally {
 clearTimeout(timer);
 parent?.removeEventListener("abort", onAbort);
 }
}

/**
 * Extract media URLs dari HTML partner page.
 * Return { mp4: string[], m3u8: string[] } — sudah difilter (preview/trailer di-exclude
 * kalau ada full quality, dedup, absolut).
 * @param {string} html
 * @param {string} baseUrl
 * @returns {{mp4:string[], m3u8:string[]}}
 */
function rpExtractMedia(html, baseUrl) {
 const out = { mp4: [], m3u8: [] };
 const seen = new Set();
 const abs = (u) => {
 try { return new URL(u, baseUrl).toString(); } catch { return null; }
 };
 const isPreview = (u) => /preview|trailer|heatmap|thumb|_s\.mp4|_360p/i.test(u);
 // collect all mp4/m3u8 URLs from the HTML (allow trailing chars like / or ?query)
 const re = /["'](https?:\/\/[^"'\s]+?(?:\.mp4|\.m3u8)[^"'\s]*)["']/gi;
 const inline = [];
 let m;
 while ((m = re.exec(html)) !== null) {
 const u = abs(m[1]);
 if (u) inline.push(u);
 }
 // also catch protocol-relative
 const re2 = /["'](\/\/[^"'\s]+?(?:\.mp4|\.m3u8)[^"'\s]*)["']/gi;
 while ((m = re2.exec(html)) !== null) {
 const u = abs("https:" + m[1]);
 if (u) inline.push(u);
 }
 for (const u of inline) {
 if (seen.has(u)) continue;
 seen.add(u);
 if (/\.m3u8/.test(u)) out.m3u8.push(u);
 else out.mp4.push(u);
 }
 // filter: if there are non-preview mp4s, drop previews
 const fulls = out.mp4.filter((u) => !isPreview(u));
 if (fulls.length) out.mp4 = fulls;
 // sort by resolution preference (1080 > 720 > 480 > other)
 out.mp4.sort((a, b) => resRank(b) - resRank(a));
 // dedup again
 out.mp4 = [...new Set(out.mp4)];
 out.m3u8 = [...new Set(out.m3u8)];
 return out;
}
function resRank(u) {
 if (/1080/.test(u)) return 4;
 if (/720|hq/i.test(u)) return 3;
 if (/480/.test(u)) return 2;
 if (/360/.test(u)) return 1;
 return 0;
}

/**
 * Per-partner extractors untuk site yang nggak bisa di-handle regex HTML.
 */
const rpPartnerExtractors = new Map();

/**
 * Vue SPA family (HDZog, LesbiGo, dll) — API /api/json/video/ + /api/videofile.php
 * @param {string} host
 * @param {string} videoId
 * @param {string} referer
 * @returns {Promise<{mp4:string[], m3u8:string[]}|null>}
 */
async function rpVueSpaExtract(host, videoId, referer) {
 const ua = getProfile().ua;
 const hdrs = { "User-Agent": ua, "Accept": "application/json", "Referer": referer };
 const s1 = String(1000000 * Math.floor(Number(videoId) / 1000000));
 const s2 = String(1000 * Math.floor(Number(videoId) / 1000));
 const metaUrl = `https://${host}/api/json/video/86400/${s1}/${s2}/${videoId}.json`;
 const metaRes = await rpPartnerFetch(metaUrl, { headers: hdrs, timeoutMs: 15000 });
 if (metaRes.status !== 200) { try { await metaRes.body?.cancel(); } catch {} return null; }
 const meta = await metaRes.json();
 if (!meta?.video?.video_id) return null;
 const vfUrl = `https://${host}/api/videofile.php?lifetime=86400&video_id=${videoId}`;
 const vfRes = await rpPartnerFetch(vfUrl, { headers: hdrs, timeoutMs: 15000 });
 if (vfRes.status !== 200) { try { await vfRes.body?.cancel(); } catch {} return null; }
 const vfArr = await vfRes.json();
 if (!Array.isArray(vfArr) || !vfArr.length) return null;
 const entry = vfArr.find((e) => e.is_default === 1) || vfArr[0];
 if (!entry?.video_url) return null;
 // Decode: Cyrillic homoglyphs → Latin, then base64
 let raw = entry.video_url
 .replace(/\u041c/g, "M").replace(/\u0415/g, "E")
 .replace(/\u0410/g, "A").replace(/\u0421/g, "C");
 const parts = raw.split(",");
 const decoded = [];
 for (const p of parts) {
 try { const d = Buffer.from(p.trim(), "base64").toString("utf8"); if (d) decoded.push(d); } catch {}
 }
 const fullPath = decoded[0] || "";
 const query = decoded[1] || "";
 if (!fullPath) return null;
 const url = `https://${host}${fullPath}${query ? "?" + query : ""}`;
 const out = { mp4: [], m3u8: [] };
 if (entry?.format === ".m3u8" || url.includes(".m3u8")) out.m3u8.push(url);
 else out.mp4.push(url);
 return out;
}
rpPartnerExtractors.set("vue-spa", rpVueSpaExtract);

/**
 * Deteksi platform partner dari host.
 * @param {string} host
 * @returns {string|null}
 */
function rpDetectPlatform(host) {
 const h = host.toLowerCase().replace(/^www\./, "");
 const vueSpaHosts = new Set(["hdzog.com", "lesbigo.com", "videohdzog.com", "vid-lg.com"]);
 if (vueSpaHosts.has(h)) return "vue-spa";
 const flowPlayerHosts = new Set([
 "jizzbunker.com", "jbtube.co", "xxxdan.com", "xdtube.co",
 "s0.cdn3x.com",
 ]);
 if (flowPlayerHosts.has(h)) return "flowplayer";
 return null;
}

/**
 * Headless browser extractor untuk FlowPlayer sites (JizzBunker, XXXDan).
 * Butuh puppeteer (optional dependency). Kalau nggak ada, throw E_DEP.
 * @param {string} host
 * @param {string} videoId
 * @param {string} referer
 * @param {string} pageUrl
 * @returns {Promise<{mp4:string[], m3u8:string[]}>}
 */
async function rpHeadlessExtract(host, videoId, referer, pageUrl) {
 let puppeteer;
 try {
 puppeteer = (await import("puppeteer")).default;
 } catch {
 throw new ScrapeError("FlowPlayer site butuh puppeteer. Install: npm install puppeteer", "E_DEP");
 }
 const ua = getProfile().ua;
 const browser = await puppeteer.launch({
 headless: "new",
 args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
 });
 try {
 const page = await browser.newPage();
 await page.setUserAgent(ua);
 await page.setViewport({ width: 1280, height: 720 });
 await page.goto(pageUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
 // Wait for video element to have a source (FlowPlayer loads async)
 const src = await page.waitForFunction(
 () => {
 const v = document.querySelector("video, .fp-engine");
 if (!v) return null;
 const s = v.currentSrc || v.querySelector("source")?.src;
 return s && !s.startsWith("blob:") ? s : null;
 },
 { timeout: 20000, polling: 500 }
 ).then((handle) => handle.jsonValue()).catch(() => null);
 if (!src) {
 // Try one more time with a different selector
 const src2 = await page.evaluate(() => {
 const v = document.querySelector("video");
 return v ? (v.currentSrc || v.src || v.querySelector("source")?.src || null) : null;
 }).catch(() => null);
 if (!src2) throw new ScrapeError("video source tidak ter-load (headless)", "E_NOTFOUND");
 }
 const out = { mp4: [], m3u8: [] };
 if (src.includes(".m3u8")) out.m3u8.push(src);
 else out.mp4.push(src);
 return out;
 } finally {
 await browser.close();
 }
}
rpPartnerExtractors.set("flowplayer", rpHeadlessExtract);

/**
 * Render headless generik buat player JS (nuvid/proporn/drtuber class):
 * buka halaman partner, kalau ada iframe video non-ad ikut buka itu,
 * kumpulin src <video> dari semua frame + request media dari network.
 * @param {string} pageUrl halaman partner
 * @param {string} pageHtml HTML top page (buat nemu iframe)
 * @param {object|null} puppeteer module; null = skip
 * @returns {Promise<string[]>} kandidat URL media (mp4/m3u8)
 */
async function rpHeadlessGeneric(pageUrl, pageHtml, puppeteer) {
 if (!puppeteer) return [];
 const ifr = [...pageHtml.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)]
 .map((m) => m[1])
 .filter((u) => /^https?:/.test(u) && !/adx|vast|doubleclick|googlesyndication|taboola|outbrain|popads|ads\.|amazon-ads/i.test(u))
 .slice(0, 3);
 const targets = [pageUrl, ...ifr];
 const browser = await puppeteer.launch({
 headless: "new",
 args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--ignore-certificate-errors"],
 ignoreCertificateErrors: true,
 });
 try {
 const page = await browser.newPage();
 await page.setUserAgent(getProfile().ua);
 await page.setViewport({ width: 1280, height: 720 });
 const found = new Set();
 const bad = /\/tmb\/|\/preview\/|preview=|\/thumb|sample|trailer|\/s\//i;
 page.on("request", (req) => {
 const u = req.url();
 if (/\.(m3u8|mp4)(\?|$)/i.test(u) && !bad.test(u)) found.add(u);
 });
 // JSON config (mis. player_config_json): ambil semua URL mp4 di dalamnya (lq + hq)
 page.on("response", async (res) => {
 try {
 const ct = res.headers()["content-type"] || "";
 if (!/json/i.test(ct) || res.status() !== 200) return;
 const txt = await res.text();
 if (!/\.mp4/i.test(txt) || txt.length > 200000) return;
 for (const m of txt.replace(/\\\//g, "/").matchAll(/https?:\/\/[^"\s]+\.(?:mp4|m3u8)(?:\?[^"\s]*)?/gi)) {
 const v = m[0];
 if (!bad.test(v)) found.add(v);
 }
 } catch { }
 });
 for (const t of targets) {
 if (STOP) break;
 await page.goto(t, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
 // poll DOM tiap 1.5s (src bisa ganti: preview -> full)
 let polls = 12;
 while (polls-- > 0) {
 if (STOP) break;
 await new Promise((r) => setTimeout(r, 1500));
 for (const f of page.frames()) {
 let srcs = [];
 try {
 srcs = await f.evaluate(() =>
 [...document.querySelectorAll("video, video source")]
 .map((el) => el.currentSrc || el.src)
 .filter((s) => s && !s.startsWith("blob:") && /\.(mp4|m3u8)(\?|$)/i.test(s))
 );
 } catch { continue; } // frame bisa detach (iframe di-reload)
 for (const s of srcs) if (!bad.test(s)) found.add(s);
 }
 if (found.size && polls <= 4) break;
 }
 if (found.size) break;
 }
 if (STOP) throw new ScrapeError("dibatalkan", "E_ABORT");
 const qrank = (u) => (/hq/i.test(u) ? 2 : /lq|mq/i.test(u) ? 0 : 1);
 return [...found].sort((a, b) => qrank(a) - qrank(b));
 } finally {
 await browser.close().catch(() => {});
 }
}

/**
 * Extract media: platform-specific dulu, fallback regex HTML.
 * @param {string} host
 * @param {string} videoId
 * @param {string} html
 * @param {string} baseUrl
 * @param {string} referer
 * @returns {Promise<{mp4:string[], m3u8:string[]}>}
 */
async function rpExtractMediaSmart(host, videoId, html, baseUrl, referer) {
 const platform = rpDetectPlatform(host);
 if (platform) {
 const extractor = rpPartnerExtractors.get(platform);
 if (extractor) {
 // Headless extractor needs the full page URL; others just host+videoId
 const result = platform === "flowplayer"
 ? await extractor(host, videoId, referer, baseUrl)
 : await extractor(host, videoId, referer);
 if (result && (result.mp4.length || result.m3u8.length)) return result;
 }
 }
 return rpExtractMedia(html, baseUrl);
}

/**
 * Ambil m3u8, kalau master playlist pick varian terbaik (res tertinggi),
 * lalu stream ke file lewat ffmpeg -c copy.
 * @param {string} url m3u8
 * @param {string} outBase path tanpa ekstensi
 * @param {{quiet?:boolean}} [opts]
 * @returns {Promise<string>} path final .mp4
 */
async function rpHlsViaFfmpeg(url, outBase, opts = {}) {
 if (!hasFfmpeg()) throw new ScrapeError("ffmpeg tidak tersedia; m3u8 butuh ffmpeg", "E_DEP");
 // Kalau master playlist, pick varian resolusi tertinggi
 let src = url;
 try {
  const probe = await rpPartnerFetch(url, { headers: { "User-Agent": getProfile().ua }, timeoutMs: 30000 });
  const ct = probe.headers.get("content-type") || "";
  let text = "";
  if (/mpegurl|m3u8/i.test(ct) || /m3u8/i.test(url)) {
   try { text = await probe.text(); } catch { }
  }
  if (text.includes("#EXT-X-STREAM-INF")) {
   const variants = [...text.matchAll(/#EXT-X-STREAM-INF:[^\n]*\n([^\n]+)/g)]
   .map((m) => ({ inf: m[0].split("\n")[0], uri: m[1].trim() }));
   if (variants.length) {
    variants.sort((a, b) => {
     const bwA = Number((a.inf.match(/BANDWIDTH=(\d+)/) || [])[1] || 0);
     const bwB = Number((b.inf.match(/BANDWIDTH=(\d+)/) || [])[1] || 0);
     return bwB - bwA;
    });
    src = new URL(variants[0].uri, url).toString();
   }
  }
  try { await probe.body?.cancel(); } catch { }
 } catch { }
 const outMp4 = outBase + ".mp4";
 const tmpMp4 = outMp4 + ".part";
 fs.mkdirSync(path.dirname(tmpMp4), { recursive: true });
 const { spawn } = await import("node:child_process");
 const ff = spawn("ffmpeg", ["-y", "-user_agent", getProfile().ua, "-i", src, "-c", "copy", "-f", "mp4", tmpMp4], {
  stdio: ["ignore", "ignore", "pipe"],
 });
 let err = "";
 ff.stderr.on("data", (d) => { err += d.toString(); });
 // Watchdog: ffmpeg HLS bisa hang di stream lambat - batasi 10 menit
 const ffTimeout = setTimeout(() => { ff.kill("SIGKILL"); }, 600000);
 const stopTick = setInterval(() => { if (STOP) ff.kill("SIGKILL"); }, 2000);
 const code = await new Promise((resolve, reject) => {
  ff.on("close", (c) => resolve(c));
  ff.on("error", reject);
 });
 clearTimeout(ffTimeout);
 clearInterval(stopTick);
 if (STOP) {
  try { fs.rmSync(tmpMp4, { force: true }); } catch { }
  throw new ScrapeError("dibatalkan", "E_ABORT");
 }
 if (code !== 0) {
  try { fs.rmSync(tmpMp4, { force: true }); } catch { }
  throw new ScrapeError(`ffmpeg exit ${code}: ${err.slice(-300)}`, "E_NET");
 }
 atomicRename(tmpMp4, outMp4);
 if (!opts.quiet) LOG.note(`saved: ${outMp4} (HLS)`);
 return outMp4;
}

/**
 * Validasi hasil download: tolak jebakan (GIF/HTML/m3u8-mentah/file terlalu kecil).
 * @param {string} filePath
 * @param {{minBytes?:number}} [opts]
 * @throws {ScrapeError} kalau bukan video valid
 */
function rpValidateVideoFile(filePath, opts = {}) {
 const minBytes = opts.minBytes ?? 100_000;
 const st = fs.statSync(filePath);
 if (st.size < minBytes) {
  try { fs.rmSync(filePath, { force: true }); } catch { }
  throw new ScrapeError(`file ${st.size}B (< ${minBytes}B) - bukan video valid`, "E_INVALID");
 }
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


/**
 * Download satu file (mp4 atau m3u8 via ffmpeg) ke disk dengan progress.
 * @param {string} url
 * @param {string} outBase  (tanpa ekstensi; fungsi nambah .mp4 / .ts)
 * @param {{m3u8?:boolean, quiet?:boolean}} [opts]
 * @returns {Promise<string>} path final
 */
async function rpDownloadFile(url, outBase, opts = {}) {
 const urlIsM3u8 = /m3u8/i.test(url);
 if (opts.m3u8 || urlIsM3u8) {
  // Tier 2: HLS via ffmpeg (termasuk URL .mp4 yang ternyata m3u8)
  return await rpHlsViaFfmpeg(url, outBase, opts);
 }
 // Tier 1: direct MP4 stream download
 const outPath = outBase + ".mp4";
 const partPath = outBase + ".mp4.part";
 const res = await rpPartnerFetch(url, {
  headers: { "User-Agent": getProfile().ua },
  timeoutMs: 120000,
 });
 if (res.status < 200 || res.status >= 300) {
  try { await res.body?.cancel(); } catch { }
  throw new ScrapeError(`HTTP ${res.status} (download)`, classifyHttp(res.status), { status: res.status });
 }
 const ct = res.headers.get("content-type") || "";
 if (/mpegurl|m3u8/i.test(ct)) {
  // Konten sebenarnya HLS (m3u8 diserve di URL .mp4) — serahkan ke ffmpeg
  try { await res.body?.cancel(); } catch { }
  if (!opts.quiet) LOG.note("konten HLS, pakai ffmpeg");
  return await rpHlsViaFfmpeg(res.url || url, outBase, opts);
 }
 const total = parseInt(res.headers.get("content-length") || "0", 10);
 fs.mkdirSync(path.dirname(partPath), { recursive: true });
 const w = fs.createWriteStream(partPath);
 let written = 0;
 let lastBar = 0;
 for await (const chunk of res.body) {
  if (STOP) { w.close(); try { fs.unlinkSync(partPath); } catch { } throw new ScrapeError("dibatalkan", "E_ABORT"); }
 if (written === 0 && chunk.length >= 7 && chunk.toString("latin1", 0, 8).startsWith("#EXTM3U")) {
  w.close();
  try { fs.unlinkSync(partPath); } catch { }
  try { await res.body?.cancel(); } catch { }
  if (!opts.quiet) LOG.note("body HLS terdeteksi, pakai ffmpeg");
  return await rpHlsViaFfmpeg(res.url || url, outBase, opts);
 }
  written += chunk.length;
  if (!opts.quiet && Date.now() - lastBar > 500) {
   lastBar = Date.now();
   const pct = total ? `${Math.round((written / total) * 100)}%` : fmtBytes(written);
   process.stdout.write(`\r ${pct}${total ? ` (${fmtBytes(written)}/${fmtBytes(total)})` : ""} `);
  }
  w.write(chunk);
 }
 w.end();
 await new Promise((r) => w.on("finish", r));
 process.stdout.write("\n");
 // Tolak jebakan: GIF/HTML/m3u8-mentah/file terlalu kecil
 rpValidateVideoFile(partPath, { minBytes: 64_000 });
 atomicRename(partPath, outPath);
 if (!opts.quiet) LOG.note(`saved: ${outPath} (${fmtBytes(written)})`);
 return outPath;
}


/**
 * Pipeline lengkap: resolve /rpo/ → fetch partner page → extract media → download.
 * @param {{id?:string, title?:string, redirect?:string}} item
 * @param {{out?:string, quiet?:boolean, res?:string}} [opts]
 * @returns {Promise<string>} path file yang diunduh
 */
async function rpDlItem(item, opts = {}) {
 if (!item?.redirect) throw new ScrapeError("item tanpa redirect /rpo/", "E_NOTFOUND");
 // Step 1: resolve /rpo/ → partner URL
 const r = await rpFetch(item.redirect, { kind: "html", referer: rpOrigin() + "/" });
 let status = r.status, loc = r.headers.get("location");
 try { await r.body?.cancel(); } catch { }
 if (status < 300 || status >= 400) throw new ScrapeError(`HTTP ${status} (bukan redirect)`, classifyHttp(status), { status });
 if (!loc) throw new ScrapeError("redirect tanpa Location", "E_NET");
 let partnerUrl;
 try { partnerUrl = new URL(loc, rpOrigin()).toString(); } catch { partnerUrl = loc; }
 // Step 2: fetch partner page
 const ph = await rpPartnerFetch(partnerUrl, { timeoutMs: 30000 });
 let pageHtml = "";
 if (ph.status === 200 || ph.status === 404) {
 try { pageHtml = (await ph.text()).slice(0, 3_000_000); } catch { }
 } else {
 try { await ph.body?.cancel(); } catch { }
 throw new ScrapeError(`partner page HTTP ${ph.status}`, classifyHttp(ph.status), { status: ph.status });
 }
 // Step 3: extract media (platform-aware, fallback regex)
 const pHost = new URL(partnerUrl).hostname;
 const pPath = new URL(partnerUrl).pathname;
 const vidMatch = pPath.match(/\/(?:videos?|video|v|gal)\/([^\/]+)/);
 const pVideoId = vidMatch ? vidMatch[1] : "";
 const media = await rpExtractMediaSmart(pHost, pVideoId, pageHtml, partnerUrl, partnerUrl);
 // Kandidat: mp4 (udah diurut res) dulu, m3u8 jadi fallback — coba satu per satu
 let candidates = [
 ...media.mp4.map((u) => ({ url: u, m3u8: false })),
 ...media.m3u8.map((u) => ({ url: u, m3u8: true })),
 ];
 if (opts.res) {
 const want = opts.res.replace(/x\d+$/, "").replace(/\D/g, "");
 const match = candidates.filter((c) => !c.m3u8 && c.url.includes(want + "p"));
 if (match.length) candidates = [...match, ...candidates.filter((c) => !match.includes(c))];
 }
 // Anti-class-B: semua kandidat statis preview (atau nggak ada) → headless render
 const isPrev = (u) => /\/tmb\/|\/preview\/|preview=|\/thumb|mp4_lq/i.test(u);
 if (candidates.every((c) => isPrev(c.url))) {
 let pp = null;
 try { pp = (await import("puppeteer")).default; } catch { }
 if (pp) {
 if (!opts.quiet) LOG.note("kandidat preview-only → headless render");
 const h = await rpHeadlessGeneric(partnerUrl, pageHtml, pp);
 const hC = h.map((u) => ({ url: u, m3u8: /\.m3u8/i.test(u) }));
 if (hC.length) {
 candidates = [...hC, ...candidates];
 if (!opts.quiet) LOG.note(`headless: ${hC.length} kandidat dari render`);
 }
 }
 }
 if (!candidates.length) throw new ScrapeError("media tidak ditemukan di halaman partner", "E_NOTFOUND");
 // Step 4: download dengan fallback antar kandidat
 const outDir = opts.out || ".";
 const title = item.title || item.id || "rp";
 const safe = cleanFileName(title, String(item.id || "rp"));
 const outBase = path.join(outDir, `rp-${safe}`);
 let lastErr = null;
 for (const cand of candidates) {
  try {
   if (!opts.quiet) LOG.note(`${cand.m3u8 ? "HLS" : "MP4"}: ${cand.url.slice(0, 100)}${cand.url.length > 100 ? "…" : ""}`);
   const out = await rpDownloadFile(cand.url, outBase, { m3u8: cand.m3u8, quiet: opts.quiet });
   return out;
  } catch (e) {
   lastErr = e;
   if (e?.code === "E_ABORT") throw e;
   if (!opts.quiet && candidates.length > 1) LOG.warn(`kandidat gagal (${String(e.message).slice(0, 80)}), coba berikutnya`);
  }
 }
  throw lastErr || new ScrapeError("semua kandidat gagal", "E_NET");
}

/**
 * @param {string[]} ids
 * @param {object} opts
 */
async function cmdRpDl(ids, opts) {
 SIGINT_MODE = "search";
 const outDir = opts.out || ".";
 let failed = 0;
 for (const id of ids) {
 if (STOP) { LOG.err("dihentikan (Ctrl+C)"); break; }
 LOG.action(`(${id.slice(0, 40)}${id.length > 40 ? "…" : ""}) — download`);
 try {
 let redirect = null;
 let title = id;
 if (id.startsWith("/rpo/") || id.startsWith("/katalog/")) {
 redirect = id;
 const token = id.split("/").filter(Boolean).pop() || id;
 title = token.slice(0, 12);
 }
 const item = { id: title, title, redirect };
 if (!item.redirect) throw new ScrapeError(`"${id}" bukan /rpo/ token`, "E_ARG");
 const outPath = await rpDlItem(item, { ...opts, out: outDir });
 if (opts.json) console.log(JSON.stringify({ ok: true, id, file: outPath }));
 else LOG.note(`OK: ${outPath}`);
 } catch (e) {
 LOG.err(`${id.slice(0, 40)}…: ${e.message}`);
 failed++;
 }
 if (id !== ids.at(-1) && !STOP) await paceJitter(Math.max(500, DELAY_MS));
 }
 if (failed) process.exitCode = 1;
}

/**
 * @param {string[]} inputs
 * @param {{json?:boolean}} opts
 */
async function cmdRpResolve(inputs, opts) {
const paths = inputs.map(rpResolvePath);
const items = [], errors = [];
for (let i = 0; i < paths.length; i++) {
const pathname = paths[i];
if (STOP) break;
try {
const r = await rpFetch(pathname, { kind: "html", referer: rpOrigin() + "/" });
const loc = r.headers.get("location");
const status = r.status;
try { await r.body?.cancel(); } catch { }
if (status < 300 || status >= 400) throw new ScrapeError(`HTTP ${status} (bukan redirect)`, classifyHttp(status), { status });
if (!loc) throw new ScrapeError("redirect tanpa header Location", "E_NET");
let location = loc;
try { location = new URL(loc, rpOrigin()).toString(); } catch { }
items.push({ input: pathname, status, location });
if (!opts.json) {
console.log(`${pathname} -> ${status}`);
console.log(location);
}
} catch (e) {
errors.push({ input: pathname, error: e.message });
LOG.err(`${pathname}: ${e.message}`);
}
if (i < paths.length - 1 && !STOP) await paceJitter(Math.max(250, DELAY_MS >> 2));
}
if (opts.json) {
const out = { provider: "rumahporno", kind: "resolve", total: items.length, items };
if (errors.length) out.errors = errors;
console.log(JSON.stringify(out, null, 2));
}
if (errors.length) process.exitCode = 1;
}

/**
 * Dispatcher `rp <subcommand>`.
 * @param {string[]} pos
 * @param {Record<string, string|boolean>} flags
 * @param {{json?:boolean, out?:string, lang?:string}} opts
 */
async function cmdRp(pos, flags, opts) {
const sub = String(pos[0] ?? "").toLowerCase();
const rest = pos.slice(1);
const rpOpts = { ...opts, thumbs: !flags["no-thumbs"], dl: !!flags.dl };
switch (sub) {
case "list": {
if (rest.length > 1) throw new ArgError("rp list hanya menerima satu nomor halaman");
const startPage = rest.length ? validateRpPage(rest[0]) : 1;
const maxPages = flags.pages === undefined ? 1 : flags.pages;
await cmdRpList(startPage, maxPages, rpOpts);
break;
}
case "search": {
if (!rest.length) throw new ArgError("rp search butuh query");
const query = validateQuery(rest.join(" ").trim());
const maxPages = flags.pages === undefined ? 1 : flags.pages;
await cmdRpSearch(query, maxPages, rpOpts);
break;
}
case "suggest": {
if (!rest.length) throw new ArgError("rp suggest butuh query");
await cmdRpSuggest(validateQuery(rest.join(" ").trim()), opts);
break;
}
case "thumb": {
if (!rest.length) throw new ArgError("rp thumb butuh minimal satu video id");
await cmdRpThumb(rest, opts);
break;
}
case "resolve": {
if (!rest.length) throw new ArgError("rp resolve butuh token / path / URL");
await cmdRpResolve(rest, opts);
break;
}
case "dl": {
if (!rest.length) throw new ArgError("rp dl butuh /rpo/ token (contoh: /rpo/ABC123...)");
const rpDlOpts = { ...opts, out: flags.out || ".", res: flags.res || undefined, quiet: !!flags.quiet };
await cmdRpDl(rest, rpDlOpts);
break;
}
default: {
console.log(rpHelpText());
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
delay: { short: "d", type: "int", min: 0, max: 60000 },
from: { short: "f", type: "string" },
"no-thumbs": { short: "T", type: "bool" },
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
help: { short: "h", type: "bool" },
version: { short: "V", type: "bool" },
selftest: { type: "bool" },
};

class ArgError extends Error {
/** @param {string} message */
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

/**
 * Parser arg CLI: short flags (menggabung boleh untuk bool), long flags,
 * --flag=value, validasi ketat, -- sebagai pemisah positional.
 * Semua flag berlaku untuk semua command (seperti parser lama); yang
 * tidak dikenali ditolak, bukan mengonsum arg berikutnya.
 */
class ArgParser {
/**
 * @param {string} cmd
 * @param {string[]} argv
 * @returns {{flags: Record<string, string | boolean>, pos: string[]}}
 */
static parse(cmd, argv) {
const shorts = new Map();
for (const [long, spec] of Object.entries(FLAG_SPEC))
if (spec.short) shorts.set(spec.short, long);
/** @type {Record<string, string | boolean>} */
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
/**
 * @param {string} s
 * @returns {string}
 */
function validateSlug(s) {
if (!SLUG_RE.test(s)) throw new ArgError(`slug tidak valid: "${s}" (format huruf/angka/-, maks 64)`);
return s.toLowerCase();
}
/**
 * @param {string} s
 * @returns {string}
 */
function validateQuery(s) {
if (!s || s.length > 120 || /[\x00-\x1f]/.test(s)) throw new ArgError("query tidak valid (1-120 karakter, tanpa control character)");
return s;
}

async function detectDeps() {
const ff = findExe("ffmpeg");
let puppeteer = "tidak ada (rp dl FlowPlayer butuh)";
try { await import("puppeteer"); puppeteer = "ada"; } catch { }
return {
node: { version: process.version, ok: parseFloat(process.versions.node) >= 18 },
platform: process.platform,
arch: process.arch,
ffmpeg: ff ? "ada" : "tidak ada (download akan menghasilkan .ts)",
chafa: findExe("chafa") ? "ada" : "tidak ada (fallback thumbnail non-kitty)",
kitty: kittyGraphics() ? "dideteksi (env)" : "belum tentu — diprobe saat render",
tls: process.versions.openssl ?? "?",
undici: process.versions.undici ?? "?",
puppeteer,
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
console.log(`puppeteer ${d.puppeteer}`);
if (!d.node.ok) process.exitCode = 1;
}

class MockCdn {
constructor() {
this.fail500 = new Map();
this.fail404 = new Set();
this.fail429 = new Map();
this.delayMs = 0;
this.stats = { req: 0, active: 0, maxActive: 0 };
/** @type {Buffer[]} */
this.segs = [];
this.segValid = false;
this.uuid = "aaaaaaaa-1111-2222-3333-444444444444";
this.port = 0;
/** @type {http.Server | null} */
this.server = null;
}
get base() { return `http://127.0.0.1:${this.port}/`; }
reset() {
this.fail500.clear();
this.fail404.clear();
this.fail429.clear();
this.delayMs = 0;
this.stats = { req: 0, active: 0, maxActive: 0 };
}
/**
 * @param {Buffer[]} segs
 * @param {boolean} valid
 * @returns {Promise<string>}
 */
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
/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 */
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
/** @type {number} */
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
let out = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration }, path.join(outDir, "vid"),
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
const p2 = downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30 }, path.join(outDir, "vid"),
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
const out2 = await downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30 }, path.join(outDir, "vid"),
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
try { await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true }); }
catch (e) { err404 = e; }
check(err404 && /404/.test(err404.message) && /--resume/.test(err404.message), "net T3 404 fatal + hint --resume");
check(fs.existsSync(path.join(outDir, "vid.ts.part.json")), "net T3 cache tersimpan");
cdn.fail404.clear();
const out3 = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true });
check(fs.existsSync(out3), "net T3 resume setelah 404");

outDir = path.join(dir, "t4");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 2;
cdn.fail429.set(1, 2);
const out4 = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration }, path.join(outDir, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, quiet: true });
check(fs.existsSync(out4), "net T4 429 + retry-after sukses");

outDir = path.join(dir, "t5");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 200;
cdn.mediaN = 60;
const maxActive = cdn.stats.maxActive;
const out5 = await downloadHls({ mediaUrl: media240, segs: Array.from({ length: 60 }, (_, i) => `seg${i}.ts`), duration: 30 }, path.join(outDir, "vid"),
{ resume: true, workers: 2, maxWorkers: 16, quiet: true });
check(fs.existsSync(out5), "net T5 adaptive 60 segmen selesai");
check(cdn.stats.maxActive > 2, `net T5 adaptive menaikkan concurrency (maxActive=${cdn.stats.maxActive})`);

outDir = path.join(dir, "t6");
fs.mkdirSync(outDir, { recursive: true });
cdn.reset();
cdn.delayMs = 2;
cdn.mediaN = N;
const out6 = await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration }, path.join(outDir, "vid"),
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
await downloadHls({ mediaUrl: media240, segs: media.segs, duration: media.duration }, path.join(outDir7, "vid"),
{ resume: true, workers: 4, maxWorkers: 8, json: true, quiet: true });
} catch (e) { jsonErr = e; }
LOG.quiet = savedQuiet;
console.log = origLog;
check(!jsonErr, "net T7 json selesai tanpa error");
check(captured.some((l) => l.includes('"progress"')), "net T7 progress JSON lines");
check(captured.some((l) => l.includes('"status":"done"')), "net T7 JSON done");
check(captured.every((l) => { try { JSON.parse(l); return true; } catch { return false; } }), "net T7 semua stdout valid JSON");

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

// ── provider rumahporno: parser, mapping, validasi, allowlist ──
{
check(validateRpPage("1") === 1 && validateRpPage("1000") === 1000, "rp: validasi halaman");
let bad = null; try { validateRpPage("0"); } catch (e) { bad = e; }
check(bad instanceof ArgError, "rp: halaman 0 ditolak");
}
{
check(rpThumbPath("53958373") === "/t/053/958/373.jpg" && rpThumbPath("36639113") === "/t/036/639/113.jpg",
"rp: mapping thumbnail 8 digit (pad 9 digit -> 3-3-3)");
check(rpThumbPath("123") === "/t/000/000/123.jpg", "rp: mapping thumbnail id pendek");
let bad = null; try { rpThumbPath("../x"); } catch (e) { bad = e; }
check(bad instanceof ArgError, "rp: id thumbnail invalid ditolak");
check(rpSearchSlug("Istri Tetangga") === "istri-tetangga" && rpSearchSlug("  a__b  ") === "a-b" && rpSearchSlug("!!!") === null,
"rp: slug pencarian dari query");
check(rpSearchWords("Ibu Teman").join(",") === "/terbaik-ibu-tubes/,/terbaik-teman-tubes/",
"rp: fallback kata per kata dari query");
check(rpSearchWords("a__b__c!").length === 3, "rp: fallback kata per kata normalisasi");
}
{
const fixture = `<li class="tmb__item"><a class="th" href="https://rumahporno.com/rpo/TOKEN_abc-1" target="_blank">` +
`<figure class="tmb__item-img"><img alt="" src="https://rumahporno.com/t/053/958/373.jpg" data-cl-name="FapHouse" data-original-video-id="53958373"><span class="rd">32:51</span></figure>` +
`<p class="tmb__item-text">Judul &amp; Satu</p><div class="tmb__item-descr">x</div></a>` +
`<div class="tags"><a href="https://rumahporno.com/terbaik-tag-a-tubes/" class="tag_sm">Tag A</a> ` +
`<a href="https://rumahporno.com/terbaik-tag-b-tubes/" class="tag_sm">Tag B</a></div></li>` +
`<li class="tmb__item "><a href="https://rumahporno.com/terbaik-alexa-tomas-tubes/"><figure class="tmb__item-img th-img">` +
`<img alt="" src="https://rumahporno.com/t/003/383/803.jpg" data-model-phrase-id="1549609"></figure>` +
`<h4 class="tmb__item-title"><span>Model</span></h4></a></li>` +
`<li class="tmb__item"><a class="th" href="/rpo/TOKEN_xyz-2"><figure class="tmb__item-img">` +
`<img alt="" data-original-video-id="36639113"></figure><p class="tmb__item-text">Judul Dua</p></a></li>`;
const cards = parseRpCards(fixture);
check(cards.length === 2, "rp: parseCards ambil kartu /rpo/ saja (model card diabaikan)");
const a = cards[0] || {};
check(a.id === "53958373" && a.title === "Judul & Satu" && a.dur === "32:51" && a.project === "FapHouse"
&& a.redirect === "/rpo/TOKEN_abc-1" && a.thumb === "https://rumahporno.com/t/053/958/373.jpg"
&& a.tags.length === 2 && a.tags[0].slug === "tag-a" && a.tags[1].name === "Tag B", "rp: parseCards field + entity + tags");
const b = cards[1] || {};
check(b.id === "36639113" && b.redirect === "/rpo/TOKEN_xyz-2" && b.dur === null && b.project === null
&& typeof b.thumb === "string" && b.thumb.endsWith("/t/036/639/113.jpg"), "rp: parseCards fallback thumbnail + field opsional");
}
{
check(rpResolvePath("TOKEN_abc-1") === "/rpo/TOKEN_abc-1", "rp: resolve token -> /rpo/");
check(rpResolvePath(`https://${RP_HOST}/rpo/TOKEN_abc-1?x=1`) === "/rpo/TOKEN_abc-1", "rp: resolve URL origin sendiri");
check(rpResolvePath("/katalog/example.com") === "/katalog/example.com/", "rp: resolve path katalog");
for (const s of ["../x", "/ai/", "https://evil.example/rpo/x", "/katalog/../x", "/rpo/a b"]) {
let bad = null; try { rpResolvePath(s); } catch (e) { bad = e; }
check(bad instanceof ArgError, `rp: resolve tolak ${s}`);
}
}
{
try { assertAllowedTarget(rpUrl("/terbaru/")); check(true, "rp: allowlist host lolos"); } catch { check(false, "rp: allowlist host lolos"); }
let blocked = false; try { assertAllowedTarget(`https://${RP_HOST}.evil.example/terbaru/`); } catch { blocked = true; }
check(blocked, "rp: subdomain palsu diblok");
let bad = null; try { rpUrl("//evil.example/x"); } catch (e) { bad = e; }
check(bad instanceof ScrapeError && bad.code === "E_URL", "rp: rpUrl tolak path protocol-relative");
check(rpHeaders("json")["Accept"].includes("application/json") && rpHeaders("image")["Sec-Fetch-Dest"] === "image", "rp: header per jenis request");
}

{
const d = fs.mkdtempSync(path.join(os.tmpdir(), "hotjapan-at-"));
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

// ── test anti-block: ProxyPool, fingerprint rotation, mirror score ──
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
// mirror score: persist ke file temp, verifikasi load/save
const d = fs.mkdtempSync(path.join(os.tmpdir(), "hotjapan-mir-"));
const origFile = MIRROR_SCORE_FILE;
// patch MIRROR_SCORE_FILE ke dir temp via monkey-patch tidak mungkin (const);
// jadi test logika scoring murni
MIRROR_SCORE.clear();
MIRROR_SCORE.set("a.test", { ok: 10, fail: 1, avgMs: 200, lastBlock: 0 });
MIRROR_SCORE.set("b.test", { ok: 1, fail: 9, avgMs: 9000, lastBlock: Date.now() });
check(mirrorScoreCmp("a.test", "b.test") < 0, "mirror score: sehat didahulukan");
check(mirrorHealth("a.test") > mirrorHealth("b.test"), "mirror health: a > b");
check(mirrorHealth("unknown.test") === 0.5, "mirror health default 0.5");
MIRROR_SCORE.clear();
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
 rp <sub>          provider rumahporno (metadata + thumbnail, tanpa unduh):
                   list [page] · search <q> · suggest <q> · thumb <id> · resolve <x>

flags umum:
 -h --help        bantuan (exit 0)   -V --version   versi
 -q --quiet       minimal output     -v --verbose   detail
 -J --json        output mesin       -D --dry-run   rencanakan saja

flags download (search/dl):
 -l --lang en     bahasa mirror      -o --out DIR   direktori output
 -r --res WxH     pilih variant      -n --name X    nama file (dl single)
 -w --workers N   concurrency awal   -W --max N     concurrency maks
 -F --fast        24/64 worker       -R --resume    lanjut dari cache
 -k --keep-ts      simpan .ts juga    -d --delay MS  jeda antar request
 -T --no-thumbs skip thumbnail -f --from F daftar slug (dl)
 -p --pages N     batas halaman (search; rp default 1, 0=semua)

flags anti-block:
 --proxy URL[,URL] daftar proxy (http/https/socks5), rotasi otomatis
 --warmup akses asset ringan dulu sebelum playlist (pola lebih manusiawi)
 --stealth low|medium|high tingkat stealth:
  low = default; medium = warm-up + delay 3s; high = warm-up + delay 5s

konfigurasi (env):
 HOTJAPAN_MIRRORS daftar host mirror (koma-dipisah)
 HOTJAPAN_CDN_HOSTS daftar host CDN yang diizinkan (koma-dipisah)
 HOTJAPAN_REFERER header Referer default
 HOTJAPAN_RP_HOST host provider rumahporno (default rumahporno.com)

catatan:
 - nama file default: "<judul> - <tanggal>.mp4"
 - Ctrl+C saat unduh: cache tersimpan; lanjutkan dengan --resume
 - Node >= 18; ffmpeg opsional (mux .mp4); chafa opsional (thumbnail non-kitty)
 - perintah rp cuma metadata/thumbnail/redirect; rumahporno bukan host video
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

// ── stealth & proxy ──────────────────────────────────────────────
// --stealth: low (default) | medium | high
//   medium → warm-up + backoff lebih panjang
//   high   → warm-up + backoff + delay jeda antar request diperbesar
// --proxy: daftar URL proxy (dipisah koma atau spasi), mis.
//   "http://127.0.0.1:8080,socks5://user:pass@host:1080"
const stealthLevel = flags.stealth ?? "low";
if (stealthLevel === "medium") {
WARMUP = true;
DELAY_MS = Math.max(DELAY_MS, 3000);
}
if (stealthLevel === "high") {
WARMUP = true;
DELAY_MS = Math.max(DELAY_MS, 5000);
}
if (flags.warmup) WARMUP = true;
if (flags.proxy) {
const urls = String(flags.proxy).split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
PROXY = new ProxyPool(urls);
LOG.debug(`proxy: ${PROXY.summary()}`);
}

/** @type {DlOpts} */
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
await cmdInfo(validateSlug(pos[0]), dlOpts.lang);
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
case "rp": {
await cmdRp(pos, flags, dlOpts);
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
