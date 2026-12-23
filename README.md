# KasBaksos Kampus — Portal Donasi & Kas Baksos Kampus

> **Tugas Besar Akhir Semester (UAS) — Cloud Computing & Containerization**  
> **Topik #10**: Portal Donasi & Kas Baksos Kampus  
> **Dosen Pengampu**: CSO

Aplikasi web fullstack berbasis kontainer untuk pencatatan transparansi dana sosial mahasiswa (terinspirasi dari Kitabisa.com) yang menghubungkan entitas **Donasi Masuk (`donations`)** dan **Pos Pengeluaran Bantuan (`expenses`)**, lengkap dengan **Nginx Reverse Proxy Load Balancer (Round Robin)**, **Horizontal Scaling Docker Compose**, **Docker Named Volume (`social-charity-data`)**, pengujian beban **Grafana k6**, dan otomatisasi **Jenkins CI/CD**.

---

## 1. Anggota Tim & Pembagian Peran

| No | Nama | NIM | Peran | Branch Kerja |
|---|---|---|---|---|
| 1 | Lovind Luthfan Hakeem Firdaus | 101012330245 | DevOps (Docker, Nginx LB, k6, Jenkins CI/CD) | `feat/devops` / `main` |
| 2 | Ibrahim Abdul Halim | 101012300384 | Backend Developer (Python Flask REST API & SQLite) | `feat/backend` |
| 3 | Haifa Mohammad Adam | 101012330060 | Frontend Developer (HTML, CSS, Vanilla JS `fetch()`) | `feat/frontend` |

> Dokumen spesifikasi detail untuk pengembangan tiap peran tersedia di:
> - [PRD Backend](docs/PRD_BACKEND.md)
> - [PRD Frontend](docs/PRD_FRONTEND.md)

---

## 2. Arsitektur Jaringan & Storage

Seluruh layanan berjalan terisolasi di dalam **Custom Bridge Network (`app-net`)** menggunakan Docker Embedded DNS (tanpa hardcode IP). Kontainer `backend` tidak mengekspos port host secara langsung agar dapat di-scale secara dinamis (`--scale backend=N`), dan seluruh data persisten tersimpan di Docker Named Volume **`social-charity-data`**.

```mermaid
flowchart LR
    Client["Browser / Grafana k6"] -->|"HTTP :8080"| Nginx["Nginx Reverse Proxy & Static UI\n(Port 8080:80 | Round Robin + X-Handled-By)"]

    subgraph AppNet["Docker Custom Bridge Network (app-net)"]
        Nginx -->|"Embedded DNS :5000"| B1["backend-1\n(Flask + Gunicorn)"]
        Nginx -->|"Embedded DNS :5000"| B2["backend-2\n(Flask + Gunicorn)"]
        Nginx -->|"Embedded DNS :5000"| B3["backend-N\n(Flask + Gunicorn)"]
        B1 --> Vol[("Named Volume\nsocial-charity-data\n(/data/charity.db - SQLite WAL)")]
        B2 --> Vol
        B3 --> Vol
    end
```

---

## 3. Struktur Repositori

```text
KasBaksosKampus/
├── backend/                # REST API Python (Flask + Gunicorn + SQLite WAL)
│   ├── app.py
│   ├── db.py
│   └── requirements.txt
├── frontend/               # Antarmuka Web Statis (HTML5, CSS3, Vanilla JS)
│   ├── index.html
│   ├── css/styles.css
│   └── js/{api.js, app.js}
├── docs/                   # PRD Backend, PRD Frontend, & Panduan Video Demo
│   ├── PRD_BACKEND.md
│   ├── PRD_FRONTEND.md
│   └── DEMO_SCRIPT.md
├── tests/                  # Skrip stress test Grafana k6
│   └── stress_test.js
├── Dockerfile              # Image builder untuk layanan backend
├── Dockerfile.nginx        # Image builder untuk layanan Nginx + static frontend
├── nginx.conf              # Konfigurasi Reverse Proxy Round Robin & X-Handled-By
├── docker-compose.yml      # Orkestrasi multi-container, app-net, social-charity-data
├── Jenkinsfile             # Pipeline CI/CD 4 Stages (Checkout, Syntax, Deploy, Health)
└── README.md
```

---

## 4. Daftar Endpoint API

Semua respons API menyertakan header `X-Handled-By: <container_id>` dan field JSON `"container_id"`.

| Method | Endpoint | Deskripsi |
|---|---|---|
| `GET` | `/health` | Health check layanan + identitas kontainer |
| `GET` | `/summary` | Ringkasan total donasi terverifikasi, pengeluaran, saldo kas, dan progress |
| `GET` | `/donations` | Daftar donasi masuk (mendukung `?category=`, `?status=`, `?search=`) |
| `POST` | `/donations` | Tambah donasi baru |
| `PUT` | `/donations/{id}` | Edit data/status donasi |
| `PATCH` | `/donations/{id}/status` | Ubah status verifikasi donasi (`Pending` → `Terverifikasi` / `Ditolak`) |
| `DELETE` | `/donations/{id}` | Hapus donasi (dengan validasi saldo kas) |
| `GET` | `/expenses` | Daftar pos pengeluaran bantuan (mendukung `?category=`, `?status=`, `?search=`) |
| `POST` | `/expenses` | Catat pengeluaran bantuan baru (validasi saldo cukup) |
| `PUT` | `/expenses/{id}` | Edit data/status pengeluaran |
| `PATCH` | `/expenses/{id}/status` | Ubah status pengeluaran (`Diajukan` → `Disalurkan` / `Dibatalkan`) |
| `DELETE` | `/expenses/{id}` | Hapus pengeluaran bantuan |

---

## 5. Panduan Instalasi & Pengujian Lokal

### Menjalankan Aplikasi dengan Horizontal Scaling (3 Replika)
```bash
docker compose up -d --build --scale backend=3
```
Buka aplikasi di browser: `http://localhost:8080`

### Verifikasi Nginx Round Robin (`X-Handled-By`)
```bash
# PowerShell
1..6 | ForEach-Object { (Invoke-WebRequest -Uri http://localhost:8080/health -UseBasicParsing).Headers["X-Handled-By"] }

# Bash / Linux / macOS
for i in {1..6}; do curl -sI http://localhost:8080/health | grep -i X-Handled-By; done
```

### Verifikasi Data Immunity (Named Volume `social-charity-data`)
```bash
# 1. Tambah data donasi via API/UI
# 2. Hapus paksa semua kontainer backend
docker rm -f $(docker compose ps -q backend)

# 3. Jalankan kembali klaster backend
docker compose up -d --scale backend=3

# 4. Pastikan data tetap utuh
curl -s http://localhost:8080/donations
```

---

## 6. Hasil Benchmark Grafana k6 (1 Replika vs 3 Replika)

Pengujian dijalankan menggunakan kontainer `grafana/k6` dengan skrip [`tests/stress_test.js`](tests/stress_test.js) (ramp-up `10s → 15 VUs`, `20s → 30 VUs`, `20s @ 30 VUs`, `10s → 0 VUs`) pada endpoint `GET /summary` dan `GET /donations`:

| Skenario | Jumlah Replika | Total Requests | Virtual Users (Peak) | Throughput (RPS) | Avg Latency | Latency `p(95)` | Error Rate | Status Target (`p95 < 300ms`, `err < 1%`) |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Baseline | 1 Replika | 11,592 | 30 VUs | `197.99` | `9.23 ms` | `29.63 ms` | `0.00%` | **LULUS** |
| Scale-Out | 3 Replika | 11,796 | 30 VUs | `201.59` | `7.29 ms` (-21.0%) | `15.24 ms` (-48.6%) | `0.00%` | **LULUS** |

> **Analisis Singkat**: Kedua skenario lulus 100% seluruh checks (`status 200`, header `X-Handled-By`, dan `container_id`) dengan `0.00%` error rate berkat SQLite WAL mode + `busy_timeout`. Penambahan replika dari 1 menjadi 3 membagi beban lalu lintas secara merata lewat Nginx Round Robin sehingga **memangkas tail latency `p(95)` hampir setengahnya** (`29.63 ms` → `15.24 ms`) dan menurunkan rata-rata latency sebesar **21.0%**.

### Menjalankan Ulang Benchmark k6
```bash
docker run --rm -v "${PWD}/tests:/tests" \
  -e BASE_URL=http://host.docker.internal:8080 \
  -e PEAK_VUS=30 \
  grafana/k6 run /tests/stress_test.js
```

---

## 7. Otomatisasi CI/CD Pipeline (Jenkins & GitHub Webhook)

Berkas deklaratif [`Jenkinsfile`](Jenkinsfile) mengeksekusi 4 stage wajib secara otomatis setiap kali ada `git push` ke branch `main`:

1. **Checkout SCM**: Menarik kode terbaru dari repositori GitHub.
2. **Syntax & Integrity Test**: Menjalankan `python3 -m py_compile backend/app.py backend/db.py` dan `docker compose config -q`.
3. **Build & Scale Deploy**: Membangun ulang image backend & Nginx (`Dockerfile` + `Dockerfile.nginx`) serta menjalankan klaster dengan `docker compose up -d --build --scale backend=2`.
4. **Health Check Verification**: Menguji endpoint `GET /health` melalui Nginx menggunakan `curl -fsSi` dan memverifikasi header `X-Handled-By`.

*(Panduan konfigurasi Webhook & skrip perekaman video demo 6–8 menit tersedia di [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md).)*

- **Status CI/CD**: Terhubung ke Jenkins lokal melalui GitHub Webhook (verified via `push` trigger).

<!-- demo webhook trigger -->
