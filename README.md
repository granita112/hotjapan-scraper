# hotjapan-scraper

Generic HLS (HTTP Live Streaming) video scraper & downloader untuk Node.js,
single-file, tanpa dependency wajib (Node ≥ 18).

## Fitur

- **Unduh HLS multi-variant** — pilih resolusi, unduh segmen dengan
  concurrency adaptif, mux ke `.mp4` via ffmpeg (streaming, tanpa temp besar).
- **Resume & cache segmen** — `Ctrl+C` aman; part cache + manifest disimpan,
  lanjutkan dengan `--resume`.
- **Anti-block** — rotasi fingerprint HTTP, backoff eksponensial + jitter,
  hormati `Retry-After`, deteksi challenge/Cloudflare, dan warm-up pola akses.
- **Proxy pool** — `--proxy` mendukung http/https/socks5, rotasi round-robin
  dengan health tracking & backoff per proxy.
- **Per-mirror intelligence** — skor keberhasilan/kecepatan dipersist antar
  run; mirror sehat & cepat didahulukan.
- **Content validation** — validasi origin, deteksi challenge page, dan
  proteksi SSRF terhadap playlist yang disuntik.
- **Kustomisasi via env** — daftar mirror, host CDN, dan Referer dapat
  dikonfigurasi tanpa ubah kode.
- **Output fleksibel** — mode `--json` untuk integrasi mesin, `--dry-run`
  untuk perencanaan tanpa unduh, progress bar real-time.

## Install

Tidak ada `npm install`. Asalkan Node.js ≥ 18 terpasang, langsung jalan:

```sh
node hotjapan-scraper.mjs --help
```

Opsi:

- **ffmpeg** (disarankan) — untuk mux `.ts` → `.mp4`. Tanpa ffmpeg, output
  berupa `.ts` mentah.
- **undici** (opsional) — hanya diperlukan bila memakai `--proxy`.
- **chafa** (opsional) — render thumbnail di terminal non-kitty.

Periksa dependensi:

```sh
node hotjapan-scraper.mjs deps
```

## Penggunaan

```sh
# Info video (judul, tanggal, playlist)
node hotjapan-scraper.mjs info <slug>

# Cari video (interaktif: pilih & unduh)
node hotjapan-scraper.mjs search "<query>"

# Unduh langsung
node hotjapan-scraper.mjs dl <slug> [--res 1280x720] [--out DIR] [--name X]

# Unduh batch dari file
node hotjapan-scraper.mjs dl --from list.txt

# Lanjut unduhan terputus
node hotjapan-scraper.mjs dl <slug> --resume

# Stealth & proxy
node hotjapan-scraper.mjs dl <slug> --stealth high --proxy http://127.0.0.1:8080
```

Jalankan `--help` untuk daftar lengkap flag.

## Konfigurasi (environment variable)

| Var | Fungsi | Default |
|-----|--------|---------|
| `HOTJAPAN_MIRRORS` | Daftar host mirror, koma-dipisah | bawaan |
| `HOTJAPAN_CDN_HOSTS` | Daftar host CDN yang diizinkan | bawaan |
| `HOTJAPAN_REFERER` | Header `Referer` default | bawaan |

Untuk menarget situs lain selain bawaan, set ketiga var ini sesuai host
situs Anda.

## Self-test

```sh
node hotjapan-scraper.mjs selftest
```

Meliputi unit test + tes jaringan dengan mock HTTP server (offline, tanpa
mengakses internet).

## Struktur

Single file, terstruktur dengan class & JSDoc:

- `ArgParser` — parser CLI dengan short/long flag & validasi ketat.
- `ProxyPool` — rotasi + health tracking proxy.
- `CookieJar` — manajemen cookie per-domain dengan atribut `Secure`.
- `RetryPolicy` / `RetryQueue` — backoff eksponensial & antrean retry.
- `AdaptiveLimiter` — concurrency adaptif berdasarkan keberhasilan.
- `SegmentCache` — cache part + manifest untuk resume.
- `FfmpegMuxer` — streaming mux `.ts` → `.mp4`.
- `Progress` — progress bar TTY / JSON lines.
- `selftest()` — tes komprehensif offline.

## Legalitas

**Baca [LEGAL.md](LEGAL.md) sebelum menggunakan.**
