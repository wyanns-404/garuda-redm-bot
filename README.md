# Garuda RedM Bot

Bot Discord untuk komunitas roleplay **RedM** (server Garuda: Ashland Frontier). Bot ini membantu
staff dan pemain lewat Discord: menjawab pertanyaan seputar server dengan AI, memasukkan hadiah
donasi langsung ke database server, dan menyediakan hosting gambar dengan link permanen.

Source code ini boleh kamu pakai sebagai dasar bot untuk server RedM-mu sendiri. Strukturnya modular:
setiap fitur ada di folder sendiri dan bisa dinyalakan/dimatikan lewat `.env`.

## Fitur

| Fitur | Keterangan |
|---|---|
| **`/ping`** | Cek bot hidup dan latency |
| **AI FAQ** | Menjawab pertanyaan pemain di 1 channel, hanya dari knowledge base lokal (`src/modules/ai-faq/knowledge/*.md`). Mendukung Claude (Anthropic) atau Gemini |
| **Garuda API** | Resource di server RedM yang menjadi satu-satunya jalan bot ke database: tanda tangan HMAC, izin bertingkat dari role Discord (`viewer`/`staff`/`admin`/`owner`), dan audit setiap perubahan. **Kode resource belum dipublikasikan di repo ini** |
| **Panel Donasi** | Panel khusus staff untuk memasukkan kuda donasi ke tabel `player_horses` lewat Garuda API, lengkap dengan konfirmasi dan log. Jenis lain (pet, kantong, wagon) menyusul |
| **Kelola Player** | Slash command staff lewat Garuda API: `/player`, `/inventory`, `/revive`, `/uang`, `/item`. Perubahan hanya untuk player online (fungsi RSG Core), player offline bisa dilihat |
| **Upload Gambar** | Panel untuk role tertentu: upload gambar → disimpan di Cloudflare R2 → dapat link permanen (misal untuk pinboard in-game) |
| **Penjaga Voice** | Bot kedua (token sendiri, bisa dipakai server Discord mana pun): `/panggilpenunggu` memanggilnya ke channel voice pemanggil, `/usirpenunggu` mengeluarkannya. Bot duduk di sana (mute + deafen), ingat channel terakhir per server, dan otomatis masuk lagi setelah terputus, ditendang, atau restart. Jalan di proses yang sama, jadi tetap 1 deployment |

Setiap fitur otomatis **nonaktif** kalau env var wajibnya belum diisi, jadi kamu bisa mulai dari yang dibutuhkan saja.

## Kebutuhan

- Node.js 20.18 atau lebih baru (log berwarna memakai `util.styleText` bawaan Node)
- Bot Discord dari [Discord Developer Portal](https://discord.com/developers/applications), dengan
  **Message Content Intent** aktif (dipakai fitur AI FAQ)
- Opsional, sesuai fitur:
  - API key Anthropic atau Gemini (AI FAQ)
  - Server RedM dengan `oxmysql` dan RSG Core v2, tabel `players` (`citizenid`, `charinfo` JSON) dan
    `player_horses`, serta akses untuk memasang resource sendiri (Garuda API + Panel Donasi)
  - `rsg-inventory` dan `rsg-medic` (Kelola Player)
  - Akun Cloudflare + domain di Cloudflare (Upload Gambar)

## Instalasi

1. Install dependency:
   ```bash
   npm install
   ```
2. Copy `.env.example` jadi `.env`, lalu isi minimal:
   - `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`
   - `DISCORD_GUILD_ID` (ID server Discord; slash command langsung muncul di server itu)
3. Isi env var fitur yang mau dipakai (lihat [Konfigurasi Fitur](#konfigurasi-fitur)).
4. Daftarkan slash command (ulangi setiap ada perubahan command):
   ```bash
   npm run deploy-commands
   ```
5. Jalankan bot:
   ```bash
   npm start
   ```
   - Untuk development (auto-restart saat file berubah): `npm run dev`
   - Di Windows bisa juga double-click `start-bot.bat`

### Hosting (Pterodactyl / panel Node.js)
Startup command yang disarankan:
```bash
cd /home/container && if [ -f package.json ]; then npm install --no-fund --no-audit --omit=dev; fi && exec node src/index.js
```
Upload `.env` ke folder bot di server (file ini tidak ikut di git).

Log berwarna otomatis mati kalau console hosting tidak terdeteksi sebagai terminal. Kalau console panel
mendukung warna tapi log tampil polos, tambahkan `FORCE_COLOR=1` di `.env`.

## Konfigurasi Fitur

### AI FAQ
| Variabel | Keterangan |
|---|---|
| `AI_FAQ_CHANNEL_ID` | Channel tempat bot menjawab |
| `AI_PROVIDER` | `anthropic` atau `gemini` |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | Kalau pakai Claude |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Kalau pakai Gemini |
| `AI_FAQ_COOLDOWN_SECONDS` | Jeda per user (default 10) |

Isi informasi server di `src/modules/ai-faq/knowledge/*.md` (lihat `example.md` di folder itu). File dibaca
ulang setiap ada pertanyaan, jadi tidak perlu restart setelah mengedit. Pertanyaan yang tidak bisa dijawab
dicatat ke `src/modules/ai-faq/unanswered-questions.log`.

### Garuda API (resource di server RedM)
Bot tidak mengakses MySQL langsung; semua lewat resource ini.

> **Catatan:** kode resource Garuda API **belum disertakan di repo ini**. Sisi bot (`src/lib/garuda-api.js`)
> sudah ada, tapi Panel Donasi baru bisa dipakai setelah resource-nya dipublikasikan. Langkah di bawah
> berlaku begitu resource tersedia.

1. Salin folder resource `garuda-api` ke `resources/` server RedM. Nama folder bebas (nama folder = nama resource
   = bagian alamat API).
2. Buat file cfg baru di server (misal `configs/garuda-api.cfg`) dan `exec` dari `server.cfg`:
   ```
   set garuda_api_enabled 1
   set garuda_api_secret_bot "<acak, minimal 32 karakter>"
   set garuda_api_roles '{"<role_id_discord>":"staff","<role_id_lain>":"admin"}'
   # opsional: hanya terima request dari IP server bot
   # set garuda_api_ips_bot "1.2.3.4"
   ```
   Wajib `set`, **jangan** `setr`/`sets` (bisa terlihat oleh player/publik).
   Level: `viewer` (lihat data), `staff` (+ donasi), `admin` (+ edit/hapus), `owner` (semua).
3. `ensure <nama-folder>` **setelah** `ensure oxmysql` dan `ensure rsg-core`.
4. Di `.env` bot:

| Variabel | Keterangan |
|---|---|
| `GARUDA_API_ENABLED` | `true` = ON. Selain itu OFF: bot tidak memanggil API dan fitur donasi nonaktif |
| `GARUDA_API_URL` | `http://<ip-server>:<port-http>/<nama-folder>` |
| `GARUDA_API_SECRET` | Sama dengan `garuda_api_secret_bot` di server |

**Saklar ON/OFF.** Ada di dua sisi, dan keduanya default OFF:
- **Server:** convar `garuda_api_enabled` (`1` = ON). Dibaca setiap request, jadi bisa diubah lewat console
  (`set garuda_api_enabled 1` / `0`) tanpa restart. Saat OFF, semua request ditolak tanpa log dan database
  tidak disentuh. Console hanya menampilkan 1 baris status saat resource start.
- **Bot:** `GARUDA_API_ENABLED`. Saat OFF, bot hanya menulis 1 baris log saat start (perlu restart bot setelah diubah).

Resource otomatis membuat tabel `garuda_api_audit` (riwayat setiap perubahan data). Katalog kuda dan nilai
default kolom kuda ada di dalam resource; sesuaikan dengan skema database servermu.

### Panel Donasi
| Variabel | Keterangan |
|---|---|
| `DONATION_CHANNEL_ID` | Channel panel |
| `DONATION_LOG_CHANNEL_ID` | Channel log donasi |

Butuh Garuda API (lihat catatan di atas). Yang boleh memakai panel: role Discord dengan level minimal
`staff` di `garuda_api_roles`.

### Kelola Player
Tidak ada env var baru: butuh Garuda API ON. Jalankan `npm run deploy-commands` sekali untuk mendaftarkan command-nya.

| Command | Level minimal |
|---|---|
| `/player <citizenid>`: job, uang, status online | `viewer` |
| `/inventory <citizenid>` | `viewer` |
| `/revive <citizenid>` | `staff` |
| `/uang <tambah/kurangi/set> <citizenid> <jenis> <jumlah> [alasan]` | `owner` |
| `/item <beri/ambil> <citizenid> <item> <jumlah>` | `owner` |

- Uang, item, dan revive hanya untuk player **online**, lewat fungsi RSG Core (langsung terasa in-game).
  Player offline hanya bisa dilihat. Jenis uang & nama item muncul sebagai saran saat mengetik, diambil dari RSG.
- `/revive` butuh export `AdminRevive(source)` di `rsg-medic` (server-side) yang menjalankan revive admin
  server-mu. Tanpa export itu, `/revive` membalas "revive tidak tersedia".

### Upload Gambar (Cloudflare R2)
| Variabel | Keterangan |
|---|---|
| `IMAGE_CHANNEL_ID` | Channel panel |
| `IMAGE_LOG_CHANNEL_ID` | Channel log upload |
| `IMAGE_UPLOAD_ROLE_ID` | Role yang boleh upload |
| `IMAGE_WORKER_URL` | Domain Worker saja (misal `https://r2.domainmu.com`) |
| `IMAGE_UPLOAD_SECRET` | Sama dengan secret `UPLOAD_SECRET` di Worker |

Link yang dihasilkan: `https://r2.domainmu.com/grd-assistant/img-uploads/<12 karakter acak>.png`, tersimpan di R2
dengan key `grd-assistant/img-uploads/...` (tampil sebagai folder di dashboard R2). ID & username Discord pengupload disimpan sebagai
metadata file (`owner`, `username`), tidak tampil di link.
Hanya PNG/JPG/WEBP (dicek dari isi file), maksimal 5 MB.

Setup Cloudflare (sekali, semuanya di dashboard). Contoh nama: bucket & Worker `<nama>-r2`,
domain `r2.domainmu.com`. Folder di R2 tidak perlu dibuat, otomatis muncul saat upload pertama.
1. **R2** → *Create bucket* → nama misal `<nama>-r2`.
2. **Workers & Pages** → *Create* → *Hello World* worker → nama misal `<nama>-r2` → *Deploy*.
3. Worker → *Edit code* → hapus isinya, paste **Kode Worker** di bawah → *Deploy*.
4. Worker → *Settings* → **Bindings** → *Add* → **R2 bucket**, variable name `BUCKET`, pilih bucket tadi.
5. Worker → *Settings* → **Variables and Secrets** → *Add* → **Secret** `UPLOAD_SECRET`
   (kata sandi acak, minimal 32 karakter).
6. Worker → *Settings* → **Domains & Routes** → *Add* → **Custom domain** → `r2.domainmu.com`, lalu matikan
   `workers.dev` dan *Preview URLs* di halaman yang sama.
7. Isi env var di atas (`IMAGE_WORKER_URL=https://r2.domainmu.com`), restart bot.

<details>
<summary><b>Kode Worker</b> (klik untuk membuka, lalu salin semuanya)</summary>

GET menampilkan gambar dari R2 (dengan cache Cloudflare). PUT menyimpan gambar, hanya bisa dengan
`UPLOAD_SECRET`. Pola nama file harus sama dengan yang dibuat bot di `src/modules/image-upload/index.js`.

```js
// Link: https://<domain>/grd-assistant/img-uploads/<12 karakter acak>.<ext>,
// misal https://r2.domainmu.com/grd-assistant/img-uploads/a8f3k2Xq9LmB.png
// Path tanpa "/" depan dipakai sebagai key R2, jadi di dashboard R2 tampil sebagai folder grd-assistant/img-uploads/.
// Bucket dipakai bersama: proyek lain cukup ditambahkan foldernya di pola ini.
const PATH_PATTERN = /^\/(grd-assistant\/img-uploads\/[A-Za-z0-9_-]{12}\.(png|jpg|webp))$/;
const CONTENT_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export default {
  async fetch(request, env, ctx) {
    const match = new URL(request.url).pathname.match(PATH_PATTERN);
    if (!match) {
      return new Response('Not found', { status: 404 });
    }
    const [, key, ext] = match;

    if (request.method === 'GET' || request.method === 'HEAD') {
      const cache = caches.default;
      const cacheKey = new Request(request.url);
      let response = await cache.match(cacheKey);

      if (!response) {
        const object = await env.BUCKET.get(key);
        if (!object) {
          return new Response('Not found', { status: 404 });
        }
        response = new Response(object.body, {
          headers: {
            'Content-Type': CONTENT_TYPES[ext],
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
            ETag: object.httpEtag,
          },
        });
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
      }

      return request.method === 'HEAD' ? new Response(null, response) : response;
    }

    if (request.method === 'PUT') {
      if (!env.UPLOAD_SECRET || request.headers.get('Authorization') !== `Bearer ${env.UPLOAD_SECRET}`) {
        return new Response('Unauthorized', { status: 401 });
      }
      // Pemilik disimpan sebagai metadata (bukan di URL), untuk library gambar per user Discord
      const owner = request.headers.get('X-Owner-Id') || '';
      if (!/^\d{5,25}$/.test(owner)) {
        return new Response('X-Owner-Id wajib berisi ID Discord', { status: 400 });
      }
      const username = (request.headers.get('X-Owner-Name') || '').slice(0, 32);
      await env.BUCKET.put(key, request.body, { customMetadata: { owner, username } });
      return new Response('Created', { status: 201 });
    }

    return new Response('Method not allowed', { status: 405 });
  },
};
```

</details>

Menghapus gambar: hapus file di bucket R2, lalu **Purge Cache** link-nya di dashboard domain
(gambar di-cache hingga 1 tahun).

### Penjaga Voice (bot kedua)
| Variabel | Keterangan |
|---|---|
| `VOICE_BOT_TOKEN` | Token bot **kedua** (aplikasi bot terpisah). Kosong = fitur mati |

1. Discord Developer Portal → buat aplikasi baru → **Bot** → *Reset Token* → isi `VOICE_BOT_TOKEN`, restart bot.
   Tidak perlu privileged intent apa pun. Command `/panggilpenunggu` & `/usirpenunggu` didaftarkan otomatis (global)
   saat bot kedua login, **tidak** lewat `npm run deploy-commands`.
2. Atur izin & link undang (lihat **Izin & link undang** di bawah), lalu undang bot ke server.
3. Di server Discord: masuk ke channel voice, lalu jalankan `/panggilpenunggu`. Untuk mengeluarkannya: `/usirpenunggu`
   (harus satu channel dengan penunggu, atau punya izin **Move Members**).

Channel terakhir per server disimpan di `src/modules/voice-guard/data/channels.json` (dibuat otomatis, jangan dihapus
saat update). Bot masuk dalam keadaan mute + deafen tanpa koneksi audio (tidak butuh library voice), jadi tambahan
RAM-nya kecil. Kalau di-disconnect / dipindah lewat Discord, bot kembali dalam 5 detik: pakai `/usirpenunggu`.

#### Izin & link undang

| Izin | Wajib | Untuk apa |
|---|---|---|
| **View Channels** | Ya | Melihat channel voice tujuan |
| **Connect** | Ya | Masuk ke channel voice |
| **Move Members** | Tidak | Hanya kalau bot harus bisa masuk ke channel voice yang **penuh** (user limit) |

Scope: `bot` + `applications.commands`. Tidak perlu Send Messages: balasan command tetap terkirim tanpa izin itu.
Tidak perlu privileged intent (Presence, Server Members, Message Content) di tab **Bot**.

Link undang (ganti `CLIENT_ID` dengan *Application ID* bot kedua, di tab **General Information**):

```
# Minimal (View Channels + Connect)
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot+applications.commands&permissions=1049600

# + Move Members (bisa masuk channel penuh)
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot+applications.commands&permissions=17826816
```

Supaya server lain bisa mengundang lewat tombol **Add App** di profil bot (tanpa membagikan link di atas):
1. Tab **Bot** → aktifkan **Public Bot**.
2. Tab **Installation** → *Installation Contexts*: centang **Guild Install**, matikan **User Install**
   (command hanya jalan di server).
3. Masih di **Installation** → *Install Link*: **Discord Provided Link** → *Default Install Settings* →
   Guild Install: scope `applications.commands` + `bot`, izin **Connect** + **View Channels** → *Save Changes*.

Kalau bot sudah di server tapi tidak bisa masuk ke channel tertentu, cek *permission overwrite* channel itu
(Edit Channel → Permissions): role bot harus boleh **View Channel** dan **Connect** di sana.

## Struktur Folder

```
├── src/
│   ├── index.js           # Entry point: muat modul, teruskan interaksi, login
│   ├── config.js          # Semua konfigurasi (dibaca dari .env)
│   ├── deploy.js          # Daftarkan slash command ke Discord
│   ├── lib/               # Alat bantu bersama: logger, embeds, ai, garuda-api (client API), loader modul
│   └── modules/           # SETIAP FITUR = 1 FOLDER (otomatis dimuat)
│       ├── general/       # /ping
│       ├── ai-faq/        # AI FAQ (+ knowledge/ berisi info server, log pertanyaan tak terjawab)
│       ├── image-upload/  # Upload gambar
│       ├── voice-guard/   # Penjaga voice (bot kedua)
│       └── redm/          # GRUP fitur yang memakai Garuda API (server RedM)
│           ├── shared.js  # Helper bersama grup redm (muat data dari API + coba ulang)
│           ├── donation/  # Panel donasi (index.js, shared.js, horse.js)
│           └── player/    # Kelola player: /player /inventory /revive /uang /item
├── .env.example           # Contoh isi .env
└── start-bot.bat          # Jalankan bot di Windows
```

- **`config.js`**: satu-satunya tempat membaca `process.env`; modul lain cukup `require('../../config')`.
- **`lib/`**: kode yang dipakai lebih dari 1 fitur.
- **`modules/`**: semua milik 1 fitur (command, tombol, event, interval, **dan datanya**, misal
  `ai-faq/knowledge/`) ada di 1 folder. Folder yang namanya diawali `_` tidak dimuat.
  Folder **tanpa** `index.js` (misal `redm/`) dianggap grup: fitur-fitur di dalamnya dimuat dengan aturan yang sama.

## Menambah Fitur Baru

Buat folder baru di `src/modules/<nama-fitur>/index.js`. Tidak perlu didaftarkan di file lain.
Semua bagian opsional, export yang dibutuhkan saja:

```js
const { SlashCommandBuilder } = require('discord.js');

const halo = {
  data: new SlashCommandBuilder().setName('halo').setDescription('Sapa bot'),
  async execute(interaction) {
    await interaction.reply('Halo!');
  },
};

/** @type {import('../../lib/modules').BotModule} */
const modul = {
  commands: [halo],                         // slash command milik fitur ini
  components: { prefix: 'halo', handle },   // tombol/select/modal dengan customId "halo:..."
  init(client) {},                          // pasang event, interval, dll
};
module.exports = modul;
```

Komentar `@type` membuat VS Code memberi saran dan mengecek bentuk modul. Kalau fitur punya slash
command, jalankan `npm run deploy-commands` lagi. Cek gaya kode dengan `npx eslint src`.

## Kebijakan

- [Kebijakan Privasi](privacy-policy.md)
- [Syarat & Ketentuan](terms-of-service.md)
