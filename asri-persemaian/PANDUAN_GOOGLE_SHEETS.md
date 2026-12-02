# Panduan Menghubungkan Sinkronisasi Otomatis ke Google Sheets (Gratis)

Agar data yang diinput dari **3 HP Staf** (*Laman Satong*, *Belakang Klinik*, *Sedahan Jaya*) otomatis terkumpul di **Dashboard Koordinator**, ikuti 5 langkah berikut (hanya dilakukan sekali):

## Langkah 1: Buat Google Sheet Baru
1. Buka [Google Sheets](https://sheets.google.com) dengan akun Google Anda / Yayasan ASRI.
2. Buat spreadsheet kosong baru, beri nama misalnya: **`Database Persemaian ASRI 2026`**.

## Langkah 2: Pasang Script Sinkronisasi
1. Di menu atas Google Sheets, klik **Extensions (Ekstensi)** → **Apps Script**.
2. Hapus kode default (`function myFunction() {}`) yang ada di editor.
3. Buka file `google-apps-script.gs` dari folder proyek ini, salin seluruh isinya, lalu tempel ke editor Apps Script.
4. Klik ikon **Save (Simpan)** (atau `Ctrl+S`).

## Langkah 3: Deploy sebagai Web App
1. Klik tombol biru **Deploy** di pojok kanan atas → pilih **New deployment**.
2. Pada bagian *Select type* (ikon roda gigi), pilih **Web app**.
3. Isi pengaturan berikut:
   - **Description:** `Sync Persemaian ASRI`
   - **Execute as:** `Me` (email Anda)
   - **Who has access:** `Anyone` *(agar 3 HP staf bisa kirim data tanpa login Google rumit)*
4. Klik **Deploy** → klik **Authorize access** → pilih akun Google Anda → jika muncul peringatan *"Google hasn't verified this app"*, klik **Advanced** → **Go to ... (unsafe)** → **Allow**.
5. **Salin URL Web App** yang muncul (berakhiran `/exec`).

## Langkah 4: Pasang URL di Aplikasi
1. Login ke aplikasi **ASRI Persemaian** sebagai **Koordinator** (`koordinator` / `asri2026`).
2. Buka menu **⚙️ Master & Data** → bagian **☁️ Koneksi Google Sheets**.
3. Tempel URL Web App tadi lalu klik **Simpan & Uji Koneksi**.
4. Masukkan URL yang sama ke HP ketiga staf (atau set langsung `DEFAULT_SYNC_URL` di file `data.js` sebelum dibagikan ke staf, sehingga staf tidak perlu mengetik URL lagi!).

## Langkah 5: Cara Hosting Gratis agar Mudah Dibuka di 3 HP Android
Agar aplikasi bisa dibuka & di-install di 3 HP staf:
- Upload seluruh folder `asri-persemaian` ke **Netlify Drop** (`app.netlify.com/drop` — tinggal tarik & lepas folder, langsung jadi link HTTPS gratis dalam 10 detik) atau **GitHub Pages**.
- Bagikan link HTTPS tersebut ke 3 staf lewat WhatsApp, buka di **Chrome Android**, lalu ketuk **Install**!
