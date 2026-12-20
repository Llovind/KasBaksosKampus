# Frontend — KasBaksos Kampus

HTML + CSS + Vanilla JS (`fetch()`), tanpa framework dan tanpa build step. Nginx menyajikan folder ini apa adanya (`./frontend:/usr/share/nginx/html`).

```
frontend/
├── index.html      # Struktur halaman + modal Donasi, Pengeluaran, Konfirmasi
├── css/styles.css  # Tampilan (palet Kitabisa-inspired, responsif 375px–desktop)
└── js/
    ├── api.js      # SEMUA panggilan ke backend (1 fungsi = 1 endpoint)
    └── app.js      # UI: render, filter, form, tombol workflow, toast
```

## Menjalankan

```bash
docker compose up -d --build --scale backend=3
# buka http://localhost:8080
```

Frontend tidak punya data sendiri — semua data berasal dari backend. Kalau backend belum jalan, halaman tetap tampil tetapi daftar akan menampilkan pesan "Gagal memuat data".

---

## Untuk Backend: apa yang dipanggil & diharapkan frontend

Kontrak ini **sama dengan `docs/PRD_BACKEND.md`**. Selama backend mengikuti PRD, frontend langsung jalan.

### Aturan umum
| Hal | Yang diharapkan |
|---|---|
| URL | Relatif, tanpa prefix (`/donations`, bukan `/api/donations`) |
| Header | `X-Handled-By: <container_id>` di setiap respons (dipakai badge "Server:" & tombol "Uji LB") |
| List | `{ "data": [ ... ], "count": n, "container_id": "..." }` |
| 1 item (POST/PUT/PATCH) | `{ "message": "...", "data": { ... }, "container_id": "..." }` |
| Error 400/404 | `{ "error": "Pesan Bahasa Indonesia", "container_id": "..." }` — **teks `error` langsung ditampilkan ke user** |
| Tanggal | ISO-8601 UTC, mis. `2026-12-16T09:00:00Z` |
| Nominal | Integer Rupiah (frontend selalu mengirim angka bulat, bukan string) |

### Endpoint yang dipakai frontend

| Aksi di UI | Request | Body yang dikirim |
|---|---|---|
| Buka halaman / refresh | `GET /summary` | – |
| Tab Donasi + filter | `GET /donations?category=&status=&search=` | – (param kosong tidak dikirim) |
| Kirim donasi | `POST /donations` | `{ donor_name, is_anonymous, nim, category, amount, message }` |
| Edit donasi | `PUT /donations/{id}` | sama dengan POST |
| Verifikasi / Tolak | `PATCH /donations/{id}/status` | `{ "status": "Terverifikasi" }` / `{ "status": "Ditolak" }` |
| Hapus donasi | `DELETE /donations/{id}` | – |
| Tab Pengeluaran + filter | `GET /expenses?category=&status=&search=` | – |
| Catat pengeluaran | `POST /expenses` | `{ title, category, amount, recipient, notes }` |
| Edit pengeluaran | `PUT /expenses/{id}` | sama dengan POST |
| Disalurkan / Batalkan | `PATCH /expenses/{id}/status` | `{ "status": "Disalurkan" }` / `{ "status": "Dibatalkan" }` |
| Hapus pengeluaran | `DELETE /expenses/{id}` | – |
| Tombol "Uji LB" | `GET /health` ×6 | – |

Contoh body `POST /donations` yang benar-benar dikirim:
```json
{
  "donor_name": "Rina Wijaya",
  "is_anonymous": false,
  "nim": "1301220045",
  "category": "Bencana Alam",
  "amount": 50000,
  "message": "Lekas pulih untuk saudara kita."
}
```
Catatan:
- Jika user mencentang anonim tanpa mengisi nama, `donor_name` dikirim sebagai `"Orang Baik"`.
- `nim` dan `message` / `notes` dikirim `""` (string kosong) jika tidak diisi.
- `is_anonymous` di respons boleh `true/false` atau `1/0`.
- `display_name` di respons dipakai untuk nama di kartu; jika tidak ada, frontend memakai `"Orang Baik"` untuk anonim atau `donor_name`.

### Field yang dibaca dari respons
- **`/summary`**: `target_amount`, `total_donations_verified`, `total_donations_pending`, `total_expenses_active`, `available_balance`, `progress_percentage`, `donor_count`
- **Donation**: `id`, `donor_name`, `display_name`, `is_anonymous`, `nim`, `category`, `amount`, `message`, `status`, `created_at`
- **Expense**: `id`, `title`, `category`, `amount`, `recipient`, `notes`, `status`, `created_at`

### Nilai enum (case-sensitive)
- Kategori: `Bencana Alam`, `Pendidikan`, `Kesehatan`, `Panti Asuhan`, `Lingkungan`, `Baksos Umum`
- Status donasi: `Pending`, `Terverifikasi`, `Ditolak` — tombol Verifikasi/Tolak hanya muncul saat `Pending`
- Status pengeluaran: `Diajukan`, `Disalurkan`, `Dibatalkan` — tombol Disalurkan/Batalkan hanya muncul saat `Diajukan`

Jika suatu saat nama endpoint/enum berubah, cukup ubah `CONFIG` di `js/api.js`.
