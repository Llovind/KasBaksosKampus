# Panduan Setup Webhook Jenkins & Rundown Video Demo (6–8 Menit)

## Bagian A — Setup Jenkins + GitHub Webhook (Sekali Saja Sebelum Rekam)

### 1. Jalankan Tunnel ke `jenkins-server` (Port `8081`)
Pilih salah satu (`cloudflared` tanpa perlu akun/login, atau `ngrok`):
```powershell
# Opsi 1 (Paling cepat, gratis, tanpa login):
cloudflared tunnel --url http://localhost:8081

# Opsi 2 (ngrok):
ngrok http 8081
```
Salin URL HTTPS yang muncul (misal `https://xxxx.trycloudflare.com`).

### 2. Buat Pipeline Job di Jenkins (`http://localhost:8081`)
1. Klik **New Item** → beri nama `KasBaksosKampus-CICD` → pilih **Pipeline** → **OK**.
2. Pada bagian **Triggers**, centang **`GitHub hook trigger for GITScm polling`**.
3. Pada bagian **Pipeline**:
   - **Definition**: `Pipeline script from SCM`
   - **SCM**: `Git`
   - **Repository URL**: `https://github.com/Llovind/KasBaksosKampus.git`
   - **Credentials**: Tambahkan **Username with password** (Username: `Llovind`, Password: **GitHub Personal Access Token (PAT)** dengan scope `repo` & `admin:repo_hook`).
   - **Branch Specifier**: `*/main`
   - **Script Path**: `Jenkinsfile`
4. Klik **Save**, lalu coba **Build Now** sekali untuk memastikan 4 stage hijau semua.

### 3. Pasang GitHub Webhook
1. Buka `https://github.com/Llovind/KasBaksosKampus/settings/hooks` → **Add webhook**.
2. **Payload URL**: `https://<url-tunnel-kamu>/github-webhook/` *(jangan lupa garis miring `/` di akhir!)*.
3. **Content type**: `application/json`.
4. **Which events**: `Just the push event`.
5. Centang **Active** → **Add webhook** → pastikan status delivery hijau (`200`).

---

## Bagian B — Rundown Video Demo & Uji Keandalan (Target: 6–8 Menit)

> **5 Bukti Wajib Panduan UAS**: (1) CRUD & Workflow UI, (2) Nginx Round Robin `X-Handled-By`, (3) Live k6 Stress Test saat scale-out, (4) Data Immunity `docker rm -f`, (5) CI/CD `git push` → Jenkins auto-deploy.

### Menit 0:00 – 0:45 | Pembukaan & Arsitektur
- Perkenalkan anggota tim (Lovind, Ibrahim, Haifa) & Topik #10 (**Portal Donasi & Kas Baksos Kampus**).
- Tunjukkan `docker compose ps` (3 replika backend internal + 1 Nginx port `8080`, custom bridge `app-net`, volume `social-charity-data`):
```powershell
docker compose up -d --scale backend=3
docker compose ps
```

### Menit 0:45 – 2:30 | Bukti #1: Demo Fitur CRUD & Workflow UI
Buka `http://localhost:8080`:
1. Tunjukkan hero **Progress Bar**, 4 kartu KPI, dan daftar donasi + **filter 6 kategori** & pencarian.
2. Klik **"Donasi Sekarang"** → tambah donasi baru (misal Rp 150.000, kategori `Pendidikan`) → status awal **`Pending`**.
3. Klik **"Verifikasi"** → status berubah menjadi **`Terverifikasi`**, saldo kas otomatis naik.
4. Pindah ke tab **Transparansi Pengeluaran Bantuan** → klik **"Catat Pengeluaran"**:
   - Uji validasi relasi 2 entitas: masukkan nominal > saldo kas → muncul error `400` bahwa saldo tidak mencukupi.
   - Masukkan nominal valid (misal Rp 100.000) → status **`Diajukan`** → klik **"Tandai Disalurkan"** (`Disalurkan`).
5. Tunjukkan **Edit** & **Hapus** donasi (atau validasi tolak hapus jika saldo bakal minus).

### Menit 2:30 – 3:30 | Bukti #2: Distribusi Beban Nginx Round Robin (`X-Handled-By`)
1. Di UI web, klik tombol **Uji LB / Refresh** beberapa kali — tunjukkan badge `Server: <container_id>` berganti-ganti di 3 replika.
2. Di PowerShell, buktikan langsung header `X-Handled-By`:
```powershell
1..6 | ForEach-Object { (Invoke-WebRequest -Uri http://localhost:8080/health -UseBasicParsing).Headers["X-Handled-By"] }
```

### Menit 3:30 – 5:00 | Bukti #3: Live Stress Test Grafana k6 (Scale-Out)
Jalankan live k6 melawan 3 replika (durasi 60 detik; sambil jalan jelaskan perbandingan dengan baseline 1 replika di `README.md` di mana `p(95)` turun dari `29.63 ms` → `15.24 ms`, error `0.00%`):
```powershell
docker run --rm -v "${PWD}/tests:/tests" `
  -e BASE_URL=http://host.docker.internal:8080 `
  -e PEAK_VUS=30 `
  grafana/k6 run /tests/stress_test.js
```

### Menit 5:00 – 6:00 | Bukti #4: Uji Data Immunity (`docker rm -f`)
```powershell
# 1. Hapus paksa semua kontainer backend
docker rm -f $(docker compose ps -q backend)

# 2. Jalankan ulang klaster backend
docker compose up -d --scale backend=3
docker compose ps
```
Refresh `http://localhost:8080` → tunjukkan seluruh data donasi & pengeluaran yang barusan dibuat **tetap utuh** (tersimpan aman di Named Volume `social-charity-data`).

### Menit 6:00 – 7:30 | Bukti #5: Simulasi CI/CD Jenkins Otomatis via GitHub Webhook
1. Lakukan perubahan kecil (misal update satu baris komentar/teks di `README.md`), lalu:
```powershell
git add README.md
git commit -m "chore: trigger CI/CD webhook demo"
git push origin main
```
2. Pindah ke dashboard Jenkins (`http://localhost:8081`) → tunjukkan build baru **terpicu otomatis** oleh GitHub Webhook, dan seluruh 4 stage (**Checkout SCM → Syntax & Integrity Test → Build & Scale Deploy → Health Check Verification**) sukses hijau.
3. Tutup dengan kesimpulan singkat.
