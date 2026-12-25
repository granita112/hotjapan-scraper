# hotjapan-scraper

Scraper HLS single-file pake Node.js. Unduh video dari playlist `.m3u8`,
pilih resolusinya, terus di-mux ke mp4 via ffmpeg. Nggak pake dependency
wajib — asalnya Node >= 18.

> **18+ · tanggung jawab pengguna.** Tool ini ngehandle konten dewasa
> (bokep / JAV). Dipasang **untuk pemakaian pribadi / riset**, bukan buat
> redistribusi, komersialisasi, atau melanggar hak pihak ketiga. Kamu yang
> bertanggung jawab penuh atas pemakaian dan atas kepatuhan sama ToS tiap
> situs + hukum di yurisdiksimu. Gunakan dengan bijak.

Jalan langsung:

```sh
node hotjapan-scraper.mjs --help
```

## Cara pake

```sh
node hotjapan-scraper.mjs info <slug>        # detail video
node hotjapan-scraper.mjs search "kata"       # cari, terus pilih
node hotjapan-scraper.mjs dl <slug>           # unduh
node hotjapan-scraper.mjs dl <slug> --resume  # lanjut yang putus
```

Flag lengkap di `--help`. Yang sering kepake:

- `--res 1280x720` — pilih variant
- `--out DIR` / `--name X` — tentuin tempat & nama file
- `--workers N` — concurrency download
- `--keep-ts` — simpan .ts-nya juga
- `--no-thumbs` / `-T` — matiin thumbnail inline di terminal
- `--json` — output mesin
- `--dry-run` — cuma rencana, nggak unduh

## UX interaktif (v2.7.0+)

Di terminal (TTY), semua provider (`kb`, `xh`, `js`, `bi`, `rt`, `xv`,
plus `missav`) nampilin **thumbnail inline** di `list`, `search`, dan
`info`. Thumbnail dirender pakai kitty graphics kalau didukung, fallback
ke `chafa`. Matiin dengan `-T` / `--no-thumbs`.

`list` / `search` juga langsung masuk **picker interaktif** setelah scan
selesai — atau setelah scan dihentikan dengan Ctrl+C (hasil yang sudah
terkumpul tetap bisa dipilih). Alur picker:

- Pilih nomor: single (`1`) atau batch (`1,3,5` / `1-5`), kosong = keluar.
- Pilih kualitas sebelum batch download:
  - `bi`, `xh`, `rt` & `xv`: menu dinamis dari master m3u8 (mis.
    480x854/720x1280, 144p–2160p, 240p–1080p); default 720p.
  - `kb` & `js`: opsi default (kualitas asli video).
- Ctrl+C saat download menghentikan batch dan **kembali ke picker**.
- Output non-TTY (pipe/redirect) dan `-J/--json` tetap kompatibel:
  TSV/JSON tanpa thumbnail/gambar.

## Provider kingbokep.tv

Selain hotjapan, ada provider bokep Indo `kingbokep.tv` lewat subcommand `kb`.
Ini site Indo yang besar dalam satu situs (bukan jaringan partner) dan
**bisa unduh video full** via `m3u8` VOD. Semua request lewat DoH
(Cloudflare/DNS-Google) + `node:https` langsung ke IP, karena site bokep Indo
kena DNS-sinkhole lokal (`internetpositif.ioh.co.id`).

```sh
node hotjapan-scraper.mjs kb list [page] [--pages N] [--cat <slug>]
node hotjapan-scraper.mjs kb search "kata" [--pages N]
node hotjapan-scraper.mjs kb info <slug>
node hotjapan-scraper.mjs kb dl <slug> [...] [-o DIR] [-w N]
```

- `kb list` ambil video terbaru dari beranda; `--cat <slug>` filter kategori
  (mis. `indonesia`); `--pages N` (0 = semua, maks 100).
- `kb search` pakai pencarian site `?keyword=` (server-side; hasil bisa >0).
- `kb info <slug>` nampilin metadata VideoObject: judul, durasi, m3u8, thumb,
  tanggal upload.
- `kb dl <slug>` unduh video full: ambil m3u8 (VOD) dari halaman video,
  segment `.ts` diunduh paralel, lalu di-mux ke `.mp4` via `ffmpeg -f concat`.
- `-J/--json` output mesin (list/search/info); default human-readable.
- `-o/--out DIR` tempat simpan (default `.`); `-w/--workers N` concurrency
  segment (default 8); `-k/--keep-ts` simpan segment `.ts` juga.
- Validasi hasil: tolak file < 64KB / GIF / HTML / m3u8-mentah (jebakan).
- Butuh `ffmpeg` terpasang buat `kb dl`.
## Provider xhamster.com

Provider `xhamster.com` (JAV/global) lewat subcommand `xh`. **Bisa unduh
video full** via m3u8 multi-variant (144p-2160p, AV1+AAC) yang ada di
halaman video (konfigurasi JSON `sources`). Fetch langsung `node:https`
(header browser; XHamster tidak kena DNS-sinkhole lokal, jadi tanpa DoH).

```sh
node hotjapan-scraper.mjs xh list [page] [--pages N] [--cat <slug>]
node hotjapan-scraper.mjs xh search "kata" [--pages N]
node hotjapan-scraper.mjs xh info <id|slug|url>
node hotjapan-scraper.mjs xh dl <id|slug|url> [-o DIR] [--res WxH]
```

- `xh list` video populer (pencarian kosong); `--cat <slug>` filter kategori
(mis. `japanese`) via `/categories/<cat>`.
- `xh search` pakai `/search/videos?k=<q>` (server-side, berpaginasi `&p=N`).
- `xh info` nampilin judul, durasi, master m3u8; target bisa id polos
(`xh...`), slug penuh, atau URL - id polos di-redirect 301 ke slug penuh.
- `xh dl` unduh video full: pilih variant m3u8 (default 720p; `--res 1920x1080`
  untuk 1080p), ffmpeg mengambil segmennya langsung -> `.mp4`. Di mode
  interaktif, varian kualitas yang tersedia ditampilkan sebelum unduh.
- Endpoint `/movies/<id>/download/` dikunci Cloudflare, tapi CDN m3u8-nya
  (`video*.xhcdn.com`) terbuka - itulah yang dipake.
- Validasi hasil sama kayak `kb`; butuh `ffmpeg` terpasang.

## Provider jsubindo.xyz

Provider JAV Sub Indo `jsubindo.xyz` lewat subcommand `js`. **Bisa unduh
video full** via m3u8 VOD (katalog ~391 judul JAV full, satu playlist per
video). Fetch langsung `node:https` dengan header browser (site tidak kena
DNS-sinkhole lokal, jadi tanpa DoH).

```sh
node hotjapan-scraper.mjs js list [page] [--pages N]
node hotjapan-scraper.mjs js search "kata" [--pages N]
node hotjapan-scraper.mjs js info <kode|url>
node hotjapan-scraper.mjs js dl <kode|url> [...] [-o DIR] [-w N] [-k]
```

- `js list` video terbaru dari beranda (`/page/N`); default `--pages N`
  (0 = semua, maks 100). Total ~391 video.
- `js search` pakai `/search.php?s=<q>` (server-side).
- `js info` nampilin judul, durasi, jumlah segmen, dan URL m3u8 dari halaman
  `/embed/<kode>`.
- `js dl` unduh video full: ambil ulang halaman embed (tanda tangan m3u8
  berbasis waktu, jadi selalu fresh), parse playlist VOD, unduh segmen `.ts`
  paralel (`-w N`, default 8), lalu di-mux ke `.mp4` via `ffmpeg -f concat`.
- `-k/--keep-ts` simpan segmen `.ts`; `-o/--out DIR` tempat simpan; `-J/--json`
  output mesin.
- Validasi hasil sama kayak `kb` (tolak file < 64KB / GIF / HTML / m3u8
  mentah); butuh `ffmpeg` terpasang.

## Provider bokepi.tv

Provider bokep Indo `bokepi.tv` lewat subcommand `bi`. **Bisa unduh video
full** dengan resolve embed `vidara.to` -> master m3u8 multi-variant
(480x854 / 720x1280) -> segmen paralel -> `ffmpeg`. Fetch langsung
`node:https` (tanpa DoH).

```sh
node hotjapan-scraper.mjs bi list [page] [--pages N] [--cat <slug>]
node hotjapan-scraper.mjs bi search "kata" [--pages N]
node hotjapan-scraper.mjs bi info <slug|url>
node hotjapan-scraper.mjs bi dl <slug|url> [...] [-o DIR] [-w N] [--res WxH] [-k]
```

- `bi list` video terbaru; `--cat <slug>` filter kategori (mis.
  `bokep-indo`, `bokep-jilbab`, `bokep-jepang`) via `/videos/<cat>/`.
- `bi search` pakai `/?s=<q>` (WordPress search, berpaginasi `/page/N/?s=`).
- `bi info` nampilin judul, durasi, embed URL, dan master m3u8; slug boleh
  slug polos (`...-224320`) atau URL lengkap.
- `bi dl` unduh video full: halaman video -> iframe `vidara.to/e/<kode>` ->
  `POST /api/stream` -> master m3u8 -> pilih variant (`--res WxH`, default
  720p; di mode interaktif daftar varian ditampilkan sebelum unduh) ->
  segmen `.woff` (isinya MPEG-TS) diunduh paralel -> `ffmpeg -f concat` ->
  `.mp4` valid.
- `-w N` concurrency segmen (default 8); `-k/--keep-ts` simpan segmen;
  `-o/--out DIR` tempat simpan; `-J/--json` output mesin.
- Embed yang pakai host selain `vidara.to` (mis. `ystream.id`) ditolak
  dengan pesan `embed tidak didukung: <host>`.
- Validasi hasil sama kayak `kb`; butuh `ffmpeg` terpasang.

## Provider redtube.com (barat)

Provider Barat/umum `redtube.com` lewat subcommand `rt`. **Bisa unduh
video full** via HLS multi-variant (240p–1080p). Halaman video menyimpan
endpoint HLS bertoken base64 di `mainRoll.mediaDefinition`
(`"format":"hls","videoUrl":"/media/hls?s=<token>"`). Endpoint itu
(dengan UA browser + Referer halaman video) mengembalikan JSON daftar
master `m3u8` per kualitas; master-nya berisi satu `#EXT-X-STREAM-INF` +
URI variant relatif (di-resolve terhadap URL master, query tanda tangan
dijaga). Token HLS kadaluarsa, jadi diambil fresh tiap kali download.
Segmen `.ts` variant yang dipilih diunduh paralel di Node (`node:https`),
lalu di-concat `ffmpeg` dari file lokal -> `.mp4` valid, jadi nggak depend
ke DNS system. Kalau DNS lokal nge-sinkhole
`redtube.com` / CDN-nya (`internetpositif.ioh.co.id`), fetch otomatis
fallback ke DoH (Cloudflare/Google) + connect-to-IP dengan SNI — pola
yang sama kayak `kb`.

```sh
node hotjapan-scraper.mjs rt list [page] [--pages N]
node hotjapan-scraper.mjs rt search "kata" [--pages N]
node hotjapan-scraper.mjs rt info <id|url>
node hotjapan-scraper.mjs rt dl <id|url> [...] [-o DIR] [--res WxH]
```

- `rt list` video terbaru via `/newest` (halaman 2+ = `/newest?page=N`).
- `rt search` pakai `/?search=<q>&page=N` (server-side).
- `rt info <id|url>` nampilin judul, durasi, master m3u8, daftar variant,
 dan thumb; target bisa id angka polos atau URL lengkap.
- `rt dl` unduh video full: ambil token HLS fresh -> daftar variant
 (240p/480p/720p/1080p) -> pilih variant (`--res WxH`, default 720p; menu
 kualitas muncul di mode interaktif) -> segmen `.ts` paralel -> `ffmpeg`
 concat lokal -> `.mp4`.
- `-o/--out DIR` tempat simpan; `-w N` concurrency segmen (default 8);
 `-k/--keep-ts` simpan segmen; `-J/--json` output mesin; validasi hasil
 sama kayak `kb`. Butuh `ffmpeg` terpasang.

- Anti-block auto-maks (tanpa flag): deteksi WAF/antibot/JS-challenge
 (`E_BLOCKED` + hint), warm-up host + delay stealth, rotasi fingerprint,
 dan headless fallback (playwright/puppeteer opsional) nyala sendiri.
 `--proxy` (opsional) buat rotasi IP; `--headless off` buat matikan
 fallback. Detail di bagian Anti-block.

## Provider xvideos.com (barat)

Provider Barat/umum `xvideos.com` lewat subcommand `xv`. **Bisa unduh
video full** via master `m3u8` multi-variant (250p–1080p) yang tertanam di
halaman video (`https://hls-cdn77.xvideos-cdn.com/<signed>/<uuid>/
hls.m3u8`, URL bertanda tangan yang memuat expiry). Link MP4 langsung
403, tapi rantai m3u8-nya jalan; master di-refetch fresh tiap download
karena token kadaluarsa. Segmen `.ts` variant yang dipilih diunduh
paralel di Node (`node:https`), lalu di-concat `ffmpeg` dari file lokal
-> `.mp4` valid, jadi nggak depend ke DNS system. Kalau DNS lokal
nge-sinkhole `xvideos.com` / CDN-nya (`internetpositif.ioh.co.id`),
fetch otomatis fallback ke DoH (Cloudflare/Google) + connect-to-IP
dengan SNI — pola yang sama kayak `kb`.

```sh
node hotjapan-scraper.mjs xv list [page] [--pages N]
node hotjapan-scraper.mjs xv search "kata" [--pages N]
node hotjapan-scraper.mjs xv info <kode|path|url>
node hotjapan-scraper.mjs xv dl <kode|path|url> [...] [-o DIR] [--res WxH]
```

- `xv list` video baru beranda (halaman 2+ = `/new/<n>`).
- `xv search` pakai `/?k=<q>` (server-side; `&p=N` berpaginasi).
- `xv info` nampilin judul, durasi, master m3u8, daftar variant, dan
 thumb; target bisa kode polos (mis. `otplfvk8f9b`), path
 `/video.<kode>/<slug>`, atau URL lengkap.
- `xv dl` unduh video full: ambil master m3u8 fresh -> variant
 (250p/360p/480p/720p/1080p) -> pilih variant (`--res WxH`, default 720p;
 menu kualitas muncul di mode interaktif) -> segmen `.ts` paralel ->
 `ffmpeg` concat lokal -> `.mp4`.
- `-o/--out DIR` tempat simpan; `-w N` concurrency segmen (default 8);
 `-k/--keep-ts` simpan segmen; `-J/--json` output mesin; validasi hasil
 sama kayak `kb`. Butuh `ffmpeg` terpasang.

- Anti-block auto-maks (tanpa flag): sama dengan `rt` — deteksi blokir,
 warm-up + delay stealth, rotasi fingerprint, dan headless fallback
 nyala sendiri; `--proxy` opsional, `--headless off` matikan fallback.

## Mode multi-provider `mp` (v2.10.0+)

Satu command buat ngejalanin semua 7 provider sekaligus, atau ngetik
manual target yang di-detect provider-nya otomatis:

```sh
node hotjapan-scraper.mjs mp search "kata" [--pages N] [-P kb,rt]
node hotjapan-scraper.mjs mp list [page] [--pages N] [-P rt,xv]
node hotjapan-scraper.mjs mp info <target|url>
node hotjapan-scraper.mjs mp dl <target|url> [...] [-o DIR] [--res WxH]

# tanpa subcommand di terminal = menu interaktif:
node hotjapan-scraper.mjs mp
```

- `search`/`list` jalan **sekuen** di semua provider (state global
singleton, nggak bisa paralel), jeda 1.5s antar provider. Hasil digabung
dengan label provider: TSV `provider \t ref \t judul \t thumb` di non-TTY,
JSON `{provider: "multi", results: [...]}` pake `-J`, dan daftar bernomor
+ pick download di TTY (pilih nomornya, download-nya dirute ke provider
pemiliknya).
- `info`/`dl` ngetes target manual: deteksi provider dari **host URL**
(`redtube.com`→rt, `xvideos.com`→xv, `xhamster.com`→xh, `jsubindo.xyz`→js,
`bokepi.tv`/`vidara.to`→bi, host mirror/missav→ms) lalu heuristik bentuk
(`xhABC…`→xh, angka→rt, kode alfanumerik→xv/js/bi/kb, slug→ms/kb/bi/js/xh).
Yang ambigu dicoba berurutan; `E_NOTFOUND`/`E_PARSE`/`E_NET`/`E_HTTP`
= fall-through ke kandidat berikutnya, `E_BLOCKED`/`E_DEP` = stop.
- `-P/--providers kb,rt` batasi subset provider; tanpa nilai = semua 7.
- `--per N` batasi max video per provider (default tak terbatas); scan
 berhenti begitu semua provider mencapai cap-nya.
- Output non-TTY (TSV) selalu nunjukin ketujuh provider: provider yang ok
 tapi 0 item (mirror lagi down/diblok) muncul sebagai baris
 `<provider>\t-\t(0 hasil)`, jadi gak "ilang" diam-diam dari hasil.
- Flag download (`-o`, `-r`, `-w`, `-k`, dst) berlaku seperti di
provider biasa; tiap provider tetap pake anti-block & DoH fallback-nya.

## Anti-block

- `--proxy http://127.0.0.1:8080` — rotasi proxy (http/https/socks5)
- `--stealth high` — warm-up + delay panjang biar nggak keliatan bot
- `--warmup` — akses asset ringan dulu sebelum playlist
- `--headless auto|force|off` — fallback browser headless pas kena
JS-challenge (butuh `playwright` atau `puppeteer` terpasang; opsional).
Default `auto` = dicoba otomatis kalau fetch plain diblokir; `off` =
matikan. Dipakai provider barat (rt/xv) **& missav (ms)**: pas mirror
missav kena CF/JS-challenge, browser headless ngerjain challenge-nya,
`cf_clearance` disimpan, terus request di-retry (jadi ms tetap balik
item walau mirror-nya lagi block).
`cf_clearance` (cookie yang bikin lolos CF) di-**cache ke disk** per host
(ada di `TMP_DIR/cf-clearance.json`). Bound ke IP egress + User-Agent,
jadi headless cuma launch **sekali per masa berlaku** clearance-nya —
bukan tiap kali kena challenge. Kalau IP berubah (NAT cloud), cache
auto stale dan di-re-solve lagi.

Fingerprint HTTP dirotasi otomatis pas kena 403/429/challenge. Skor tiap
mirror dipersist, jadi yang sehat & cepet didulumin terus.

**Provider barat (rt/xv)** anti-blocknya auto-maks tanpa flag —
warm-up host, delay stealth antar request metadata, rotasi fingerprint,
dan headless fallback nyala sendiri (flag `--stealth`/`--warmup` di atas
untuk provider Jepang; `rt`/`xv` nggak perlu):

- Deteksi respons WAF/antibot (header `cf-mitigated: challenge`, marker
"access denied" / "Just a moment...") -> error `E_BLOCKED` dengan hint.
- HTTP 429 nahan header `Retry-After` (bukan backoff buta), lalu rotasi
fingerprint + tandai proxy bermasalah di pool.
- `--proxy` (opsional) memutar request `rt`/`xv` (termasuk segmen HLS)
lewat pool undici yang sama (round-robin + cooldown); `--headless off`
buat matikan fallback headless.
- SSRF guard: URL m3u8/segmen dari halaman harus `https` + host publik
(IP privat / `.local` / `.internal` ditolak).

## Env (buat ganti target)

```sh
HOTJAPAN_MIRRORS="a.com,b.com"   # daftar mirror
HOTJAPAN_CDN_HOSTS="cdn.com"     # host CDN
HOTJAPAN_REFERER="https://x/"   # header Referer
```

Default-nya udah diset, jadi kalau targetnya sama tinggal jalanin.

## Dependensi

- `ffmpeg` — buat mux mp4. Kalau nggak ada, outputnya .ts mentah.
- `undici` — cuma kalau pake `--proxy`.
- `playwright` atau `puppeteer` — cuma kalau pake `--headless`
(fallback JS-challenge di `rt`/`xv`).
- `chafa` — thumbnail di terminal non-kitty.

Cek: `node hotjapan-scraper.mjs deps`.

## Test

```sh
node hotjapan-scraper.mjs selftest
```

Offline, pake mock server.

---

Baca [LEGAL.md](LEGAL.md) dulu sebelum pake.
