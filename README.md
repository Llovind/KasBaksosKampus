# KasBaksos Kampus

Portal pencatatan dan transparansi dana bakti sosial mahasiswa berbasis kontainer. Aplikasi ini menghubungkan dua entitas data yang saling tervalidasi: **donasi masuk (`donations`)** dan **pengeluaran bantuan (`expenses`)**, dengan distribusi beban melalui Nginx Load Balancer, persistensi data di Docker Named Volume, uji performa Grafana k6, serta otomatisasi deployment menggunakan Jenkins.

**Mata Kuliah:** Cloud Computing & Containerization (Tugas Besar UAS)  
**Topik:** #10 — Portal Donasi & Kas Baksos Kampus  
**Dosen Pengampu:** CSO  
**Video Demo:** [Google Drive — TUBES_CC](https://drive.google.com/drive/folders/1iNmrF6KFgtFtptnqFVPo_pHjkBVH_8D1)

## Anggota Kelompok

| Nama | NIM | Peran |
|---|---|---|
| Lovind Luthfan Hakeem Firdaus | 101012330245 | DevOps — Docker Compose, Nginx LB, k6, Jenkins CI/CD |
| Ibrahim Abdul Halim | 101012300384 | Backend — Python Flask REST API & SQLite WAL |
| Haifa Mohammad Adam | 101012330060 | Frontend — HTML, CSS, Vanilla JS (`fetch()`) |

## Fitur Utama

- **Riwayat Arus Kas:** Satu halaman kronologis yang menggabungkan uang masuk (`donations`) dan uang keluar (`expenses`), lengkap dengan filter arah transaksi.
- **Alur Verifikasi & Penyaluran:** Donasi baru masuk sebagai `Pending` dan baru menambah saldo kas setelah diverifikasi. Pengeluaran (`Diajukan` → `Disalurkan` / `Dibatalkan`) divalidasi langsung terhadap saldo kas tersedia sehingga saldo tidak bisa minus.
- **Tampilan Donatur & Mode Panitia:** Secara bawaan antarmuka menampilkan mode baca untuk publik beserta form donasi. Toggle **Mode Panitia** menampilkan tombol verifikasi, penolakan, dan pencatatan pengeluaran.
- **Filter & Pencarian:** Filter berdasarkan kategori (`Bencana Alam`, `Pendidikan`, `Kesehatan`, `Panti Asuhan`, `Lingkungan`, `Baksos Umum`), status, dan kata kunci pada kedua entitas.
- **Indikator Load Balancer:** Footer menampilkan Container ID dari header `X-Handled-By` beserta tombol **Uji LB** untuk memverifikasi distribusi Round Robin secara langsung.

## Arsitektur

Seluruh layanan berjalan terisolasi pada custom bridge network `app-net` menggunakan Embedded DNS Docker tanpa hardcode IP. Kontainer `backend` hanya membuka port internal `5000` agar dapat diskalakan secara dinamis, dan database SQLite (mode WAL) disimpan pada Docker Named Volume `social-charity-data`.

```mermaid
flowchart LR
    Client["Browser / Grafana k6"] -->|"HTTP :8080"| Nginx["Nginx Reverse Proxy & Static UI\n(8080:80 | Round Robin)"]

    subgraph AppNet["Docker Custom Bridge Network (app-net)"]
        Nginx -->|"backend:5000"| B1["backend-1\nFlask + Gunicorn"]
        Nginx -->|"backend:5000"| B2["backend-2\nFlask + Gunicorn"]
        Nginx -->|"backend:5000"| BN["backend-N\nFlask + Gunicorn"]
        B1 --> Vol[("Named Volume\nsocial-charity-data\n/data/charity.db")]
        B2 --> Vol
        BN --> Vol
    end
```

## Struktur Proyek

```text
KasBaksosKampus/
├── backend/
│   ├── app.py              # REST API Flask & logika relasi saldo
│   ├── db.py               # Koneksi SQLite (WAL mode), skema, & seed data
│   └── requirements.txt
├── frontend/
│   ├── index.html
│   ├── css/styles.css
│   └── js/
│       ├── api.js          # Wrapper fetch() (relative URL) & pembaca X-Handled-By
│       └── app.js          # Render UI, filter, form, dan workflow status
├── tests/
│   └── stress_test.js      # Skrip load/stress test Grafana k6
├── Dockerfile              # Image backend (Python 3.12 + Gunicorn)
├── Dockerfile.nginx        # Image Nginx + static frontend
├── nginx.conf              # Upstream Round Robin & proxy API
├── docker-compose.yml      # Definisi layanan, app-net, & social-charity-data
├── Jenkinsfile             # Pipeline CI/CD 4 stage
└── README.md
```

## Daftar Endpoint API

Seluruh respons menyertakan header `X-Handled-By: <container_id>` serta field `"container_id"` di body JSON.

| Method | Endpoint | Keterangan |
|---|---|---|
| `GET` | `/health` | Cek status layanan, koneksi database, dan ID kontainer |
| `GET` | `/summary` | Ringkasan dana terverifikasi, pending, pengeluaran aktif, dan saldo kas |
| `GET` | `/donations` | Daftar donasi (query opsional: `category`, `status`, `search`) |
| `GET` | `/donations/{id}` | Detail satu data donasi |
| `POST` | `/donations` | Tambah donasi baru (status awal `Pending`) |
| `PUT` | `/donations/{id}` | Perbarui data donasi |
| `PATCH` | `/donations/{id}/status` | Ubah status (`Pending` → `Terverifikasi` / `Ditolak`) |
| `DELETE` | `/donations/{id}` | Hapus donasi (ditolak `400` bila menyebabkan saldo minus) |
| `GET` | `/expenses` | Daftar pengeluaran (query opsional: `category`, `status`, `search`) |
| `GET` | `/expenses/{id}` | Detail satu data pengeluaran |
| `POST` | `/expenses` | Catat pengeluaran baru (ditolak `400` bila melebihi saldo kas) |
| `PUT` | `/expenses/{id}` | Perbarui data pengeluaran |
| `PATCH` | `/expenses/{id}/status` | Ubah status (`Diajukan` → `Disalurkan` / `Dibatalkan`) |
| `DELETE` | `/expenses/{id}` | Hapus data pengeluaran |

## Menjalankan Secara Lokal

Build dan jalankan aplikasi dengan 3 replika backend:

```bash
docker compose up -d --build --scale backend=3
```

Aplikasi dapat diakses di `http://localhost:8080`. Untuk menghentikan layanan:

```bash
docker compose down
```

### Uji Distribusi Round Robin

```powershell
# PowerShell
1..6 | ForEach-Object {
  $r = Invoke-WebRequest http://localhost:8080/health -UseBasicParsing
  "Req $_ -> X-Handled-By: $($r.Headers['X-Handled-By'])"
}
```

```bash
# Bash
for i in {1..6}; do
  curl -sI http://localhost:8080/health | grep -i X-Handled-By
done
```

### Uji Persistensi Data (Data Immunity)

```powershell
# Hapus paksa seluruh kontainer backend lalu jalankan kembali
docker rm -f $(docker compose ps -q backend)
docker compose up -d --scale backend=3

# Verifikasi data tetap ada
curl.exe -s http://localhost:8080/donations
```

## Pengujian Performa (Grafana k6)

Pengujian dijalankan menggunakan kontainer `grafana/k6` dengan skrip [`tests/stress_test.js`](tests/stress_test.js) pada endpoint `GET /summary` dan `GET /donations`. Profil beban naik bertahap selama 60 detik: `10s → 15 VUs`, `20s → 30 VUs`, `20s @ 30 VUs`, `10s → 0 VUs`.

| Skenario | Replika | Total Request | RPS | Avg Latency | `p(95)` Latency | Error Rate |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | 1 | 11.592 | 197,99 | 9,23 ms | 29,63 ms | 0,00% |
| Scale-Out | 3 | 11.796 | 201,59 | 7,29 ms | 15,24 ms | 0,00% |

Pada kedua skenario, seluruh checks (status `200`, keberadaan header `X-Handled-By`, dan `container_id`) tercapai 100%, dengan latency `p(95)` jauh di bawah ambang `300 ms` dan tingkat error `0,00%`. Penambahan replika dari 1 menjadi 3 menurunkan `p(95)` sebesar **48,6%** dan rata-rata latency sebesar **21,0%**.

Perintah untuk menjalankan ulang uji:

```powershell
docker run --rm -v "${PWD}/tests:/tests" `
  -e BASE_URL=http://host.docker.internal:8080 `
  -e PEAK_VUS=30 `
  grafana/k6 run /tests/stress_test.js
```

## CI/CD Pipeline (Jenkins)

Berkas [`Jenkinsfile`](Jenkinsfile) menjalankan empat tahapan secara otomatis saat menerima event `push` ke branch `main` melalui GitHub Webhook:

1. **Checkout SCM** — menarik source code terbaru dari repositori GitHub.
2. **Syntax & Integrity Test** — memvalidasi sintaksis Python (`py_compile`) dan konfigurasi `docker compose config -q`.
3. **Build & Scale Deploy** — membangun image backend dan Nginx lalu menjalankan klaster dengan `docker compose up -d --build --scale backend=2`.
4. **Health Check Verification** — memastikan layanan aktif melalui `curl -fsSi` ke `/health` dan memeriksa header `X-Handled-By`.

Integrasi Webhook menggunakan Personal Access Token (PAT) dan endpoint `/github-webhook/` dengan status build terakhir `SUCCESS`.
