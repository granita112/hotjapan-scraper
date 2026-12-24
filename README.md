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

Cek: `node hotjapan-scraper.mjs deps`.

## Test

```sh
node hotjapan-scraper.mjs selftest
```

Offline, pake mock server.

---

Baca [LEGAL.md](LEGAL.md) dulu sebelum pake.
