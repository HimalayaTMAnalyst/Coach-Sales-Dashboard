# Environment variables Vercel

Daftar semua key yang harus ada di **Vercel → Project `coach-sales-himalaya` → Settings → Environment Variables**
(environment: Production, dan Preview bila dipakai).

> Repo ini publik: **nilai rahasia tidak ditulis di sini.** Nilai lengkapnya ada di file lokal `.env.vercel`
> (di-`.gitignore`, tidak pernah di-commit). Cara tercepat: Vercel → Environment Variables → **Import .env** /
> paste isi `.env.vercel`. Setelah mengubah env, **Redeploy** agar nilainya terpakai.

## 1. Aplikasi (wajib)

| Key | Nilai / sumber | Catatan |
| --- | --- | --- |
| `SESSION_SECRET` | String acak panjang (≥ 32 karakter) | Menandatangani cookie login. Ganti = semua user logout. |
| `DEMO_PASSWORD` | Password kuat | Password semua akun (`tm`, `brm.*`) sampai SSO tersedia. |
| `SHOW_DEMO_ACCOUNTS` | `false` | Wajib `false` di URL publik (menyembunyikan tombol akun & hint password). |
| `CRON_SECRET` | String acak (satu baris, tanpa spasi/enter) | Dipakai Vercel Cron untuk `/api/jobs/run` (alert + sync DMA, setiap hari 06.00 WIB). |
| `DEMO_AUTO_RESEED` | `true` | Data demo dibuat ulang saat ganti bulan. Ubah ke `false` setelah data asli di-upload. |
| `DEMO_TODAY` | *(kosongkan)* | Opsional, hanya untuk demo: kunci "hari ini" (`YYYY-MM-DD`). |

## 2. Penyimpanan data (otomatis dari integrasi Upstash)

| Key | Sumber |
| --- | --- |
| `KV_REST_API_URL` | Diisi otomatis oleh integrasi **Vercel ↔ Upstash** (database `upstash-kv-green-button`). |
| `KV_REST_API_TOKEN` | Idem. Jangan diisi manual. |
| `KV_PREFIX` | Opsional: awalan key Redis bila satu database dipakai beberapa app. |

(`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` juga diterima sebagai alternatif nama.)

## 3. DMA — Microsoft Fabric (secondary sales)

| Key | Nilai / sumber |
| --- | --- |
| `FABRIC_SQL_HOST` | Sama dengan `FABRIC_SQL_HOST` di `.env.local` **Himalaya Sales Dashboard** (SQL endpoint Fabric, `….datawarehouse.fabric.microsoft.com`). |
| `FABRIC_DATABASE` | Sama dengan `FABRIC_DATABASE` di `.env.local` Sales Dashboard. |
| `FABRIC_DMA_TABLE` | `analytics.secondary_dma_sales` (sama dengan Sales Dashboard). |
| `FABRIC_TENANT_ID` | App Entra **OCR Extraction** → *Directory (tenant) ID* (= `DMA_SOD_GRAPH_TENANT_ID` Sales Dashboard). |
| `FABRIC_CLIENT_ID` | App Entra **OCR Extraction** → *Application (client) ID* (= `DMA_SOD_GRAPH_CLIENT_ID`). |
| `FABRIC_CLIENT_SECRET` | App Entra **OCR Extraction** → *client secret value* (= `DMA_SOD_GRAPH_CLIENT_SECRET`). **Kedaluwarsa 11-08-2028** — perbarui sebelum tanggal itu. |

Prasyarat di sisi IT / admin Fabric (tanpa ini sync gagal dengan *"requested resource was not found"*):

1. Fabric Admin portal → Tenant settings → aktifkan **Service principals can use Fabric APIs** (untuk app ini / grupnya).
2. Workspace Fabric tempat data DMA → **Manage access** → tambahkan app **OCR Extraction** sebagai **Viewer**.

Cek: Admin → panel *Koneksi DMA* → **Sync DMA sekarang**. Jika key belum lengkap, panel menampilkan nama key yang kosong.

## Tidak dipakai di Vercel

`INSECURE_COOKIES`, `APP_PORT` hanya untuk Docker/lokal. `NODE_ENV` dan `VERCEL` diisi otomatis oleh Vercel.
Key Sales Dashboard lainnya (`PG*`, `REDIS_URL`, `FABRIC_TOKEN_ENCRYPTION_KEY`, `DMA_SOLID_*`, `TEAMS_WEBHOOK_URL`, dll.) **tidak diperlukan** di app ini.
