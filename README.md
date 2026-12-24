# hotjapan-scraper

Scraper HLS single-file pake Node.js. Unduh video dari playlist `.m3u8`,
pilih resolusinya, terus di-mux ke mp4 via ffmpeg. Nggak pake dependency
wajib — asalnya Node >= 18.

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
- `--json` — output mesin
- `--dry-run` — cuma rencana, nggak unduh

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
## Anti-block

- `--proxy http://127.0.0.1:8080` — rotasi proxy (http/https/socks5)
- `--stealth high` — warm-up + delay panjang biar nggak keliatan bot
- `--warmup` — akses asset ringan dulu sebelum playlist

Fingerprint HTTP dirotasi otomatis pas kena 403/429/challenge. Skor tiap
mirror dipersist, jadi yang sehat & cepet didulumin terus.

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
- `chafa` — thumbnail di terminal non-kitty.
- `puppeteer` — tak lagi dibutuhkan (provider kingbokep unduh via m3u8 + ffmpeg, tanpa headless).

Cek: `node hotjapan-scraper.mjs deps`.

## Test

```sh
node hotjapan-scraper.mjs selftest
```

Offline, pake mock server.

---

Baca [LEGAL.md](LEGAL.md) dulu sebelum pake.
