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

## Provider rumahporno

Selain hotjapan, ada provider metadata `rumahporno` lewat subcommand `rp`.
Situs itu bukan host video — tapi `rp dl` bisa unduh video dari domain partner
via redirect `/rpo/`.

```sh
node hotjapan-scraper.mjs rp list [page] # listing /terbaru/
node hotjapan-scraper.mjs rp search "kata" # halaman tag hasil /pn?q=
node hotjapan-scraper.mjs rp suggest "kata" # autocomplete /suggestions
node hotjapan-scraper.mjs rp thumb <video-id> # simpan rp-<id>.jpg
node hotjapan-scraper.mjs rp resolve <token|path> # lihat header Location
node hotjapan-scraper.mjs rp dl <token|path> # unduh video partner
```

- `rp list`/`rp search` default 1 halaman; `--pages N` (0 = semua, maks 100).
- `rp search` pakai tag kanonik `/terbaik-<slug>-tubes/`; kalau tag utuh
  nggak ada, fallback ke kata per kata (page 1 masing-masing).
- Mode teks nampilin preview thumbnail (kitty/chafa) + jeda per item, mirip
  `search` missav. Skip gambar pakai `-T`, atur jeda pakai `-d/--delay`.
- Di TTY muncul prompt pilih nomor seperti missav (kosong = keluar); nomor
  terpilih di-resolve ke link partner `/rpo/` tanpa di-follow.
- `--dl` di `rp list`/`rp search` aktifkan mode download: nomor terpilih
  diunduh dari partner (MP4 langsung atau m3u8 via ffmpeg).
- `rp dl <token>` unduh langsung tanpa picker; token = path `/rpo/...`.
- `--json` ngasih field `redirect` (`/rpo/...`) per item, tanpa render thumbnail.
- `rp resolve` nggak pernah ngikutin redirect ke domain partner; cuma
  nampilin status + `Location`.
- `rp thumb` naruh file di `--out` (default `.`).
- `rp dl` simpan di `--out` (default `.`), nama file `rp-<token_prefix>.mp4`.
- Tier 1: MP4 direct (regex extract dari HTML partner).
- Tier 2: m3u8/HLS via ffmpeg (butuh ffmpeg terpasang).
- Tier 3: partner JS-SPA (JizzBunker, XXXDan, dll) via headless
 (butuh `puppeteer`).
- Tier 3b: kalau kandidat statis cuma preview (URL `tmb`/`preview`/`thumb`),
 otomatis headless render halaman + iframe-nya buat nemu video full
 (butuh `puppeteer`; kalau nggak ada, tetap unduh preview).
- Anti-jebakan: kalau URL `.mp4` ternyata ngembaliin M3U8 (HLS), otomatis
  disnel + di-rute ke ffmpeg. File hasil download divalidasi (tolak GIF/HTML/
  m3u8-mentah/file < 64KB). Kalau kandidat gagal, fallback ke kandidat
  berikutnya.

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
HOTJAPAN_RP_HOST="rumahporno.com" # host provider rp
```

Default-nya udah diset, jadi kalau targetnya sama tinggal jalanin.

## Dependensi

- `ffmpeg` — buat mux mp4. Kalau nggak ada, outputnya .ts mentah.
- `undici` — cuma kalau pake `--proxy`.
- `chafa` — thumbnail di terminal non-kitty.
- `puppeteer` — optional, cuma buat `rp dl` di partner FlowPlayer (JizzBunker, XXXDan). Kalau nggak ada, partner lain tetap jalan via regex/API.

Cek: `node hotjapan-scraper.mjs deps`.

## Test

```sh
node hotjapan-scraper.mjs selftest
```

Offline, pake mock server.

---

Baca [LEGAL.md](LEGAL.md) dulu sebelum pake.
