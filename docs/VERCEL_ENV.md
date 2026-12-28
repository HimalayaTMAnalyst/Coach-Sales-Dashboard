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

## 3. DMA — dari Himalaya Sales Dashboard (dipakai)

App login ke Sales Dashboard dengan akun khusus, mengambil dataset DMA yang sudah dipublikasikan di sana, lalu meringkasnya.
Angka DMA jadi **sama persis** dengan dashboard DMA, tanpa akses Fabric/IT.

| Key | Nilai / sumber |
| --- | --- |
| `SALES_DASHBOARD_URL` | *Opsional* — default `https://sales-himalaya.web.id`. |
| `SALES_DASHBOARD_USERNAME` | Username akun Sales Dashboard khusus untuk Coach Sales (dibuat Superadmin, role Trade Marketing). |
| `SALES_DASHBOARD_PASSWORD` | Password akun itu. Jika password diganti di Sales Dashboard, ganti juga di sini lalu redeploy. |

Bila kedua key ini terisi, sumber ini yang dipakai; bagian 4 (Fabric) hanya cadangan dan boleh dikosongkan.

## 4. DMA — Microsoft Fabric langsung (cadangan)

| Key | Nilai / sumber |
| --- | --- |
| `FABRIC_SQL_HOST` | Sama dengan `FABRIC_SQL_HOST` di `.env.local` **Himalaya Sales Dashboard** (SQL endpoint Fabric, `….datawarehouse.fabric.microsoft.com`). |
| `FABRIC_DATABASE` | Sama dengan `FABRIC_DATABASE` di `.env.local` Sales Dashboard. |
| `FABRIC_DMA_TABLE` | `analytics.secondary_dma_sales` (sama dengan Sales Dashboard). |
| `FABRIC_TENANT_ID` | Directory (tenant) ID Himalaya (= `DMA_SOD_GRAPH_TENANT_ID` Sales Dashboard). |
| `FABRIC_CLIENT_ID` | *Opsional* — app Entra **OCR Extraction** → Application (client) ID. Cadangan bila login akun Microsoft tidak dipakai. |
| `FABRIC_CLIENT_SECRET` | *Opsional* — client secret OCR Extraction. **Kedaluwarsa 11-08-2028.** |
| `FABRIC_TOKEN_ENCRYPTION_KEY` | *Opsional* — 32 byte base64. Kosong = kunci diturunkan dari `SESSION_SECRET`. |

### Cara login ke Fabric (dipakai: akun Microsoft, sama seperti Sales Dashboard)

1. Login app sebagai `tm` → **Admin → Koneksi DMA → Hubungkan akun Microsoft**.
2. Buka `microsoft.com/devicelogin`, masukkan kode yang tampil, login dengan akun kantor yang **sudah bisa membuka data DMA di Fabric**.
3. App otomatis menjalankan sync pertama. Selanjutnya sync harian 06.00 WIB memakai login itu (token terenkripsi di Redis).

Login perlu diulang bila password akun berganti, akun dinonaktifkan, atau 90 hari tanpa sync. Panel Admin menampilkan pesan bila ini terjadi.
Bila akun Microsoft terhubung, login itu yang dipakai; service principal (OCR Extraction) hanya cadangan dan baru bisa jalan setelah IT
memberinya akses **Viewer** di workspace Fabric + mengaktifkan *Service principals can use Fabric APIs*.

## Tidak dipakai di Vercel

`INSECURE_COOKIES`, `APP_PORT` hanya untuk Docker/lokal. `NODE_ENV` dan `VERCEL` diisi otomatis oleh Vercel.
Key Sales Dashboard lainnya (`PG*`, `REDIS_URL`, `DMA_SOLID_*`, `TEAMS_WEBHOOK_URL`, dll.) **tidak diperlukan** di app ini.
