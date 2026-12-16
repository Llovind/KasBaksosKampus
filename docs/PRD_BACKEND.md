# PRD — Backend Developer
## Portal Donasi & Kas Baksos Kampus (Topik #10)

> **Mata Kuliah**: Cloud Computing & Containerization (Tugas Besar UAS)  
> **Peran**: Backend Developer (Python REST API & Database Persistence)  
> **Inspirasi Produk**: Kitabisa.com (Portal donasi mahasiswa + transparansi kas & penyaluran baksos)  
> **Folder Kerja**: `backend/`  
> **Integrasi dengan Tim**: Frontend (`frontend/`) & DevOps (Docker, Nginx Load Balancer, Named Volume `social-charity-data`, Grafana k6, Jenkins CI/CD)

---

## 1. Latar Belakang & Tujuan

Kita membangun aplikasi web **KasBaksos Kampus**, sebuah portal transparansi donasi dan kas bakti sosial mahasiswa yang terinspirasi dari **Kitabisa.com**. Pengguna dapat melihat daftar donasi yang masuk, menyaring berdasarkan kategori kegiatan sosial, mengirimkan donasi baru dari diri sendiri beserta pesan/doa dukungan, serta memantau secara transparan ke mana dana tersebut disalurkan (pos pengeluaran bantuan).

Dari sisi penilaian UAS Cloud Computing, Backend bertanggung jawab memastikan:
1. **Relasi 2 Entitas & Alur Status (Workflow)** berjalan akurat (bukan CRUD tunggal seperti UTS).
2. **REST API lengkap** (`GET`, `POST`, `PUT/PATCH`, `DELETE`) dengan validasi input ketat dan kode status HTTP yang tepat (`200`, `201`, `400`, `404`).
3. **Siap Horizontal Scaling (`--scale backend=N`) & Stress Test k6** — aman diakses secara paralel oleh ≥ 2–3 replika kontainer pada satu Named Volume bersama, dengan target latency `p(95) < 300ms` dan error rate `< 1%`.
4. **Identitas Kontainer & Health Check** tersedia untuk pembuktian Nginx Round Robin Load Balancing dan Jenkins CI/CD Stage 4.

---

## 2. Stack Teknis & Batasan Wajib

| Komponen | Spesifikasi Wajib | Alasan Teknis (DevOps & Rubrik) |
|---|---|---|
| Bahasa | Python 3.11+ | Ketentuan wajib panduan UAS |
| Framework | **Flask** + **Gunicorn** (atau WSGI production) | Performa tinggi saat stress test Grafana k6 (target `p95 < 300ms`) |
| Penyimpanan | **SQLite** (file `.db`) | Aman untuk akses paralel multi-replika dibanding file JSON mentah |
| Lokasi DB | Baca dari env `DB_PATH` (default: `/data/charity.db`) | DevOps akan me-mount Docker Named Volume `social-charity-data` ke `/data` |
| Port | Baca dari env `PORT` (default: `5000`), bind `0.0.0.0` | Kontainer backend tidak mengekspos port host; diakses Nginx via network `app-net` |
| Syntax Check | Wajib lolos `python3 -m py_compile` | Diuji otomatis di Jenkins CI/CD Stage 2 (`Syntax & Integrity Test`) |

> **Peringatan Kritis untuk Multi-Replika & k6:**
> - **WAJIB aktifkan SQLite WAL Mode** (`PRAGMA journal_mode=WAL;`) dan **`PRAGMA busy_timeout=5000;`** serta `sqlite3.connect(DB_PATH, timeout=10)` setiap kali membuka koneksi. Tanpa ini, saat DevOps menjalankan `docker compose up -d --scale backend=3` dan k6 mengirim puluhan request paralel, SQLite akan error `database is locked` dan menggagalkan syarat error rate `< 1%`.
> - **Stateless**: Jangan menyimpan data donasi/pengeluaran di variabel memori Python (`list`/`dict` global), karena tiap request bisa masuk ke kontainer yang berbeda akibat Nginx Round Robin.

---

## 3. Struktur Folder & File yang Diharapkan

```text
backend/
├── app.py              # Entry point Flask, routing API, error handler
├── db.py               # Inisialisasi SQLite (WAL mode), schema tabel, seed data idempotent
├── validators.py       # Fungsi validasi payload & aturan bisnis (opsional, boleh digabung rapi)
├── requirements.txt    # Daftar dependency (minimal: flask, gunicorn)
└── tests/              # (Opsional, sangat dianjurkan) unit test sederhana untuk CI Stage 2
    └── test_api.py
```

*(Catatan: `Dockerfile` akan dikoordinasikan/dibuat oleh DevOps, pastikan `app.py` mengekspos objek `app` agar bisa dijalankan via `gunicorn --bind 0.0.0.0:5000 --workers 2 --threads 4 app:app`.)*

---

## 4. Model Data & Relasi 2 Entitas

### 4.1 Daftar Kategori Valid (Enum — Sinkron dengan Frontend)
Hanya 6 kategori berikut yang valid (case-sensitive):
1. `Bencana Alam`
2. `Pendidikan`
3. `Kesehatan`
4. `Panti Asuhan`
5. `Lingkungan`
6. `Baksos Umum`

### 4.2 Tabel 1: `donations` (Entitas Donasi Masuk)

| Kolom | Tipe | Aturan & Keterangan |
|---|---|---|
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` | ID unik donasi |
| `donor_name` | `TEXT NOT NULL` | Nama donatur. Jika `is_anonymous = 1` dan kosong, isi `"Orang Baik"` |
| `is_anonymous` | `INTEGER NOT NULL DEFAULT 0` | `0` = tampilkan nama asli, `1` = tampilkan sebagai anonim (`"Orang Baik"`) |
| `nim` | `TEXT DEFAULT ''` | NIM / identitas mahasiswa (opsional) |
| `category` | `TEXT NOT NULL` | Salah satu dari 6 kategori valid |
| `amount` | `INTEGER NOT NULL` | Nominal donasi dalam Rupiah (bilangan bulat, minimal `1000`) |
| `message` | `TEXT DEFAULT ''` | Doa atau pesan dukungan ala Kitabisa (maks 300 karakter) |
| `status` | `TEXT NOT NULL DEFAULT 'Pending'` | Enum workflow: `'Pending'`, `'Terverifikasi'`, `'Ditolak'` |
| `created_at` | `TEXT NOT NULL` | Timestamp ISO-8601 UTC (misal `2026-12-16T09:00:00Z`) |
| `updated_at` | `TEXT NOT NULL` | Timestamp ISO-8601 UTC terakhir diubah |

### 4.3 Tabel 2: `expenses` (Entitas Pos Pengeluaran Bantuan)

| Kolom | Tipe | Aturan & Keterangan |
|---|---|---|
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` | ID unik pengeluaran |
| `title` | `TEXT NOT NULL` | Nama pos pengeluaran (misal `"50 Paket Sembako Panti Asuhan Harapan"`) |
| `category` | `TEXT NOT NULL` | Salah satu dari 6 kategori valid |
| `amount` | `INTEGER NOT NULL` | Nominal pengeluaran dalam Rupiah (bilangan bulat, minimal `1000`) |
| `recipient` | `TEXT NOT NULL` | Penerima manfaat / lokasi penyaluran |
| `notes` | `TEXT DEFAULT ''` | Rincian transparansi pengeluaran (maks 500 karakter) |
| `status` | `TEXT NOT NULL DEFAULT 'Diajukan'` | Enum workflow: `'Diajukan'`, `'Disalurkan'`, `'Dibatalkan'` |
| `created_at` | `TEXT NOT NULL` | Timestamp ISO-8601 UTC |
| `updated_at` | `TEXT NOT NULL` | Timestamp ISO-8601 UTC terakhir diubah |

### 4.4 Aturan Bisnis & Integritas Relasi 2 Entitas (Wajib)

1. **Perhitungan Kas**:
   - `total_donations_verified` = `SUM(amount)` dari `donations` dengan `status = 'Terverifikasi'`
   - `total_donations_pending` = `SUM(amount)` dari `donations` dengan `status = 'Pending'`
   - `total_expenses_active` = `SUM(amount)` dari `expenses` dengan `status IN ('Diajukan', 'Disalurkan')`
   - `total_expenses_disbursed` = `SUM(amount)` dari `expenses` dengan `status = 'Disalurkan'`
   - **`available_balance` (Saldo Kas Tersedia)** = `total_donations_verified - total_expenses_active`
   - `target_amount` = baca dari env `TARGET_AMOUNT` (default `10000000` / Rp 10.000.000)

2. **Validasi Pengeluaran terhadap Saldo Donasi**:
   - Saat membuat pengeluaran baru (`POST /expenses`), jika `amount > available_balance`, tolak dengan **`400 Bad Request`**.
   - Saat memperbarui pengeluaran (`PUT /expenses/{id}` atau `PATCH /expenses/{id}/status`) yang menaikkan `amount` atau mengubah status dari `Dibatalkan` kembali ke `Diajukan`/`Disalurkan`, hitung ulang dampak saldo; jika saldo menjadi `< 0`, tolak dengan **`400 Bad Request`**.

3. **Validasi Penghapusan / Pembatalan Donasi**:
   - Saat menghapus donasi (`DELETE /donations/{id}`) atau mengubah status donasi dari `Terverifikasi` menjadi `Pending`/`Ditolak`: cek apakah `(available_balance - donation.amount) < 0`. Jika ya, tolak dengan **`400 Bad Request`** dengan pesan bahwa dana tersebut sudah dialokasikan ke pengeluaran aktif.

4. **Alur Perubahan Status (Workflow)**:
   - **Donasi**: `Pending` → `Terverifikasi` atau `Ditolak` (mendukung juga koreksi balik sepanjang validasi saldo terpenuhi).
   - **Pengeluaran**: `Diajukan` → `Disalurkan` atau `Dibatalkan`.

5. **Seed Data Awal (Idempotent)**:
   - Saat inisialisasi DB, jika tabel `donations` dan `expenses` masih 0 baris, masukkan data contoh awal secara otomatis (misal 6 donasi di berbagai kategori — sebagian `Terverifikasi`, sebagian `Pending` — dan 2 pengeluaran bantuan agar total saldo positif dan web langsung terlihat hidup seperti Kitabisa saat pertama dibuka).
   - Gunakan mekanisme aman (cek `COUNT(*)` di dalam transaksi SQLite `BEGIN IMMEDIATE`) agar saat 2–3 replika start bersamaan tidak terjadi duplikasi seed data.

---

## 5. Kontrak API Lengkap (Sinkron dengan Frontend & DevOps)

### 5.1 Konvensi Global Respons & Header
- **Format**: `Content-Type: application/json`
- **Header Wajib di SEMUA Respons**:
  ```http
  X-Handled-By: <container_id>
  ```
  Nilai `<container_id>` diambil dari `socket.gethostname()`.
- **Field Wajib di SEMUA Body JSON**:
  Sertakan `"container_id": "<container_id>"` pada root object respons.
- **Format Error Standar (`400`, `404`, `500`)**:
  ```json
  {
    "error": "Pesan error yang jelas dalam Bahasa Indonesia",
    "container_id": "a1b2c3d4e5f6"
  }
  ```

### 5.2 Daftar Endpoint

| Method | Endpoint | Fungsi | Status Sukses | Error |
|---|---|---|---|---|
| `GET` | `/health` | Health check untuk Jenkins & Docker | `200` | `500` |
| `GET` | `/summary` | Ringkasan kas, progress target, total donatur, breakdown kategori | `200` | - |
| `GET` | `/donations` | List donasi + filter `?category=`, `?status=`, `?search=` | `200` | `400` |
| `GET` | `/donations/{id}` | Detail 1 donasi | `200` | `404` |
| `POST` | `/donations` | Buat donasi baru (dari user sendiri) | `201` | `400` |
| `PUT` | `/donations/{id}` | Edit data dan/atau status donasi | `200` | `400`, `404` |
| `PATCH` | `/donations/{id}/status` | Ubah status donasi (`Pending` / `Terverifikasi` / `Ditolak`) | `200` | `400`, `404` |
| `DELETE` | `/donations/{id}` | Hapus donasi (dengan cek integritas saldo) | `200` | `400`, `404` |
| `GET` | `/expenses` | List pengeluaran bantuan + filter `?category=`, `?status=`, `?search=` | `200` | `400` |
| `GET` | `/expenses/{id}` | Detail 1 pengeluaran | `200` | `404` |
| `POST` | `/expenses` | Catat pengeluaran bantuan baru (cek saldo cukup) | `201` | `400` |
| `PUT` | `/expenses/{id}` | Edit data dan/atau status pengeluaran | `200` | `400`, `404` |
| `PATCH` | `/expenses/{id}/status` | Ubah status pengeluaran (`Diajukan` / `Disalurkan` / `Dibatalkan`) | `200` | `400`, `404` |
| `DELETE` | `/expenses/{id}` | Hapus pengeluaran bantuan | `200` | `404` |

### 5.3 Contoh Payload & Respons Utama

#### `GET /health`
```json
{
  "status": "ok",
  "service": "kas-baksos-backend",
  "database": "connected",
  "container_id": "8f4c12a9b301"
}
```

#### `GET /summary`
```json
{
  "target_amount": 10000000,
  "total_donations_verified": 4250000,
  "total_donations_pending": 350000,
  "total_expenses_active": 1500000,
  "total_expenses_disbursed": 1000000,
  "available_balance": 2750000,
  "progress_percentage": 42.5,
  "donor_count": 12,
  "expense_count": 3,
  "categories": [
    "Bencana Alam",
    "Pendidikan",
    "Kesehatan",
    "Panti Asuhan",
    "Lingkungan",
    "Baksos Umum"
  ],
  "by_category": {
    "Bencana Alam": { "donations": 1500000, "expenses": 500000, "count": 4 },
    "Pendidikan": { "donations": 1000000, "expenses": 0, "count": 3 }
  },
  "container_id": "8f4c12a9b301"
}
```

#### `GET /donations?category=Pendidikan&status=Terverifikasi&search=budi`
Urutkan default dari yang terbaru (`ORDER BY id DESC`).
```json
{
  "data": [
    {
      "id": 7,
      "donor_name": "Budi Santoso",
      "display_name": "Budi Santoso",
      "is_anonymous": false,
      "nim": "1301220001",
      "category": "Pendidikan",
      "amount": 100000,
      "message": "Semoga bermanfaat untuk adik-adik baksos!",
      "status": "Terverifikasi",
      "created_at": "2026-12-16T09:10:00Z",
      "updated_at": "2026-12-16T09:12:00Z"
    }
  ],
  "count": 1,
  "container_id": "8f4c12a9b301"
}
```
*(Catatan: jika `is_anonymous` bernilai `true`, `display_name` otomatis dikembalikan sebagai `"Orang Baik"`.)*

#### `POST /donations`
Request:
```json
{
  "donor_name": "Rina Wijaya",
  "is_anonymous": false,
  "nim": "1301220045",
  "category": "Bencana Alam",
  "amount": 50000,
  "message": "Lekas pulih untuk saudara kita di lokasi bencana."
}
```
Response (`201 Created`):
```json
{
  "message": "Donasi berhasil dicatat dan menunggu verifikasi",
  "data": {
    "id": 8,
    "donor_name": "Rina Wijaya",
    "display_name": "Rina Wijaya",
    "is_anonymous": false,
    "nim": "1301220045",
    "category": "Bencana Alam",
    "amount": 50000,
    "message": "Lekas pulih untuk saudara kita di lokasi bencana.",
    "status": "Pending",
    "created_at": "2026-12-16T09:20:00Z",
    "updated_at": "2026-12-16T09:20:00Z"
  },
  "container_id": "8f4c12a9b301"
}
```

#### `PATCH /donations/{id}/status`
Request:
```json
{
  "status": "Terverifikasi"
}
```
Response (`200 OK`): mengembalikan `data` terbaru + `container_id`.

#### `POST /expenses`
Request:
```json
{
  "title": "Pembelian 30 Paket Sembako",
  "category": "Panti Asuhan",
  "amount": 750000,
  "recipient": "Panti Asuhan Kasih Bunda",
  "notes": "Beras 5kg, minyak goreng, gula, dan susu."
}
```
Response (`201 Created`): mengembalikan `data` pengeluaran baru (status default `'Diajukan'`) + `container_id`.

---

## 6. Daftar Validasi Input Wajib (`400 Bad Request`)

Backend wajib menolak request invalid dengan pesan jelas (jangan pernah return `500` karena input user!):
- Body bukan JSON valid → `400`
- `donor_name` kosong saat `is_anonymous = false` → `400`
- `category` tidak ada dalam daftar 6 kategori valid → `400`
- `amount` bukan bilangan bulat positif atau `< 1000` → `400`
- `message` > 300 karakter atau `notes` > 500 karakter → `400`
- `status` tidak sesuai enum yang diizinkan → `400`
- `title` atau `recipient` kosong pada `POST /expenses` → `400`
- Pengeluaran melebihi `available_balance` → `400`
- Menghapus/membatalkan donasi `Terverifikasi` yang menyebabkan saldo minus → `400`
- ID tidak ditemukan pada `GET`/`PUT`/`PATCH`/`DELETE` → `404`

---

## 7. Checklist Acceptance Criteria (Definition of Done)

Sebelum push / buka Pull Request ke branch utama GitHub, pastikan semua poin ini lulus:
- [ ] `python3 -m py_compile backend/app.py backend/db.py` lulus tanpa error.
- [ ] Semua 14 endpoint pada Bagian 5.2 berfungsi dan mengembalikan status HTTP yang tepat (`200`, `201`, `400`, `404`).
- [ ] Header `X-Handled-By` dan field JSON `container_id` muncul di **setiap** respons.
- [ ] SQLite menggunakan `DB_PATH` dari environment variable, WAL mode aktif, dan `busy_timeout` terpasang.
- [ ] Validasi relasi saldo donasi ↔ pengeluaran bekerja akurat (saldo tidak bisa minus).
- [ ] Filter `?category=`, `?status=`, dan `?search=` pada `GET /donations` dan `GET /expenses` berfungsi.
- [ ] Seed data awal berjalan idempotent tanpa duplikasi jika dijalankan berulang.
- [ ] Riwayat commit atas nama sendiri tercatat rapi di repo GitHub kelompok.
