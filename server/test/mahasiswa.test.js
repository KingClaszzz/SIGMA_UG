import test from 'node:test';
import assert from 'node:assert/strict';
import { buatApp } from '../app.js';
import { buatDbUji, storageUji } from './dbUji.js';

const db = await buatDbUji();
const storage = storageUji();
// Token uji → identitas Supabase. Tidak ada jalan pintas di kode produksi: verifikasi disuntikkan.
const akun = {
  'token-a': { auth_id: '11111111-1111-4111-8111-111111111111', email: 'a@uji.test', nama: 'Akun A' },
  'token-b': { auth_id: '22222222-2222-4222-8222-222222222222', email: 'b@uji.test', nama: 'Akun B' },
  // akun yang sama dari dua perangkat (dua sesi Supabase berbeda)
  'token-c1': { auth_id: '33333333-3333-4333-8333-333333333333', email: 'c@uji.test', nama: 'Akun C', sesi: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
  'token-c2': { auth_id: '33333333-3333-4333-8333-333333333333', email: 'c@uji.test', nama: 'Akun C', sesi: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
  'token-d': { auth_id: '44444444-4444-4444-8444-444444444444', email: 'd@uji.test', nama: 'Akun D' },
  'token-e': { auth_id: '55555555-5555-4555-8555-555555555555', email: 'e@uji.test', nama: 'Akun E' },
};
const server = buatApp({ db, storage, verifikasi: async (t) => akun[t] ?? null }).listen(0);
test.after(() => server.close());

async function req(token, method, rute, { body, berkas } = {}) {
  const headers = { ...(token && { Authorization: `Bearer ${token}` }) };
  if (berkas) Object.assign(headers, { 'Content-Type': 'application/pdf', 'X-Filename': 'a.pdf' });
  else if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`http://localhost:${server.address().port}/api${rute}`, { method, headers, body: berkas ?? (body && JSON.stringify(body)) });
  const json = (res.headers.get('content-type') ?? '').includes('json');
  return { status: res.status, data: json ? await res.json() : null, tipe: res.headers.get('content-type') };
}
const A = (m, r, o) => req('token-a', m, `/mahasiswa${r}`, o);
const B = (m, r, o) => req('token-b', m, `/mahasiswa${r}`, o);
const D = (m, r, o) => req('token-d', m, `/mahasiswa${r}`, o);
const E = (m, r, o) => req('token-e', m, `/mahasiswa${r}`, o);

const PDF = Buffer.from('%PDF-1.4\n%contoh\n');
const hari = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const periode = async (tutup) => {
  const nilai = ['PTA 2026/2027', hari(-30), hari(tutup), hari(60), hari(120)];
  const { rowCount } = await db.query('UPDATE periode_magang SET tahun_akademik = $1, tgl_buka = $2, tgl_tutup = $3, batas_konversi = $4, batas_laporan = $5', nilai);
  if (!rowCount) await db.query('INSERT INTO periode_magang (tahun_akademik, gelombang, tgl_buka, tgl_tutup, batas_konversi, batas_laporan) VALUES ($1, 1, $2, $3, $4, $5)', nilai);
};
// Sama seperti formulir mahasiswa sekarang: tanpa id_kategori (kategori perusahaan tidak lagi dipilih).
const form = {
  nama_perusahaan: 'PT Uji', kepada: 'HRD', alamat_perusahaan: 'Depok',
  tgl_mulai: '2026-11-01', tgl_selesai: '2027-01-31', ipk: 3.4,
  konfirmasi_tidak_cuti: true, konfirmasi_ipk_layak: true,
};
const akademik = { ipk: 3.4, semester: 7, no_telepon: '081234567890', alamat: 'Jl. Margonda Raya No. 100, Depok', status_aktif: true };

test('akses ditolak tanpa token yang sah, dan hanya untuk peran mahasiswa', async () => {
  assert.equal((await req(null, 'GET', '/mahasiswa/me')).status, 401);
  assert.equal((await req('token-ngawur', 'GET', '/mahasiswa/me')).status, 401);
  assert.equal((await A('GET', '/me')).data.terdaftar, false); // baris users dibuat otomatis
  await B('GET', '/me');
  await db.query("UPDATE users SET peran = 'admin' WHERE email = 'b@uji.test'");
  assert.equal((await B('GET', '/me')).status, 403);
  await db.query("UPDATE users SET peran = 'mahasiswa' WHERE email = 'b@uji.test'");
});

test('alur mahasiswa dari data diri sampai dokumen akhir', async () => {
  // data diri
  assert.equal((await A('PUT', '/me', { body: akademik })).status, 400); // nama dan NPM wajib saat pertama
  const dibuat = await A('PUT', '/me', { body: { ...akademik, nama: 'Uji Coba', npm: '11123000' } });
  assert.deepEqual([dibuat.data.npm, dibuat.data.email, dibuat.data.nama], ['11123000', 'a@uji.test', 'Uji Coba']);
  assert.equal((await A('PUT', '/me', { body: { ...akademik, npm: '99999999' } })).data.npm, '11123000'); // identitas tidak berubah
  assert.equal((await B('PUT', '/me', { body: { ...akademik, nama: 'Lain', npm: '11123000' } })).status, 409); // NPM unik
  assert.match((await B('PUT', '/me', { body: { ...akademik, nama: 'Lain', npm: '11123001' } })).data.error, /telepon/); // nomor telepon unik
  const lain = { ...akademik, no_telepon: '081111111111', nama: 'Lain' };
  assert.match((await B('PUT', '/me', { body: { ...lain, npm: '19923001' } })).data.error, /Sistem Informasi/); // kode prodi bukan SI
  assert.equal((await A('PUT', '/me', { body: { ...akademik, alamat: '!!!!!!!!!!!!' } })).status, 400); // alamat: karakter tidak lazim
  assert.equal((await A('PUT', '/me', { body: { ...akademik, alamat: '1234567890' } })).status, 400); // alamat: harus memuat huruf
  assert.equal((await A('POST', '/riwayat', { body: { nama_perusahaan: 'PT Masa Depan', tahun: new Date().getFullYear() + 1 } })).status, 400); // riwayat tidak boleh di depan hari ini

  // surat rekomendasi & validasi kelayakan awal
  assert.equal((await A('POST', '/rekomendasi', { body: form })).status, 409); // periode belum ada
  await periode(30);
  assert.equal((await A('POST', '/rekomendasi', { body: { ...form, konfirmasi_tidak_cuti: undefined } })).status, 400);
  assert.equal((await A('POST', '/rekomendasi', { body: { ...form, konfirmasi_ipk_layak: undefined } })).status, 400);
  assert.equal((await A('POST', '/rekomendasi', { body: { ...form, konfirmasi_tidak_cuti: false } })).status, 400);
  assert.equal((await A('POST', '/rekomendasi', { body: { ...form, ipk: 2.5 } })).status, 409); // IPK di bawah minimal
  assert.equal((await A('POST', '/rekomendasi', { body: { ...form, tgl_selesai: '2026-10-01' } })).status, 400);
  assert.equal((await A('POST', '/rekomendasi', { body: { ...form, id_kategori: 999 } })).status, 400); // kategori yang dikirim harus ada
  const { data: p } = await A('POST', '/rekomendasi', { body: form });
  assert.equal(p.status, 'draft');
  assert.deepEqual([p.id_kategori, p.kategori], [null, null]); // kategori perusahaan tidak lagi dipilih mahasiswa
  assert.equal(p.dokumen_syarat.every((x) => !x.wajib), true); // ke-4 dokumen bersifat opsional
  assert.equal((await A('POST', `/rekomendasi/${p.id}/dokumen/rangkuman_nilai`, { berkas: Buffer.from('bukan pdf') })).status, 400);
  for (const jenis of ['rangkuman_nilai', 'bukti_pembayaran', 'surat_izin_orang_tua']) {
    assert.equal((await A('POST', `/rekomendasi/${p.id}/dokumen/${jenis}`, { berkas: PDF })).status, 200);
  }
  assert.equal((await A('POST', `/rekomendasi/${p.id}/dokumen/rangkuman_nilai`, { berkas: PDF })).status, 200); // mengganti berkas lama
  assert.equal(storage.isi.size, 3); // berkas lama terhapus dari penyimpanan
  assert.equal((await A('POST', `/rekomendasi/${p.id}/kirim`)).data.status, 'diajukan');
  assert.equal((await A('PUT', `/rekomendasi/${p.id}`, { body: form })).status, 409); // sudah dikirim
  assert.deepEqual((await A('GET', `/rekomendasi/${p.id}`)).data.riwayat.map((x) => x.status), ['draft', 'diajukan']);

  // mahasiswa lain tidak bisa melihat pengajuan ini
  await db.query("INSERT INTO mahasiswa (id_user, npm, ipk, semester, no_telepon, status_aktif, status_cuti, ada_nilai_e) SELECT id_user, '11129999', 3.2, 7, '08129999999', true, false, false FROM users WHERE email = 'b@uji.test'");
  assert.equal((await B('GET', `/rekomendasi/${p.id}`)).status, 404);

  // konversi hanya setelah surat terbit dan periode konversi dibuka
  const konv = { id_pengajuan: p.id, posisi: 'Dev', tgl_mulai: '2026-11-01', tgl_selesai: '2027-01-31' };
  assert.equal((await A('POST', '/konversi', { body: konv })).status, 409);
  await db.query("UPDATE pengajuan_rekomendasi SET status = 'diterbitkan' WHERE id_pengajuan = $1", [p.id]); // tindakan Admin Prodi
  await periode(-1);
  const k = (await A('POST', '/konversi', { body: konv })).data;
  assert.equal((await A('POST', `/konversi/${k.id}/kirim`)).status, 400); // berkas belum ada
  await A('POST', `/konversi/${k.id}/surat-penerimaan`, { berkas: PDF });
  await A('POST', `/konversi/${k.id}/silabus`, { berkas: PDF });
  assert.equal((await A('POST', `/konversi/${k.id}/kirim`)).data.status, 'diajukan');
  assert.equal((await A('POST', '/konversi', { body: konv })).status, 409); // satu per surat

  // hasil konversi dari Admin Prodi tampil di sisi mahasiswa
  await db.query("INSERT INTO mata_kuliah (kode_mk, nama_mk, sks) VALUES ('IT011243', 'Pemrograman Web', 3)");
  await db.query('INSERT INTO detail_konversi (id_konversi, id_matkul, sks_diakui) VALUES ($1, 1, 3)', [k.id]);
  await db.query("UPDATE pengajuan_konversi SET status = 'diproses' WHERE id_konversi = $1", [k.id]); // admin menyetujui; sebelum itu hasil belum terlihat mahasiswa
  assert.deepEqual((await A('GET', `/konversi/${k.id}`)).data.hasil.matkul, [{ kode_mk: 'IT011243', nama_mk: 'Pemrograman Web', sks_diakui: 3 }]);

  // dokumen magang
  const awal = (await A('GET', '/dokumen-magang')).data;
  assert.deepEqual([awal.ada_magang, awal.wajib_total, awal.selesai], [true, 3, false]);
  assert.equal((await A('POST', '/dokumen-magang/logbook', { berkas: PDF })).data.dokumen.find((x) => x.jenis === 'logbook').status, 'menunggu');
  const laporan = (await A('POST', '/dokumen-magang/laporan_akhir', { berkas: PDF })).data;
  assert.equal(laporan.dokumen.find((x) => x.jenis === 'laporan_akhir').status, 'menunggu');
  await db.query("UPDATE dokumen_akhir SET status_periksa = 'disetujui' WHERE jenis_dokumen = 'laporan_akhir'"); // tindakan Dosen
  assert.equal((await A('POST', '/dokumen-magang/laporan_akhir', { berkas: PDF })).status, 409); // terkunci

  const dash = (await A('GET', '/dashboard')).data;
  assert.equal(dash.pengajuan.length, 1);
  assert.equal(dash.sks_konversi, 3);
  const unduh = await fetch(`http://localhost:${server.address().port}/api/mahasiswa/rekomendasi/${p.id}/dokumen/rangkuman_nilai`, { headers: { Authorization: 'Bearer token-a' } });
  assert.equal(unduh.headers.get('content-type'), 'application/pdf');
});

test('unggahan di atas 2 MB ditolak', async () => {
  const besar = Buffer.concat([PDF, Buffer.alloc(2 * 1024 * 1024)]);
  assert.equal((await A('POST', '/dokumen-magang/sertifikat', { berkas: besar })).status, 413);
});

test('periode publik terbaca tanpa login', async () => {
  const d = await (await fetch(`http://localhost:${server.address().port}/api/publik/periode`)).json();
  assert.equal(d.tersedia, true);
  assert.ok(d.kategori_diizinkan.includes('BUMN'));
  assert.ok(!d.kategori_diizinkan.includes('Swasta'));
});

test('anti-spam: maksimal 3 kali kirim surat rekomendasi per 7 hari, pengajuan ditolak tetap dihitung', async () => {
  await periode(30);
  const { data: p } = await A('POST', '/rekomendasi', { body: { ...form, id_kategori: 2, nama_perusahaan: 'PT Spam' } }); // klien lama masih boleh mengirim kategori
  assert.equal(p.kategori, 'BUMN');
  assert.equal((await A('PUT', `/rekomendasi/${p.id}`, { body: { ...form, nama_perusahaan: 'PT Spam' } })).data.kategori, 'BUMN'); // menyimpan tanpa kategori tidak menghapus yang lama
  for (const jenis of ['rangkuman_nilai', 'bukti_pembayaran', 'surat_izin_orang_tua']) await A('POST', `/rekomendasi/${p.id}/dokumen/${jenis}`, { berkas: PDF });
  const { rows: [u] } = await db.query("SELECT id_user FROM users WHERE email = 'a@uji.test'");
  const catat = (hariLalu) => db.query("INSERT INTO riwayat_status (jenis_objek, id_objek, status_baru, diubah_oleh, diubah_pada) VALUES ('pengajuan_rekomendasi', 999, 'diajukan', $1, now() - make_interval(days => $2))", [u.id_user, hariLalu]);
  await catat(8); // di luar jendela 7 hari: tidak dihitung
  await catat(2); // total dalam 7 hari: 1 (alur utama) + 1 = 2
  const ketiga = await A('POST', `/rekomendasi/${p.id}/kirim`);
  assert.equal(ketiga.status, 200); // pengiriman ke-3 masih boleh
  await db.query("UPDATE pengajuan_rekomendasi SET status = 'draft' WHERE id_pengajuan = $1", [p.id]); // seolah ditolak/dikembalikan lalu dikirim ulang
  const keempat = await A('POST', `/rekomendasi/${p.id}/kirim`);
  assert.equal(keempat.status, 429);
  assert.match(keempat.data.error, /maksimal 3 kali per 7 hari/);
});

test('logbook: unggah PDF opsional; notifikasi mahasiswa', async () => {
  const dok = (await A('GET', '/dokumen-magang')).data;
  assert.deepEqual([dok.template_laporan_tersedia, dok.template_laporan_nama], [true, 'Template_Laporan_Akhir.docx']);
  assert.match((await A('GET', '/dokumen-magang/laporan_akhir/template')).tipe, /wordprocessingml\.document/);

  // Pedoman Magang SI: PDF yang bisa dibaca siapa pun yang berperan mahasiswa, bahkan sebelum punya magang berjalan atau data diri
  const pedoman = await fetch(`http://localhost:${server.address().port}/api/mahasiswa/dokumen-magang/pedoman`, { headers: { Authorization: 'Bearer token-b' } });
  assert.equal(pedoman.status, 200);
  assert.equal(pedoman.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await pedoman.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await req(null, 'GET', '/mahasiswa/dokumen-magang/pedoman')).status, 401);

  await db.query("INSERT INTO riwayat_status (jenis_objek, id_objek, status_lama, status_baru) SELECT 'pengajuan_konversi', max(id_konversi), 'diproses', 'diterbitkan' FROM pengajuan_konversi");
  const n = (await A('GET', '/notifikasi')).data;
  assert.ok(n.belum_dibaca > 0 && n.item.some((x) => x.judul === 'Konversi SKS disetujui'));
  await A('POST', '/notifikasi/baca');
  assert.equal((await A('GET', '/notifikasi')).data.belum_dibaca, 0);
});

test('satu akun satu perangkat: perangkat kedua ditolak sampai yang pertama keluar atau diam', async () => {
  const C = (t) => req(t, 'GET', '/saya');
  assert.equal((await C('token-c1')).status, 200);
  const ditolak = await C('token-c2');
  assert.deepEqual([ditolak.status, ditolak.data.kode], [409, 'SESI_LAIN']);
  assert.equal((await C('token-c1')).status, 200); // pemegang akun tetap bisa
  assert.equal((await req('token-c1', 'POST', '/keluar')).status, 200);
  assert.equal((await C('token-c2')).status, 200); // akun dilepas saat keluar
  await db.query("UPDATE users SET last_login = now() - interval '10 minutes' WHERE email = 'c@uji.test'");
  assert.equal((await C('token-c1')).status, 200); // pemegang sudah diam: diambil alih
  assert.equal((await C('token-c2')).data.kode, 'SESI_LAIN');
});

test('magang mandiri tanpa konversi: lapor penerimaan, tercatat di riwayat, tidak duplikat dengan konversi', async () => {
  await periode(30); // jendela konversi belum dibuka, tapi lapor magang mandiri tetap dibolehkan setelah surat rekomendasi terbit
  const { data: p } = await A('POST', '/rekomendasi', { body: { ...form, nama_perusahaan: 'PT Mandiri Uji' } });
  await db.query("UPDATE pengajuan_rekomendasi SET status = 'diterbitkan' WHERE id_pengajuan = $1", [p.id]);

  // draft dapat dibuat lalu dihapus jika mahasiswa berubah pikiran
  const draft = await A('POST', '/penerimaan', { body: { id_pengajuan: p.id, posisi: 'Analis', tgl_mulai: '2026-11-01', tgl_selesai: '2027-01-31' } });
  assert.equal(draft.status, 201);
  assert.equal(draft.data.pilih_konversi, false);
  assert.equal((await A('POST', '/konversi', { body: { id_pengajuan: p.id, posisi: 'Analis', tgl_mulai: '2026-11-01', tgl_selesai: '2027-01-31' } })).status, 409);
  assert.equal((await A('DELETE', `/penerimaan/${draft.data.id}`)).status, 200);

  // buat ulang, unggah surat penerimaan, dan kirim
  const { data: n } = await A('POST', '/penerimaan', { body: { id_pengajuan: p.id, posisi: 'Data Analyst', tgl_mulai: '2026-11-01', tgl_selesai: '2027-01-31' } });
  assert.equal((await A('POST', `/penerimaan/${n.id}/kirim`)).status, 400); // surat penerimaan wajib
  assert.equal((await A('POST', `/penerimaan/${n.id}/surat-penerimaan`, { berkas: PDF })).status, 200);
  const terkirim = await A('POST', `/penerimaan/${n.id}/kirim`);
  assert.equal(terkirim.status, 200);
  assert.equal(terkirim.data.status, 'diterima_perusahaan');

  // setelah dikirim tidak bisa diubah atau dihapus, serta muncul di daftar mandiri & riwayat_magang (BR-03)
  assert.equal((await A('PUT', `/penerimaan/${n.id}`, { body: { posisi: 'Lain', tgl_mulai: '2026-11-01', tgl_selesai: '2027-01-31' } })).status, 409);
  assert.equal((await A('DELETE', `/penerimaan/${n.id}`)).status, 409);
  const daftar = (await A('GET', '/konversi')).data;
  assert.equal(daftar.siap_diajukan.some((x) => x.id === p.id), false);
  assert.equal(daftar.mandiri.some((x) => x.id === n.id && x.status === 'diterima_perusahaan'), true);
  assert.equal((await A('GET', '/me')).data.riwayat_magang.some((r) => r.nama_perusahaan === 'PT Mandiri Uji' && r.sumber === 'sistem'), true);
  const pdf = await fetch(`http://localhost:${server.address().port}/api/mahasiswa/penerimaan/${n.id}/surat-penerimaan`, { headers: { Authorization: 'Bearer token-a' } });
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
});

test('daftar profil tanpa IPK, isi IPK & kirim rekomendasi tanpa dokumen, batas 2 periode berbeda, dan auto-lock pasca periode ke-2', async () => {
  // Daftar profil tanpa IPK; mahasiswa cuti ditolak sejak awal pengajuan
  await periode(30);
  const { semester, no_telepon, alamat, status_aktif } = akademik;
  const regD = await D('PUT', '/me', { body: { nama: 'Mahasiswa D', npm: '11123401', semester, no_telepon: '081277770001', alamat, status_aktif, status_cuti: false } });
  assert.deepEqual([regD.status, regD.data.ipk], [200, null]);

  // Cuti ditolak meski mengirim konfirmasi salah
  await E('PUT', '/me', { body: { nama: 'Mahasiswa E', npm: '11123402', semester, no_telepon: '081277770002', alamat, status_aktif, status_cuti: true } });
  const tolakCuti = await E('POST', '/rekomendasi', { body: form });
  assert.equal(tolakCuti.status, 409);

  // Kirim pengajuan berkali-kali di periode 1 tanpa unggah dokumen apa pun (semua 4 dokumen opsional)
  const { rows: [per1] } = await db.query('SELECT id_periode FROM periode_magang ORDER BY id_periode DESC LIMIT 1');
  const d1a = await D('POST', '/rekomendasi', { body: { ...form, nama_perusahaan: 'PT P1-A', ipk: 3.65 } });
  assert.equal(d1a.status, 201);
  assert.equal((await D('GET', '/me')).data.ipk, 3.65); // tersinkron ke data mahasiswa
  assert.equal((await D('POST', `/rekomendasi/${d1a.data.id}/kirim`)).status, 200); // tanpa upload dokumen apa pun tetap bisa submit

  // Ajukan lagi di periode 1 yang sama (misal ditolak perusahaan): tetap diperbolehkan
  const d1b = await D('POST', '/rekomendasi', { body: { ...form, nama_perusahaan: 'PT P1-B', ipk: 3.65 } });
  assert.equal(d1b.status, 201);
  assert.equal((await D('POST', `/rekomendasi/${d1b.data.id}/kirim`)).status, 200);

  // Periode 2 berbeda: masih diperbolehkan (maksimal 2 periode berbeda)
  const { rows: [per2] } = await db.query(
    "INSERT INTO periode_magang (tahun_akademik, gelombang, nama_periode, semester, tgl_buka, tgl_tutup, batas_konversi, batas_laporan, status) VALUES ('ATA 2026/2027', 1, 'Gelombang 2', 'Genap', $1, $2, $3, $4, 'dipublikasikan') RETURNING id_periode",
    [hari(-10), hari(30), hari(60), hari(120)],
  );
  const d2 = await D('POST', '/rekomendasi', { body: { ...form, nama_perusahaan: 'PT P2-A', ipk: 3.7 } });
  assert.equal(d2.status, 201);
  assert.equal((await D('POST', `/rekomendasi/${d2.data.id}/kirim`)).status, 200);

  // Periode 3 berbeda: WAJIB ditolak
  const { rows: [per3] } = await db.query(
    "INSERT INTO periode_magang (tahun_akademik, gelombang, nama_periode, semester, tgl_buka, tgl_tutup, batas_konversi, batas_laporan, status) VALUES ('PTA 2027/2028', 1, 'Gelombang 3', 'Ganjil', $1, $2, $3, $4, 'dipublikasikan') RETURNING id_periode",
    [hari(-5), hari(30), hari(60), hari(120)],
  );
  const rekInfo = (await D('GET', '/rekomendasi')).data;
  assert.deepEqual([rekInfo.batas_periode.terpakai, rekInfo.batas_periode.maksimal, rekInfo.batas_periode.ditolak], [2, 2, true]);
  const d3 = await D('POST', '/rekomendasi', { body: { ...form, nama_perusahaan: 'PT P3-Tolak', ipk: 3.7 } });
  assert.equal(d3.status, 409);
  assert.match(d3.data.error, /2 periode/);

  // Simulasi selesai periode 1 & periode 2 -> riwayat magang lengkap & auto-lock akun
  await db.query("UPDATE pengajuan_rekomendasi SET status = 'diterbitkan' WHERE id_pengajuan = ANY($1)", [[d1a.data.id, d2.data.id]]);
  const locPdf = await storage.simpan(PDF, 'uji/surat');
  await db.query("INSERT INTO surat (jenis_surat, nomor_surat, id_pengajuan, file_pdf) VALUES ('rekomendasi', 'REK-D1', $1, $2), ('rekomendasi', 'REK-D2', $3, $2)", [d1a.data.id, locPdf, d2.data.id]);
  const { rows: [p1] } = await db.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) VALUES ($1, 'QA', '2026-08-01', '2026-10-31', $2, false, 'selesai') RETURNING id_penerimaan", [d1a.data.id, locPdf]);
  const { rows: [p2] } = await db.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) VALUES ($1, 'BE', '2027-02-01', '2027-05-01', $2, true, 'selesai') RETURNING id_penerimaan", [d2.data.id, locPdf]);
  const { rows: [kv2] } = await db.query("INSERT INTO pengajuan_konversi (id_penerimaan, file_silabus, status) VALUES ($1, $2, 'selesai') RETURNING id_konversi", [p2.id_penerimaan, locPdf]);
  await db.query("INSERT INTO surat (jenis_surat, nomor_surat, id_konversi, file_pdf) VALUES ('konversi', 'KNV-D2', $1, $2)", [kv2.id_konversi, locPdf]);
  await db.query("INSERT INTO dokumen_akhir (id_penerimaan, jenis_dokumen, file_dokumen, nama_asli, status_periksa) VALUES ($1, 'nilai_mitra', $2, 'nilai-be.pdf', 'disetujui')", [p2.id_penerimaan, locPdf]);

  const meLocked = (await D('GET', '/me')).data;
  assert.equal(meLocked.akun_terkunci, true);
  const riw = (await D('GET', '/riwayat-magang')).data;
  assert.equal(riw.akun_terkunci, true);
  const entri2 = riw.daftar.find((x) => x.id === d2.data.id);
  assert.deepEqual([entri2.semester, entri2.tahun_akademik, entri2.nama_perusahaan, entri2.surat_rekomendasi.nomor_surat, entri2.konversi.surat_konversi.nomor_surat, entri2.nilai_magang.nama_berkas], [7, 'ATA 2026/2027', 'PT P2-A', 'REK-D2', 'KNV-D2', 'nilai-be.pdf']);
  assert.equal((await req('token-d', 'GET', `/mahasiswa/riwayat-magang/${p2.id_penerimaan}/nilai`)).tipe, 'application/pdf');
  assert.equal((await req('token-d', 'GET', `/mahasiswa/rekomendasi/${d2.data.id}/surat`)).tipe, 'application/pdf');
  assert.equal((await req('token-d', 'GET', `/mahasiswa/konversi/${kv2.id_konversi}/surat`)).tipe, 'application/pdf');

  // Rute selain riwayat & arsip terkunci
  const lockDashboard = await D('GET', '/dashboard');
  assert.deepEqual([lockDashboard.status, lockDashboard.data.kode], [403, 'AKUN_TERKUNCI']);
  assert.equal((await D('PUT', '/me', { body: { ...akademik, npm: '11123401', nama: 'Mahasiswa D' } })).status, 403);
  assert.equal((await D('POST', '/rekomendasi', { body: form })).status, 403);
  assert.ok(per1 && per2 && per3 && p1);
});
