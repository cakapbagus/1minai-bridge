# 1minAI bridge v2.0 (OpenAI, Anthropic, dan Gemini compatible)

Bridge lokal yang mengubah API 1minAI menjadi endpoint OpenAI Chat Completions, OpenAI Responses, dan Anthropic Messages di `http://127.0.0.1:20129/v1`, serta Gemini API di `http://127.0.0.1:20129/v1beta`. Bridge dapat dipakai langsung oleh klien mana pun, atau lewat router seperti 9router dan router lain.

> **Hanya mendukung teks.** Gambar, audio, file, dan dokumen ditolak dengan `400`. Matikan fitur tersebut di klien.

Klien yang sudah dipakai: Zed, VS Code, dan Magpie. Semuanya memakai Base URL dan key yang sama (lihat "Menyambungkan klien dan router").

Model dipilih pada setiap request oleh klien atau router. Config tidak lagi menentukan model untuk request yang memakai ID model asli. Adapter tetap memakai emulasi tool calling, text-only, dan buffered SSE.

## Deploy di Dokploy (Docker)

1. Di Dokploy, buat service **Compose**, pilih repository ini, Compose Path `./docker-compose.yml`.
2. Isi tab **Environment** sesuai `.env.example`: `MINAI_API_KEY` dan `BRIDGE_KEY` (minimal 24 karakter).
3. Klik **Deploy**, lalu pastikan container berstatus healthy.
4. Di router yang berjalan pada server Dokploy yang sama, isi Base URL `http://minai-bridge:20129/v1` dan API key = `BRIDGE_KEY`.

Bridge tidak memiliki domain atau port publik. Router harus tersambung ke network `dokploy-network`. Jangan menambahkan domain tanpa pengamanan tambahan.

Variabel opsional: `TIMEOUT_MS`, `MAX_PROMPT_BYTES`, `QUEUE_WAIT_MS`, `UPSTREAM_MODEL`. Jalankan satu replica saja, karena antrean request berada di memori proses.

Environment variable hanya dibaca jika `MINAI_API_KEY` terisi. Tanpa variabel itu, bridge memakai `config.local.json` dan hanya mendengarkan di `127.0.0.1:20129`.

## Startup Windows (VBS)

Klik dua kali **bridge-startup.vbs** di folder bridge yang sudah memiliki config.local.json. Script memasang shortcut pada folder Startup akun Windows saat ini dan langsung menjalankan Node secara tersembunyi. Jika health endpoint menunjukkan bridge sudah aktif, script tidak menjalankan instance baru. Tetap hanya satu proses yang bisa mendengarkan port 20129.

Startup berlaku saat **login akun ini**, bukan sebelum login. Tidak memerlukan pemasangan service atau restart Windows. Script tidak memasang startup untuk router (9router atau lainnya); router perlu dijalankan tersendiri. Proses bridge tidak diawasi/restart otomatis jika crash. Jangan pindahkan folder setelah memasang startup; jika dipindahkan, jalankan pemasang lagi dari lokasi baru.

Untuk menghapus startup, klik **remove-startup.vbs**. Ini hanya menghapus shortcut startup; proses yang sudah berjalan tidak dimatikan. Script tidak menghapus config atau menghentikan proses Node lain.

Untuk melihat status: buka http://127.0.0.1:20129/health atau jalankan node diagnose.mjs. Untuk menjalankan secara tersembunyi tanpa memasang startup, gunakan `wscript.exe .\bridge-startup.vbs /run`.

Jika sebelumnya bridge berjalan pada terminal, pemasangan akan mendeteksi proses tersebut. Hentikan bridge terminal dengan Ctrl+C lalu jalankan bridge-startup.vbs lagi agar proses baru berjalan tersembunyi. Pesan sukses muncul setelah health check berhasil. Jika gagal saat login, pesan ringkas dicatat pada Windows Event Log; jalankan start.cmd untuk diagnosis. Script memerlukan Windows Script Host/VBScript yang tersedia pada komputer.

Script VBS sudah ditinjau, tetapi belum dijalankan pada Windows dalam lingkungan ini.

## Memperbarui instalasi yang sudah berjalan

1. Hentikan bridge dengan Ctrl+C.
2. Ekstrak ZIP ke folder yang sama dan timpa file program. **Pertahankan config.local.json**; ZIP tidak berisi file rahasia tersebut.
3. Jalankan kembali start.cmd. Terminal harus menampilkan **v2.0**.
4. Buka provider **1minAI Local** pada router atau klien yang Anda pakai.
5. Base URL tetap `http://127.0.0.1:20129/v1`, format OpenAI Chat Completions, dan key tetap nilai `bridgeKey`.
6. Muat daftar model dari `GET /v1/models`. Di 9router, gunakan tombol **Import from /models** (mengimpor seluruh ID yang belum terdaftar; perlu connection aktif, dan UI versi lokal bisa berbeda). Router atau klien lain biasanya punya fitur fetch/refresh model yang setara.
7. Pilih entry model asli, atau masukkan entry itu ke combo/grup di router. Jangan memakai alias `minai-agent` bila ingin pemilihan model bebas dari config.

**Kompatibilitas lama:** `upstreamModel` boleh tetap ada di config. Nilai tersebut hanya digunakan jika request memilih alias `minai-agent`. Combo lama (misalnya `1MINAI_AGENT` di 9router) yang masih berisi alias itu tetap memakai model config lama. Ganti isi combo dengan entry model asli untuk memakai routing baru. Instalasi baru tidak lagi menanyakan model saat setup.

## Sumber dan pembaruan katalog

Sumber persis dropdown **AI Model** pada dokumentasi:

https://api.1min.ai/models?feature=UNIFY_CHAT_WITH_AI

Kode halaman dokumentasi membaca `models`, memakai `modelId` sebagai nilai pilihan dan `name` sebagai label, serta mengecualikan `NOT_APPLICABLE`. Adapter menerapkan pemetaan yang sama. Paket menyertakan snapshot **106 model unik** yang diambil 14 September 2026; jumlah live bisa berubah.

Saat `/v1/models` pertama kali diminta, bridge mencoba mengambil katalog terbaru, tanpa API key. Hasil live disimpan di memori selama satu jam. Jika gagal, daftar sebelumnya/snapshot dipertahankan, dan refresh berikutnya boleh dicoba setelah satu menit. Respons menyertakan header `X-Model-Catalog-Source: live` atau `snapshot`. Jika snapshot juga tidak tersedia, server memberikan error, bukan mengaku menyediakan daftar lengkap.

Perbarui snapshot di disk secara manual:

```powershell
node .\models.mjs --refresh
```

Perintah ini juga memperbarui `model-ids.txt`. Restart bridge setelah refresh manual, lalu muat ulang daftar model di 9router. Melihat daftar snapshot tanpa request jaringan:

```powershell
node .\models.mjs
```

Katalog publik bukan bukti semua model tersedia bagi akun atau mampu menjalankan agent. Validasi izin, kredit, dan kemampuan emulasi dilakukan dengan model pilihan. Pengambilan katalog tidak meminta generasi model. Model yang tampil di klien bergantung pada router: sebagian router hanya menampilkan model yang sudah diimpor atau didaftarkan.

## Cara routing bekerja

| Request dari klien/router | Model pada POST ke 1minAI |
|---|---|
| `model: ID_MODEL_A` | `ID_MODEL_A` |
| `model: ID_MODEL_B` | `ID_MODEL_B` |
| `model: minai-agent` | `config.upstreamModel` (kompatibilitas lama) |

ID diteruskan apa adanya, termasuk slash jika merupakan bagian ID asli. Adapter tidak menebak atau membuang prefix. Prefix provider buatan router (misalnya 9router) merupakan bagian rute klien; router perlu mengirim ID model upstream yang asli kepada adapter. Jika router Anda menambahkan prefix, periksa bahwa ID yang sampai ke bridge sama dengan ID di `/v1/models`. Respons adapter menyertakan model yang diminta klien. Tidak ada penggantian model global sehingga request paralel dapat memakai model berbeda.

ID model valid yang ditambahkan secara manual juga diteruskan meskipun belum ada di cache; API 1minAI menentukan apakah ID itu tersedia. Adapter tidak beralih diam-diam ke model config jika pilihan tidak tersedia.

## Menyambungkan klien dan router

Ada dua jalur:

- **Langsung:** klien (Zed, VS Code, Magpie) menunjuk ke `http://127.0.0.1:20129/v1` dengan API key = `bridgeKey`.
- **Lewat router:** router (9router atau lainnya) memegang provider kustom ke bridge, lalu klien menunjuk ke endpoint dan key router.

Pengaturan yang sama untuk semua klien: tools aktif, gambar nonaktif, parallel tool calls nonaktif.

### Endpoint

| Endpoint | Format | Autentikasi (`bridgeKey`) |
|---|---|---|
| `POST /v1/chat/completions` | OpenAI Chat Completions | `Authorization: Bearer` |
| `POST /v1/responses` | OpenAI Responses | `Authorization: Bearer` |
| `POST /v1/messages` | Anthropic Messages | `x-api-key` atau `Authorization: Bearer` |
| `POST /v1/messages/count_tokens` | Perkiraan token input | sama seperti `/v1/messages` |
| `POST /v1beta/models/{model}:generateContent` dan `:streamGenerateContent` | Gemini | `x-goog-api-key` atau `Authorization: Bearer` |
| `POST /v1beta/models/{model}:countTokens` | Perkiraan token input | sama seperti Gemini |
| `GET /v1beta/models` | Daftar model Gemini | sama seperti Gemini |

Aturan di bawah juga berlaku untuk endpoint Gemini (`usageMetadata` berisi perkiraan, `responseSchema` ditolak). Key lewat `?key=` di URL tidak diterima.

Pada `/v1/responses` dan `/v1/messages`:

- `usage` adalah **perkiraan** (byte/4), bukan hitungan token atau kredit 1minAI.
- Parameter seperti `max_tokens`, `temperature`, `thinking`, `reasoning`, dan `cache_control` diabaikan.
- Tool bawaan server (misalnya `web_search`) tidak diteruskan ke model. Structured output ditolak.
- Responses hanya stateless: klien mengirim seluruh riwayat di `input`. `previous_response_id` dan `conversation` ditolak.

Endpoint Responses, Messages, dan Gemini diuji dengan upstream tiruan, belum dengan Claude Code, Codex CLI, atau Gemini CLI asli.

### Gemini CLI

Base URL tanpa `/v1beta`:

```powershell
$env:GOOGLE_GEMINI_BASE_URL = 'http://127.0.0.1:20129'
$env:GEMINI_API_KEY = 'BRIDGE_KEY_ANDA'
gemini -m 'MODEL_ID'
```

Pilih autentikasi API key jika CLI menanyakannya. Tugas internal CLI yang memakai structured output akan menerima `400`.

### Claude Code

Base URL tanpa `/v1`. Isi nama model dengan ID dari `/v1/models`, termasuk model kecil yang dipakai untuk tugas latar:

```powershell
$env:ANTHROPIC_BASE_URL = 'http://127.0.0.1:20129'
$env:ANTHROPIC_AUTH_TOKEN = 'BRIDGE_KEY_ANDA'
$env:ANTHROPIC_MODEL = 'MODEL_ID'
$env:ANTHROPIC_DEFAULT_HAIKU_MODEL = 'MODEL_ID'
claude
```

### Codex CLI

Di `~/.codex/config.toml`, lalu set environment variable `MINAI_BRIDGE_KEY` ke `bridgeKey`:

```toml
model = "MODEL_ID"
model_provider = "minai"

[model_providers.minai]
name = "1minAI bridge"
base_url = "http://127.0.0.1:20129/v1"
env_key = "MINAI_BRIDGE_KEY"
wire_api = "responses"
```

### Zed

Pilih profil **Write** untuk membaca/mengedit proyek. Profil Minimal tidak menyediakan tool proyek. Untuk memilih beberapa model secara terpisah, tambahkan nama model/rute ke `available_models` provider OpenAI-compatible. Ikuti struktur `zed-settings-snippet.json`; file itu masih mencontohkan combo `1MINAI_AGENT` milik 9router dan tidak menebak prefix provider. Pertahankan capabilities: tools true, images false, parallel_tool_calls false, chat_completions true.

### VS Code

Tambahkan model OpenAI-compatible (custom endpoint) yang menunjuk ke Base URL dan key di atas, dengan ID model asli dari `/v1/models`. Nama menu dan pengaturannya bergantung pada fitur/ekstensi yang Anda pakai, jadi README ini tidak menuliskan langkah klik tertentu.

### Magpie

Tambahkan provider OpenAI-compatible dengan Base URL dan key yang sama. Jika muncul error `502`, lihat bagian "Batas dan diagnosis"; pesan dari bridge memuat `stage` yang menunjukkan asal kegagalan.

### Request bersamaan

Sebelum ada antrean, request kedua yang hampir bersamaan langsung gagal 502. Dugaannya, 1minAI menolak request kedua saat yang pertama masih berjalan. Dugaan ini berasal dari pengamatan penggunaan nyata dan belum dikonfirmasi oleh log upstream.

Sekarang bridge memakai satu antrean global (FIFO) untuk semua model. Hanya satu request dikirim ke 1minAI pada satu waktu; request lain menunggu giliran.

- Batas tunggu antrean: `queueWaitMs` di `config.local.json` (default 30000 ms).
- Jika giliran tidak didapat dalam batas itu, bridge membalas `429` dengan `Retry-After` dan `stage: "queue"`. 1minAI tidak dipanggil.
- Timeout upstream (`timeoutMs`, 120 detik) mulai setelah giliran didapat. Waktu terburuk satu request: 30 + 120 detik.
- Request yang diputus klien saat menunggu keluar dari antrean tanpa memanggil upstream.
- Tidak ada retry otomatis. Konsekuensinya, model berbeda juga berjalan berurutan, bukan paralel.

Setiap request chat mencatat satu baris log di terminal bridge: `model`, `status`, `stage`, status HTTP asli dari `upstream`, lama antre, dan total waktu. Isi prompt dan API key tidak dicatat. Jika 502 masih muncul, baca kolom `upstream=` untuk melihat status asli dari 1minAI.

Tes model melalui adapter (ganti MODEL_ID dengan ID dari daftar):

```powershell
node .\check.mjs --model "MODEL_ID"
```

Tes lewat router (contoh di bawah memakai 9router di port 20128; sesuaikan URL di `check.mjs` untuk router lain) menggunakan API key router pada environment terminal dan nama rute/combo yang dipilih:

```powershell
$bridgeRouterSecret = Read-Host 'API key 9router' -AsSecureString
$env:NINE_ROUTER_API_KEY = [System.Net.NetworkCredential]::new('', $bridgeRouterSecret).Password
node .\check.mjs --router --model "NAMA_RUTE_ATAU_COMBO"
Remove-Item Env:NINE_ROUTER_API_KEY
Remove-Variable bridgeRouterSecret
```

Tes check memakai hingga dua permintaan generasi berbayar: tool call, lalu jawaban berdasarkan hasil tool simulasi. Tidak mengeksekusi tool nyata. Untuk verifikasi akhir di klien editor (Zed atau VS Code), minta membuat file latihan lalu membacanya ulang dan periksa file sebenarnya.

## Instalasi baru

Node.js 22+ diperlukan, tanpa dependency/npm install. Klik start.cmd, masukkan API key 1minAI; setup membuat key lokal bridge dan config.local.json. Simpan key lokal itu pada custom provider di router atau langsung pada klien. API key 1minAI hanya berada dalam config lokal. Jangan bagikan config.local.json. Bridge hanya mendengarkan di 127.0.0.1:20129; panduan ini mengasumsikan klien, router, dan bridge berada pada host yang sama.

## Batas dan diagnosis

- Tool calling adalah emulasi melalui prompt, bukan fitur native yang terdokumentasi pada endpoint 1minAI. Seluruh riwayat/skema tool dikirim sebagai teks; pemisahan peran tidak setara API native.
- Satu tool per giliran. Adapter memeriksa envelope, nama tool dan beberapa aturan arguments tingkat atas; validasi skema lengkap dan eksekusi tetap milik klien. Izin tool klien tetap berlaku.
- Upstream memakai POST non-streaming. Setelah jawaban lengkap divalidasi, adapter menghasilkan SSE untuk klien/router. Tidak ada token streaming langsung. Hanya teks; gambar, audio, dan file tidak didukung.
- Parameter OpenAI seperti max_tokens, temperature, stop, dan reasoning tidak dipetakan ke upstream. Limit di klien bukan jaminan batas biaya 1minAI. Riwayat dikirim ulang setiap giliran; pantau kredit pada akun 1minAI. Chat Completions tidak mengirim usage; Responses dan Messages mengirim perkiraan.
- Prompt byte budget default 240.000, timeout 120 detik. Tidak ada pemotongan konteks atau retry berbayar otomatis.
- `node diagnose.mjs` menguji DNS/HTTPS tanpa key/generasi. Diagnostik keluar secara normal; process.exit paksa telah dihapus. Assertion terdahulu pada Windows belum direproduksi di lingkungan pengembangan.
- HTTP 429 dengan `stage: "queue"`: antrean menunggu lebih dari `queueWaitMs`; coba lagi. Pada 502, baca `stage` di body error (`upstream-connect`, `upstream-body`, `response-conversion`, atau pesan Tool emulation failed).
- HTTP 401 lokal: periksa bridgeKey di provider. Error upstream 400/404/422: periksa ID model. 401/403: key/izin. 402/429: kredit/limit. 413: kurangi konteks. 504: timeout. Tool emulation failed: model tidak mengikuti protokol; coba model lain.

Validasi v2.0: **26 tes otomatis lulus** dengan upstream tiruan, termasuk antrean dua/tiga request bersamaan, 429 saat antrean habis, dua model berurutan, routing tanpa upstreamModel, kompatibilitas alias lama, cache katalog, serta loop tool dua giliran. Snapshot berasal dari endpoint live. Integrasi v1 telah dikonfirmasi pengguna; v2.0 masih perlu dipasang dan diuji pada instalasi router/klien pengguna.

Tes lokal tanpa kredit: `node --test bridge.test.mjs`.

Sumber:
- https://docs.1min.ai/docs/api/chat-with-ai-api
- https://api.1min.ai/models?feature=UNIFY_CHAT_WITH_AI
- https://github.com/decolua/9router (contoh router)
- https://github.com/decolua/9router/blob/master/src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js
- https://zed.dev/docs/ai/use-api-access#openai-compatible-endpoints
- https://zed.dev/docs/ai/agent-profiles
