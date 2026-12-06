# Sprint Tracker — RFC Surat Online

Aplikasi web yang mengikuti tampilan dan alur `sprint_tracker.html`, dengan data sprint dan task disimpan di Neon PostgreSQL.

## Fitur

- Kartu KPI (jumlah task, task aktif, story point, progress rata-rata)
- Pilih sprint atau tampilkan semua sprint
- Kanban dengan drag-and-drop status (progress ikut berubah)
- Daftar task: urutkan kolom, ubah status langsung, edit
- Workload per PIC, distribusi status, dan progress per kategori
- Tambah, ubah, dan hapus task
- Kelola sprint (tambah dan ubah)
- Export CSV (mengikuti filter aktif) dan backup JSON
- Import JSON dan reset ke 15 task sample
- Tema terang / gelap (preferensi tetap di browser)

## Struktur

```
server.js                 Express app (entry Vercel + server lokal)
routes/api.js             Route HTTP
controllers/              Handler request
lib/db.js                 Koneksi Neon, skema, query
lib/seedData.js           Data sample awal
lib/validate.js           Validasi input
schema.sql                Skema PostgreSQL (referensi)
public/                   HTML, CSS, JavaScript
.env.example              Contoh environment variable
```

Vercel mengenali Express dari `server.js` tanpa build command. File di `public/` dilayani CDN; `vercel.json` hanya memperpanjang waktu fungsi (seed pertama) dan menyertakan `public/` bila homepage dikirim dari Express.

## Setup lokal

Perlu Node.js 20 atau lebih baru, plus database Neon.

1. Buat project di [Neon](https://neon.tech), lalu salin connection string (disarankan yang host-nya mengandung `-pooler`).
2. Salin environment:

```bash
copy .env.example .env
```

3. Isi `DATABASE_URL` di `.env`.
4. Install dan jalankan:

```bash
npm install
npm run dev
```

5. Buka `http://localhost:3000`.

Request pertama membuat tabel (lihat `schema.sql`) dan mengisi 3 sprint beserta 15 task. Tidak perlu menjalankan SQL secara manual.

## Environment

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `DATABASE_URL` | ya | Connection string Neon |
| `PORT` | tidak | Port lokal, default `3000` |

## Deploy ke Vercel

1. Push repo ini ke Git, lalu import project di [Vercel](https://vercel.com/new). Atau dari folder project: `npx vercel`.
2. Di **Settings → Environment Variables**, tambahkan `DATABASE_URL` dengan connection string Neon.
3. Deploy. Framework terdeteksi sebagai Express. Biarkan build command dan output directory kosong.
4. Buka URL deployment. Tabel dan data sample dibuat pada request pertama.

`server.js` mengekspor aplikasi Express dan hanya memanggil `listen` saat dijalankan langsung (`npm start` / `npm run dev`), sehingga proses yang sama dipakai di lokal dan di Vercel.

## API

| Method | Path | Fungsi |
| --- | --- | --- |
| `GET` | `/api/health` | Cek proses, tanpa database |
| `GET` | `/api/state` | Semua sprint dan task |
| `PUT` | `/api/state` | Ganti seluruh data (import JSON) |
| `POST` | `/api/reset` | Kembalikan data sample |
| `POST` | `/api/tasks` | Tambah task |
| `PUT` | `/api/tasks/:id` | Ubah task (ID boleh diganti) |
| `PATCH` | `/api/tasks/:id` | Ubah status dan progress |
| `DELETE` | `/api/tasks/:id` | Hapus task |
| `PUT` | `/api/sprints` | Simpan daftar sprint |

Koneksi memakai `@neondatabase/serverless` lewat HTTP (`neon()`), jadi tidak ada socket TCP yang perlu di-pool di fungsi serverless. Penulisan banyak baris (import, reset, simpan sprint) berjalan dalam satu transaksi.

Aplikasi ini tidak memakai login. Jangan mempublikasikan deployment tanpa proteksi jika datanya tidak boleh diakses publik.
