# PRD — Frontend Developer
## Portal Donasi & Kas Baksos Kampus (Topik #10)

> **Mata Kuliah**: Cloud Computing & Containerization (Tugas Besar UAS)  
> **Peran**: Frontend Developer (HTML, CSS, Vanilla JS — Inspirasi Kitabisa.com)  
> **Inspirasi Produk**: Kitabisa.com (Clean, hangat, transparan, tombol donasi menonjol, filter kategori, doa donatur)  
> **Folder Kerja**: `frontend/`  
> **Integrasi dengan Tim**: Backend (`backend/`) & DevOps (Disajikan langsung oleh Nginx Reverse Proxy di port `8080`)

---

## 1. Latar Belakang & Visi UI/UX

Kita membangun antarmuka web **KasBaksos Kampus**, portal transparansi donasi dan kas baksos mahasiswa yang terinspirasi dari **Kitabisa.com**. Begitu pengguna membuka web, mereka langsung melihat:
1. **Ringkasan Penggalangan Dana & Progress Bar** (total donasi terkumpul, target baksos, total pengeluaran disalurkan, dan saldo kas aktif).
2. **Tombol CTA "Donasi Sekarang"** yang menonjol agar pengguna bisa langsung membuat donasi dari dirinya sendiri (termasuk pilihan nominal cepat ala Kitabisa, mode anonim *"Orang Baik"*, dan kolom doa/pesan dukungan).
3. **Daftar Donasi Masuk + Filter Kategori** berbentuk *category pills/chips* (Semua, Bencana Alam, Pendidikan, Kesehatan, Panti Asuhan, Lingkungan, Baksos Umum), filter status, dan pencarian cepat.
4. **Transparansi Penyaluran Dana (Pos Pengeluaran Bantuan)** agar terlihat jelas bagaimana entitas **Donasi Masuk** terhubung dengan **Pengeluaran Bantuan**, lengkap dengan form pencatatan pengeluaran & aksi perubahan status workflow (`Pending → Terverifikasi/Ditolak` dan `Diajukan → Disalurkan/Dibatalkan`).
5. **Indikator Live Load Balancer (`X-Handled-By`)** — badge kecil di footer/header yang menampilkan Container ID terbaru dari header `X-Handled-By` setiap kali data di-fetch (sangat membantu saat Video Demo UAS untuk membuktikan Nginx Round Robin!).

---

## 2. Batasan Teknis Wajib (Dari Panduan UAS & DevOps)

| Aturan | Ketentuan Wajib | Alasan |
|---|---|---|
| Teknologi | **HTML5, CSS3, Vanilla JavaScript (`fetch()`)** | Syarat wajib panduan UAS: **tanpa framework berat** (NO React, Vue, Next.js, Angular, atau bundler webpack/vite) |
| Static Serving | Semua file berada di folder `frontend/` dengan entry `index.html` | Nginx akan menyalin folder `frontend/` langsung ke `/usr/share/nginx/html` |
| API Base URL | **WAJIB pakai relative path** (misal `fetch('/donations')`, `fetch('/summary')`) | **DILARANG hardcode** `http://localhost:5000` atau IP kontainer! Nginx yang akan mem-proxy path API ke upstream backend |
| Interaksi | Seluruh operasi CRUD wajib **asinkron via `fetch()`** tanpa reload halaman penuh | Ketentuan rubrik UI JS `fetch()` responsif |
| Responsif | Harus rapi di **Desktop (1280px+)** dan **Mobile (375px+)** | Pengalaman ala Kitabisa (mobile-friendly cards) |

---

## 3. Struktur Folder & File yang Diharapkan

```text
frontend/
├── index.html          # Struktur halaman utama + modal form Donasi & Pengeluaran
├── css/
│   └── styles.css      # Styling lengkap (design tokens warna Kitabisa, layout responsif, animasi halus)
└── js/
    ├── api.js          # Wrapper fetch() ke endpoint backend + pembacaan header X-Handled-By
    └── app.js          # State management ringan, rendering UI, filter kategori, form & workflow actions
```

---

## 4. Arahan Desain Visual (Terinspirasi Kitabisa.com)

- **Palet Warna**:
  - Primary Brand Blue (Kitabisa-inspired): `#00AEEF` (hover `#0095D1`)
  - Accent CTA Pink/Magenta (untuk tombol utama "Donasi Sekarang"): `#EC1C69` (hover `#D1145A`)
  - Background Halaman: `#F4F7FA`
  - Permukaan Kartu (Card): `#FFFFFF` dengan border halus `#E5ECF2` dan shadow lembut
  - Teks Utama: `#1E293B`, Teks Sekunder: `#64748B`
  - Status Badges:
    - `Terverifikasi` / `Disalurkan`: Hijau (`#DCFCE7` bg, `#166534` text)
    - `Pending` / `Diajukan`: Kuning/Amber (`#FEF3C7` bg, `#92400E` text)
    - `Ditolak` / `Dibatalkan`: Merah (`#FEE2E2` bg, `#991B1B` text)
- **Tipografi**: Font sans-serif modern (`Plus Jakarta Sans` atau `Inter` via Google Fonts dengan fallback `system-ui, sans-serif`). Format seluruh angka uang menggunakan `Intl.NumberFormat('id-ID')` (contoh: `Rp 150.000`).
- **Nuansa UI**: Bersih, ramah, mudah dipindai dalam 3 detik, ikon kategori jelas (boleh pakai SVG inline / emoji sederhana agar zero-dependency & cepat load).

---

## 5. Rincian Fitur & Komponen Halaman

### 5.1 Navbar / Header
- Logo & judul: **KasBaksos Kampus** (*Portal Transparansi Dana Sosial Mahasiswa*).
- Tombol cepat: **"Donasi Sekarang"** (membuka modal/form buat donasi baru) dan **"Catat Pengeluaran"** (membuka modal/form pengeluaran bantuan).
- Indikator status kecil (pill): `Server: <container_id>` yang diperbarui otomatis setiap kali response API datang dari header `X-Handled-By` (atau fallback field `container_id` di JSON). Tambahkan tombol kecil **"Refresh / Uji LB"** agar saat demo dosen tinggal klik dan langsung melihat Container ID berganti-ganti (Round Robin).

### 5.2 Hero Section & Ringkasan Transparansi Kas (Ala Halaman Kampanye Kitabisa)
Data diambil dari `GET /summary`:
- Headline singkat: *"Bersama Wujudkan Baksos Kampus yang Transparan"*.
- **Progress Bar Donasi Terkumpul**:
  - Menampilkan nominal terkumpul (`total_donations_verified`) dari target (`target_amount`), plus persentase (`progress_percentage%`).
  - Menampilkan jumlah donatur (`donor_count`) dan nominal masih menunggu verifikasi (`total_donations_pending`).
- **4 Kartu Statistik (KPI Cards)**:
  1. **Donasi Terverifikasi** (`total_donations_verified`)
  2. **Total Pengeluaran Bantuan** (`total_expenses_active`)
  3. **Saldo Kas Tersedia** (`available_balance`) — disorot jelas!
  4. **Menunggu Verifikasi** (`total_donations_pending`)
- Tombol CTA besar **"Donasi Sekarang"**.

### 5.3 Navigasi Tab Utama (2 Entitas Terhubung)
Buat 2 tab yang mulus berpindah tanpa reload:
1. **Tab 1: Daftar Donasi Masuk** *(default aktif saat web dibuka)*
2. **Tab 2: Transparansi Pengeluaran Bantuan** *(menampilkan alokasi dana dari kas)*

### 5.4 Filter Kategori & Pencarian (Wajib di Tab Donasi & Tab Pengeluaran)
- **Baris Filter Kategori (Horizontal Pills/Chips ala Kitabisa)**:
  - `Semua`
  - `Bencana Alam`
  - `Pendidikan`
  - `Kesehatan`
  - `Panti Asuhan`
  - `Lingkungan`
  - `Baksos Umum`
- **Filter Status** (dropdown/pill):
  - Pada Tab Donasi: `Semua Status`, `Terverifikasi`, `Pending`, `Ditolak`
  - Pada Tab Pengeluaran: `Semua Status`, `Disalurkan`, `Diajukan`, `Dibatalkan`
- **Kotak Pencarian**: Mencari nama donatur/pesan (pada tab Donasi) atau judul/penerima (pada tab Pengeluaran).
- Saat filter berubah, panggil API dengan query string:
  - `GET /donations?category=...&status=...&search=...`
  - `GET /expenses?category=...&status=...&search=...`

### 5.5 Daftar Kartu Donasi (Tab 1 — Ala Feed "Doa-doa Orang Baik" Kitabisa)
Setiap kartu donasi menampilkan:
- **Avatar Inisial** (lingkaran warna lembut dengan inisial nama atau ikon hati jika anonim).
- **Nama Donatur** (`display_name` — otomatis `"Orang Baik"` jika anonim) + NIM (jika tidak anonim dan diisi).
- **Nominal Donasi** besar & tebal (`Rp 100.000`).
- **Badge Kategori** + **Badge Status** (`Pending` / `Terverifikasi` / `Ditolak`).
- **Doa / Pesan Dukungan** (tampil seperti kutipan hangat ala Kitabisa).
- **Waktu Donasi** (format tanggal/jam Indonesia yang mudah dibaca).
- **Aksi Pengelolaan / Workflow** (untuk demo CRUD & perubahan status):
  - Jika status `Pending`: tombol **"Verifikasi"** (`PATCH /donations/{id}/status` → `Terverifikasi`) dan **"Tolak"** (`Ditolak`).
  - Tombol **"Edit"** (membuka modal edit donasi → `PUT /donations/{id}`).
  - Tombol **"Hapus"** (konfirmasi lalu `DELETE /donations/{id}`). Jika backend mengembalikan `400` (karena dana sudah terpakai untuk pengeluaran), tampilkan toast error dari backend secara jelas!

### 5.6 Fitur "Buat Donasi dari Diri Sendiri" (Modal / Form Donasi)
Saat tombol **"Donasi Sekarang"** diklik, muncul modal yang ramah & cepat diisi ala Kitabisa:
- **Pilih Nominal Cepat (Quick Amount Chips)**: `Rp 10.000`, `Rp 25.000`, `Rp 50.000`, `Rp 100.000`, `Rp 250.000`, atau input nominal bebas (minimal `Rp 1.000`).
- **Pilih Kategori Baksos** (dropdown/chips dari 6 kategori valid).
- **Nama Donatur** + **Checkbox "Sembunyikan nama saya (Donasi sebagai Orang Baik)"** (`is_anonymous`).
- **NIM / Prodi** *(opsional)*.
- **Doa & Pesan Dukungan** *(textarea opsional, maks 300 karakter dengan counter)*.
- Submit → `POST /donations` → tampilkan toast sukses ("Terima kasih! Donasi berhasil dicatat dan menunggu verifikasi."), tutup modal, lalu otomatis refresh `GET /summary` dan `GET /donations`.

### 5.7 Daftar & Form Pengeluaran Bantuan (Tab 2 — Transparansi Kas)
- Menampilkan **info Saldo Kas Tersedia** di atas daftar pengeluaran agar pengguna/panitia tahu sisa dana yang boleh dialokasikan.
- Setiap kartu pengeluaran menampilkan: Judul pos, Kategori, Nominal (`Rp ...`), Penerima manfaat, Catatan rincian, Waktu, dan Badge Status (`Diajukan` / `Disalurkan` / `Dibatalkan`).
- **Aksi Workflow Pengeluaran**:
  - Jika status `Diajukan`: tombol **"Tandai Disalurkan"** (`PATCH /expenses/{id}/status` → `Disalurkan`) dan **"Batalkan"** (`Dibatalkan`).
  - Tombol **"Edit"** (`PUT /expenses/{id}`) dan **"Hapus"** (`DELETE /expenses/{id}`).
- **Modal "Catat Pengeluaran Bantuan"**:
  - Field: Judul Pengeluaran, Kategori (6 kategori valid), Nominal (`Rp`), Penerima Manfaat, Rincian/Catatan.
  - Submit → `POST /expenses`. Jika nominal melebihi saldo kas, tampilkan pesan error `400` dari backend di dalam form/toast tanpa crash!

### 5.8 UX Polish & Error Handling (Penentu Nilai Maksimal Rubrik)
- **Toast Notification**: Feedback visual sukses/gagal (hijau/merah) untuk setiap operasi `POST`, `PUT`, `PATCH`, `DELETE`.
- **Loading State**: Indikator loading (spinner/skeleton sederhana) saat `fetch()` sedang berlangsung.
- **Empty State**: Tampilan informatif jika hasil filter kategori/pencarian kosong (misal *"Belum ada donasi di kategori ini. Jadilah Orang Baik pertama!"* + tombol donasi).
- **Client-side Validation**: Cegah submit form jika field wajib kosong atau nominal `< 1000`, sambil tetap menampilkan pesan validasi server jika backend mengembalikan `400`/`404`.

---

## 6. Referensi Singkat Endpoint Backend (Kontrak Integrasi)

Seluruh panggilan `fetch()` menggunakan **relative URL** (tanpa host/port):

- `GET /summary` — Data ringkasan kas & progress bar
- `GET /donations?category=&status=&search=` — Ambil daftar donasi
- `POST /donations` — Tambah donasi baru
- `PUT /donations/{id}` — Edit donasi
- `PATCH /donations/{id}/status` — Ubah status donasi (`{ "status": "Terverifikasi" | "Ditolak" | "Pending" }`)
- `DELETE /donations/{id}` — Hapus donasi
- `GET /expenses?category=&status=&search=` — Ambil daftar pengeluaran
- `POST /expenses` — Tambah pengeluaran bantuan
- `PUT /expenses/{id}` — Edit pengeluaran
- `PATCH /expenses/{id}/status` — Ubah status pengeluaran (`{ "status": "Disalurkan" | "Dibatalkan" | "Diajukan" }`)
- `DELETE /expenses/{id}` — Hapus pengeluaran
- `GET /health` — Cek status server + Container ID

**Cara membaca bukti Load Balancer di `api.js`**:
```javascript
const response = await fetch(url, options);
const handledBy = response.headers.get('X-Handled-By');
const payload = await response.json();
const containerId = handledBy || payload.container_id || '-';
// Update badge "Server: <containerId>" di navbar
```

---

## 7. Checklist Acceptance Criteria (Definition of Done)

Sebelum push / buka Pull Request ke branch utama GitHub, pastikan semua poin ini lulus:
- [ ] Murni HTML, CSS, dan Vanilla JS (`fetch()`) — tidak membutuhkan `npm install` atau build step.
- [ ] Tidak ada URL hardcoded (`localhost:5000`, `127.0.0.1`, dll.) di seluruh file JS.
- [ ] Halaman utama langsung menampilkan progress bar kas, daftar donasi, filter 6 kategori, dan tombol **"Donasi Sekarang"**.
- [ ] User bisa membuat donasi baru (termasuk quick nominal, opsi anonim, dan pesan dukungan) dan langsung muncul di daftar tanpa reload halaman.
- [ ] Filter kategori, filter status, dan pencarian bekerja mulus di tab Donasi maupun tab Pengeluaran.
- [ ] Semua aksi CRUD & perubahan status (`Pending → Terverifikasi/Ditolak`, `Diajukan → Disalurkan/Dibatalkan`, Edit, Delete) berfungsi dan error dari backend (`400`/`404`) ditampilkan rapi lewat toast/alert.
- [ ] Badge `X-Handled-By` / Container ID tampil di UI dan berubah saat request di-refresh di balik Nginx Load Balancer.
- [ ] Tampilan responsif di desktop & mobile, dan riwayat commit atas nama sendiri tercatat di repo GitHub kelompok.
