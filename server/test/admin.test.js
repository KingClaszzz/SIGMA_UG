import test from 'node:test';
import assert from 'node:assert/strict';
import { buatApp } from '../app.js';
import { seedMataKuliah } from '../scripts/siapkan-db.js';
import { buatDbUji, storageUji } from './dbUji.js';

const db = await buatDbUji();
const storage = storageUji();
const identitas = {};
const dibuat = [];
const akunUji = { async buat({ email }) { if (email === 'ada@uji.test') throw new Error('EMAIL_ADA'); const id = `11111111-1111-4111-8111-${String(dibuat.length + 1).padStart(12, '0')}`; dibuat.push(id); return id; }, dihapus: [], async hapus(id) { this.dihapus.push(id); }, kirim: [], sudah: true, async kirimVerifikasi(email) { this.kirim.push(email); }, async terverifikasi() { return this.sudah; } };
const server = buatApp({ db, storage, verifikasi: async (t) => identitas[t] ?? null, akun: akunUji }).listen(0);
test.after(() => server.close());

async function req(token, method, rute, body) {
  const res = await fetch(`http://localhost:${server.address().port}/api${rute}`, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const json = (res.headers.get('content-type') ?? '').includes('json');
  return { status: res.status, data: json ? await res.json() : await res.arrayBuffer(), tipe: res.headers.get('content-type') };
}
const ADM = (m, r, b) => req('t-admin', m, `/admin${r}`, b);

// ---------- data awal ----------
let n = 0;
async function akun(token, email, peran) {
  const auth_id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  identitas[token] = { auth_id, email, nama: email.split('@')[0] };
  const { rows: [u] } = await db.query('INSERT INTO users (auth_id, email, nama, peran) VALUES ($1, $2, $3, $4) RETURNING id_user', [auth_id, email, email.split('@')[0], peran]);
  return u.id_user;
}
async function mahasiswa(token, email, npm, { ipk = 3.5, verifikasi = 'terverifikasi', semester = 7, e = false } = {}) {
  const id_user = await akun(token, email, 'mahasiswa');
  const { rows: [m] } = await db.query(`INSERT INTO mahasiswa (id_user, npm, ipk, semester, no_telepon, status_aktif, status_cuti, ada_nilai_e, status_verifikasi)
    VALUES ($1, $2, $3, $4, '08120' || $7, true, false, $5, $6) RETURNING id_mahasiswa`, [id_user, npm, ipk, semester, e, verifikasi, npm.slice(-6)]);
  return m.id_mahasiswa;
}
async function pengajuan(idMhs, status = 'diajukan', kategori = 2) {
  const { rows: [p] } = await db.query(`INSERT INTO pengajuan_rekomendasi (id_mahasiswa, id_kategori, nama_perusahaan, kepada, alamat_perusahaan, tgl_mulai, tgl_selesai, status)
    VALUES ($1, $2, 'PT Uji', 'HRD', 'Depok', '2027-01-04', '2027-04-02', $3) RETURNING id_pengajuan`, [idMhs, kategori, status]);
  await db.query("INSERT INTO riwayat_status (jenis_objek, id_objek, status_baru) VALUES ('pengajuan_rekomendasi', $1, $2)", [p.id_pengajuan, status]);
  return p.id_pengajuan;
}

const idAdminUser = await akun('t-admin', 'admin@uji.test', 'admin');
await db.query("INSERT INTO admin (id_user, nip, jabatan, no_telepon) VALUES ($1, '198001', 'CP Magang', '081200000001')", [idAdminUser]);
await akun('t-admin-kosong', 'admin2@uji.test', 'admin'); // peran admin tapi profil belum dibuat
const idDosenUser = await akun('t-dosen', 'dosen@uji.test', 'dosen');
const { rows: [dosen] } = await db.query("INSERT INTO dosen (id_user, nidn, no_telepon) VALUES ($1, '0312088501', '081200000002') RETURNING id_dosen", [idDosenUser]);
const A = await mahasiswa('t-a', 'a@uji.test', '19990001');
const B = await mahasiswa('t-b', 'b@uji.test', '19990002', { ipk: 2.9 });
const C = await mahasiswa('t-c', 'c@uji.test', '11120003', { verifikasi: 'menunggu' });

test('hanya admin yang punya profil boleh masuk rute admin', async () => {
  assert.equal((await req('t-a', 'GET', '/admin/dashboard')).status, 403);
  assert.equal((await req('t-dosen', 'GET', '/admin/dashboard')).status, 403);
  assert.equal((await req('t-admin-kosong', 'GET', '/admin/dashboard')).status, 403);
  assert.equal((await req(null, 'GET', '/admin/dashboard')).status, 401);
  assert.equal((await req('t-a', 'GET', '/saya')).data.peran, 'mahasiswa');
  assert.equal((await ADM('GET', '/dashboard')).status, 200);
});

test('validasi massal: lolos disetujui, tidak lolos ditolak beralasan, belum diverifikasi dilewati', async () => {
  const pa = await pengajuan(A), pb = await pengajuan(B), pc = await pengajuan(C), pd = await pengajuan(A, 'disetujui');
  const daftar = (await ADM('GET', '/rekomendasi?status=diajukan')).data;
  assert.deepEqual(daftar.map((x) => x.id).sort(), [pa, pb, pc].sort());
  assert.deepEqual(daftar.find((x) => x.id === pb).syarat.gagal, ['IPK di bawah 3.00']);

  assert.equal((await ADM('POST', '/rekomendasi/validasi', { ids: [] })).status, 400);
  const { hasil } = (await ADM('POST', '/rekomendasi/validasi', { ids: [pa, pb, pc, pd] })).data;
  const per = Object.fromEntries(hasil.map((h) => [h.id, h]));
  assert.equal(per[pa].hasil, 'disetujui');
  assert.match(per[pa].nomor_surat, /^001\/REK\/SI-UG\/[IVX]+\/\d{4}$/); // disetujui = surat langsung terbit
  assert.equal(per[pb].hasil, 'ditolak');
  assert.match(per[pb].alasan, /IPK/);
  assert.equal(per[pc].hasil, 'dilewati');
  assert.equal(per[pd].hasil, 'dilewati'); // bukan berstatus Diajukan

  const dB = (await ADM('GET', `/rekomendasi/${pb}`)).data;
  assert.deepEqual([dB.status, dB.alasan_penolakan], ['ditolak', 'IPK di bawah 3.00']);
  assert.deepEqual(dB.riwayat.map((x) => x.status), ['diajukan', 'ditolak']);
  // mahasiswa melihat alasan yang sama di sisinya
  assert.match((await req('t-b', 'GET', `/mahasiswa/rekomendasi/${pb}`)).data.alasan_penolakan, /IPK/);

  // batas dua kali magang termasuk magang mandiri (BR-03)
  await db.query("INSERT INTO riwayat_magang (id_mahasiswa, nama_perusahaan, tahun, sumber) VALUES ($1, 'X', 2024, 'input_mahasiswa'), ($1, 'Y', 2025, 'input_mahasiswa')", [A]);
  const p3 = await pengajuan(A);
  const r3 = (await ADM('POST', '/rekomendasi/validasi', { ids: [p3] })).data.hasil[0];
  assert.deepEqual([r3.hasil, r3.alasan], ['ditolak', 'Sudah mengikuti magang 2 kali']);
  await db.query('DELETE FROM riwayat_magang');

  // verifikasi data diri lalu validasi ulang pengajuan C
  assert.equal((await ADM('PUT', `/mahasiswa/${C}/verifikasi`, { status: 'tidak_sesuai' })).status, 400); // catatan wajib
  assert.equal((await ADM('PUT', `/mahasiswa/${C}/verifikasi`, { status: 'terverifikasi' })).status, 200);
  assert.equal((await ADM('POST', '/rekomendasi/validasi', { ids: [pc] })).data.hasil[0].hasil, 'disetujui');
});

test('setujui satu pengajuan bersyarat, minta perbaikan mengembalikan ke mahasiswa', async () => {
  const ok = await pengajuan(A), buruk = await pengajuan(B), balik = await pengajuan(A);
  assert.equal((await ADM('POST', `/rekomendasi/${buruk}/setujui`)).status, 409); // IPK 2.9
  assert.match((await ADM('POST', `/rekomendasi/${buruk}/setujui`)).data.error, /IPK/);
  assert.equal((await ADM('POST', `/rekomendasi/${ok}/setujui`)).status, 200);
  assert.equal((await ADM('POST', `/rekomendasi/${ok}/setujui`)).status, 409); // sudah disetujui
  assert.equal((await ADM('POST', `/rekomendasi/${balik}/perbaikan`, { catatan: '' })).status, 400);
  assert.equal((await ADM('POST', `/rekomendasi/${balik}/perbaikan`, { catatan: 'Rangkuman nilai tidak terbaca' })).status, 200);
  const lihat = (await req('t-a', 'GET', `/mahasiswa/rekomendasi/${balik}`)).data;
  assert.deepEqual([lihat.status, lihat.alasan_penolakan], ['draft', 'Rangkuman nilai tidak terbaca']);
  const detail = (await ADM('GET', `/rekomendasi/${ok}`)).data;
  assert.ok(detail.syarat.daftar.every((x) => x.ok));

  // pengajuan tanpa kategori (formulir mahasiswa tidak lagi memilihnya): tetap tampil di daftar, syarat kategori tidak dinilai, bisa disetujui
  const tanpaKategori = await pengajuan(A, 'diajukan', null);
  assert.ok((await ADM('GET', '/rekomendasi?status=diajukan')).data.some((x) => x.id === tanpaKategori));
  const dTanpa = (await ADM('GET', `/rekomendasi/${tanpaKategori}`)).data;
  assert.equal(dTanpa.kategori, null);
  assert.equal(dTanpa.syarat.daftar.some((x) => x.label === 'Kategori perusahaan diizinkan'), false);
  assert.equal(dTanpa.syarat.lolos, true);
  assert.equal((await ADM('POST', `/rekomendasi/${tanpaKategori}/setujui`)).status, 200);
  await db.query("UPDATE pengajuan_rekomendasi SET status = 'ditolak' WHERE id_pengajuan = ANY($1)", [[ok, buruk, balik, tanpaKategori]]); // bersihkan agar tes berikutnya tidak terpengaruh
});

test('persetujuan menerbitkan surat PDF bernomor yang bisa diunduh mahasiswa', async () => {
  const terbit = (await ADM('GET', '/rekomendasi?status=diterbitkan')).data;
  assert.ok(terbit.length >= 2);
  const milikA = terbit.find((x) => x.mahasiswa.npm === '19990001');
  const detail = (await ADM('GET', `/rekomendasi/${milikA.id}`)).data;
  assert.match(detail.surat.nomor_surat, /^00\d\/REK\//);
  assert.deepEqual(detail.riwayat_detail.map((x) => x.judul), ['Pengajuan dikirim mahasiswa', 'Disetujui dan surat diterbitkan']);
  assert.equal(detail.admin_pemeriksa, 'admin');
  assert.equal((await ADM('POST', `/rekomendasi/${milikA.id}/setujui`)).status, 409); // tidak terbit dua kali
  assert.equal((await ADM('GET', '/rekomendasi?q=11120002')).data.every((x) => x.mahasiswa.npm === '19990002'), true);

  const unduh = await req('t-a', 'GET', `/mahasiswa/rekomendasi/${milikA.id}/surat`);
  assert.equal(unduh.tipe, 'application/pdf');
  assert.equal(Buffer.from(unduh.data).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await req('t-b', 'GET', `/mahasiswa/rekomendasi/${milikA.id}/surat`)).status, 404); // bukan miliknya
  assert.equal((await ADM('GET', `/rekomendasi/${milikA.id}/surat`)).tipe, 'application/pdf');
});

test('admin mengisi nomor surat dan TTD, pratinjau tidak menerbitkan, terbit ulang mengganti nomor', async () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const id = await pengajuan(A);
  const pratinjau = await ADM('POST', `/rekomendasi/${id}/pratinjau`, { nomor_surat: '118/PS-SI/S1/VIII/2026', ttd: PNG });
  assert.equal(pratinjau.tipe, 'application/pdf');
  assert.equal((await ADM('GET', `/rekomendasi/${id}`)).data.status, 'diajukan'); // pratinjau tidak mengubah apa pun
  assert.equal((await ADM('POST', `/rekomendasi/${id}/setujui`, { nomor_surat: 'x' })).status, 400);
  assert.equal((await ADM('POST', `/rekomendasi/${id}/setujui`, { ttd: 'data:image/png;base64,AAAA' })).status, 400); // bukan PNG
  assert.equal((await ADM('POST', `/rekomendasi/${id}/setujui`, { nomor_surat: '118/PS-SI/S1/VIII/2026', ttd: PNG })).data.nomor_surat, '118/PS-SI/S1/VIII/2026');

  const lain = await pengajuan(A);
  assert.equal((await ADM('POST', `/rekomendasi/${lain}/setujui`, { nomor_surat: '118/PS-SI/S1/VIII/2026' })).status, 409); // nomor kembar
  assert.equal((await ADM('GET', `/rekomendasi/${lain}`)).data.status, 'diajukan');
  assert.equal((await ADM('POST', `/rekomendasi/${lain}/surat/ulang`, {})).status, 409); // belum terbit

  assert.equal((await ADM('POST', `/rekomendasi/${id}/surat/ulang`, { nomor_surat: '119/PS-SI/S1/VIII/2026' })).data.nomor_surat, '119/PS-SI/S1/VIII/2026');
  assert.equal((await ADM('GET', `/rekomendasi/${id}`)).data.surat.nomor_surat, '119/PS-SI/S1/VIII/2026');
  assert.equal((await req('t-a', 'GET', `/mahasiswa/rekomendasi/${id}/surat`)).tipe, 'application/pdf'); // mahasiswa hanya mengunduh
  await db.query("UPDATE pengajuan_rekomendasi SET status = 'ditolak' WHERE id_pengajuan = ANY($1)", [[id, lain]]); // tidak memengaruhi tes berikutnya
});

test('konversi: periksa berkas → pemetaan → setujui (surat terbit) → dosen terpisah', async () => {
  const idP = (await ADM('GET', '/rekomendasi?status=diterbitkan')).data.find((x) => x.mahasiswa.npm === '19990001').id;
  const { rows: [pen] } = await db.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) VALUES ($1, 'Dev', '2027-01-04', '2027-04-02', 'x.pdf', true, 'diterima_perusahaan') RETURNING id_penerimaan", [idP]);
  const { rows: [k] } = await db.query("INSERT INTO pengajuan_konversi (id_penerimaan, file_silabus, status) VALUES ($1, 's.pdf', 'diajukan') RETURNING id_konversi", [pen.id_penerimaan]);
  await db.query("INSERT INTO riwayat_status (jenis_objek, id_objek, status_baru) VALUES ('pengajuan_konversi', $1, 'diajukan')", [k.id_konversi]);
  const id = k.id_konversi;

  assert.equal((await ADM('POST', `/konversi/${id}/hasil`, { matkul: [] })).status, 400);
  assert.equal((await ADM('POST', `/konversi/${id}/periksa`, { lengkap: false })).status, 400); // alasan wajib
  assert.equal((await ADM('POST', `/konversi/${id}/periksa`, { lengkap: true })).status, 200);
  assert.equal((await ADM('POST', `/konversi/${id}/periksa`, { lengkap: true })).status, 409); // sudah diperiksa

  const mk = (await ADM('POST', '/mata-kuliah', { kode_mk: 'it011243', nama_mk: 'Pemrograman Web', sks: 3 })).data;
  assert.equal(mk.kode_mk, 'IT011243');
  assert.equal((await ADM('POST', '/mata-kuliah', { kode_mk: 'IT011243', nama_mk: 'Lain', sks: 2 })).status, 409);
  const mk2 = (await ADM('POST', '/mata-kuliah', { kode_mk: 'IT011245', nama_mk: 'Manajemen Proyek', sks: 2 })).data;

  assert.equal((await ADM('POST', `/konversi/${id}/hasil`, { matkul: [{ id_matkul: mk.id, sks_diakui: 4 }] })).status, 400); // melebihi SKS mata kuliah
  assert.equal((await ADM('POST', `/konversi/${id}/setujui`)).status, 409); // belum ada pemetaan
  assert.equal((await ADM('POST', `/konversi/${id}/hasil`, { matkul: [{ id_matkul: mk.id, sks_diakui: 3, keterangan: 'Sesuai proyek web' }, { id_matkul: mk2.id, sks_diakui: 2 }] })).status, 200);
  assert.deepEqual((await ADM('GET', `/konversi/${id}`)).data.matkul.map((x) => x.keterangan),['Sesuai proyek web', 'Tidak mengikuti perkuliahan, UTS, UAS/Ujian Utama, Praktikum Penunjang dan Wajib Mengikuti Ujian Capaian Pembelajaran.']);
  assert.equal((await ADM('POST', `/konversi/${id}/dosen`, { id_dosen: dosen.id_dosen })).status, 409); // belum disetujui

  // pemetaan belum final: mahasiswa belum melihat hasilnya
  const sebelum = (await req('t-a', 'GET', `/mahasiswa/konversi/${id}`)).data;
  assert.deepEqual([sebelum.status, sebelum.hasil], ['ditinjau', null]);
  assert.deepEqual((await ADM('GET', `/konversi/${id}`)).data.kuota, { disetujui: 0, batas: 2 });

  const setuju = (await ADM('POST', `/konversi/${id}/setujui`)).data;
  assert.match(setuju.nomor_surat, /^001\/KNV\//); // persetujuan langsung menerbitkan surat
  assert.equal((await ADM('POST', `/konversi/${id}/setujui`)).status, 409);
  assert.equal((await ADM('GET', '/dashboard')).data.ringkasan.belum_dosen, 1);
  assert.deepEqual((await ADM('GET', '/penugasan/ringkasan')).data, { total: 1, belum: 1, sudah: 0 });
  assert.equal((await ADM('GET', '/konversi?penugasan=belum')).data.length, 1);
  assert.equal((await ADM('POST', `/konversi/${id}/dosen`, { id_dosen: 9999 })).status, 400);
  assert.equal((await req('t-a', 'GET', `/mahasiswa/konversi/${id}`)).data.status, 'diterbitkan');

  assert.equal((await ADM('POST', `/konversi/${id}/dosen`, { id_dosen: dosen.id_dosen })).status, 200);
  assert.equal((await ADM('POST', `/konversi/${id}/dosen`, { id_dosen: dosen.id_dosen })).status, 200); // boleh diganti
  assert.deepEqual((await ADM('GET', '/penugasan/ringkasan')).data, { total: 1, belum: 0, sudah: 1 });
  const lihat = (await req('t-a', 'GET', `/mahasiswa/konversi/${id}`)).data;
  assert.deepEqual([lihat.status, lihat.dosen_pendamping, lihat.hasil.matkul.length, lihat.surat_tersedia], ['diterbitkan', 'dosen', 2, true]);
  const pdf = await req('t-a', 'GET', `/mahasiswa/konversi/${id}/surat`);
  assert.equal(pdf.tipe, 'application/pdf');
  const dash = (await req('t-a', 'GET', '/mahasiswa/dashboard')).data;
  assert.deepEqual([dash.sks_konversi, dash.dosen_pendamping], [5, 'dosen']);
  assert.deepEqual((await ADM('GET', `/konversi/${id}`)).data.riwayat.map((x) => x.status), ['diajukan', 'ditinjau', 'diproses', 'diterbitkan']);
  assert.equal((await ADM('GET', '/dashboard')).data.ringkasan.sedang_magang, 1);
});

test('periode: draft tidak tampil di publik, publikasi menampilkan jadwal konversi sendiri', async () => {
  const dasar = { tahun_akademik: 'PTA 2026/2027', gelombang: 1, nama_periode: 'Gelombang 1', semester: 'Genap', tgl_buka: '2026-11-01', tgl_tutup: '2026-12-31', batas_konversi: '2027-02-28', batas_laporan: '2027-05-31' };
  const publik = async () => (await fetch(`http://localhost:${server.address().port}/api/publik/periode`)).json();
  assert.equal((await ADM('POST', '/periode', { ...dasar, tahun_akademik: 'UJI 2026' })).status, 400);
  assert.equal((await ADM('POST', '/periode', { ...dasar, tgl_tutup: '2026-10-01' })).status, 400);
  assert.equal((await ADM('POST', '/periode', { ...dasar, batas_konversi: '2026-12-01' })).status, 400);
  assert.equal((await ADM('POST', '/periode', { ...dasar, min_ipk: 5 })).status, 400);
  assert.equal((await ADM('POST', '/periode', { ...dasar, semester: undefined })).status, 400);
  assert.equal((await ADM('POST', '/periode', { ...dasar, tgl_buka_konversi: '2027-01-10' })).status, 201); // butuh batas_konversi: ada, jadi sah

  const draft = (await ADM('POST', '/periode', { ...dasar, status: 'draft', nama_periode: 'Gelombang 1', min_semester: 6 })).data;
  assert.equal((await publik()).tgl_tutup, '2026-12-31'); // periode terbit sebelumnya tetap yang berjalan
  await db.query('DELETE FROM periode_magang'); // mulai dari kosong
  const d2 = (await ADM('POST', '/periode', { ...dasar, status: 'draft', min_semester: 6 })).data;
  assert.equal((await publik()).tersedia, false);
  const terbit = (await ADM('PUT', `/periode/${d2.id_periode}`, {
    ...dasar, status: 'dipublikasikan', tgl_buka_konversi: '2027-01-10', tgl_pengumuman: '2027-01-05',
    tgl_mulai_pelaksanaan: '2027-01-15', tgl_selesai_pelaksanaan: '2027-04-15', min_semester: 6, min_ipk: 3.25,
  })).data;
  assert.equal((await ADM('PUT', `/periode/${d2.id_periode}`, { ...dasar, tgl_mulai_pelaksanaan: '2027-04-15', tgl_selesai_pelaksanaan: '2027-01-15' })).status, 400);
  const p = await publik();
  assert.deepEqual([p.tersedia, p.jadwal[1].buka, p.min_semester, p.min_ipk, p.tgl_pengumuman, p.tgl_mulai_pelaksanaan, p.tgl_selesai_pelaksanaan], [true, '2027-01-10', 6, 3.25, '2027-01-05', '2027-01-15', '2027-04-15']);
  assert.ok(terbit.jadwal.length === 2 && draft.id_periode);

  // ambang periode dipakai evaluasi: semester 6 ke atas dan IPK 3.25
  const D = await mahasiswa('t-d', 'd@uji.test', '11120004', { ipk: 3.2, semester: 7 });
  const pd = await pengajuan(D);
  const r = (await ADM('POST', '/rekomendasi/validasi', { ids: [pd] })).data.hasil[0];
  assert.deepEqual([r.hasil, r.alasan], ['ditolak', 'IPK di bawah 3.25']);
});

test('monitoring, notifikasi, dan status periode', async () => {
  const mon = (await ADM('GET', '/monitoring')).data;
  assert.equal(mon.total, 1);
  assert.deepEqual(mon.data[0].progres, { disetujui: 0, total: 3 });
  assert.equal(mon.stat.menunggu_pengumpulan, 1);
  const detail = (await ADM('GET', `/monitoring/${mon.data[0].id}`)).data;
  assert.equal(detail.dokumen.length, 4);
  assert.equal(detail.dokumen[0].status, 'belum_diunggah');
  assert.equal((await ADM('GET', '/monitoring/999999')).status, 404);

  const nt = (await ADM('GET', '/notifikasi')).data;
  assert.ok(nt.belum_dibaca > 0 && nt.item.length > 0);
  await ADM('POST', '/notifikasi/baca');
  assert.equal((await ADM('GET', '/notifikasi')).data.belum_dibaca, 0);

  const p = (await ADM('GET', '/periode')).data[0];
  assert.equal(p.status_tampil, 'aktif');
  assert.equal((await ADM('POST', `/periode/${p.id_periode}/status`, { status: 'draft' })).data.status_tampil, 'draft');
  assert.equal((await ADM('GET', '/periode?status=draft')).data.length, 1);
  assert.equal((await ADM('GET', `/periode/${p.id_periode}`)).data.mengajukan, 0);
  await ADM('POST', `/periode/${p.id_periode}/status`, { status: 'dipublikasikan' });
});

test('manajemen akun dosen', async () => {
  const baru = { nama: 'Dosen Baru', nidn: '0412088502', email: 'baru@uji.test', no_telepon: '081234567890', password: 'sandi-awal-1' };
  assert.equal((await ADM('POST', '/akun/dosen', { ...baru, password: 'pendek' })).status, 400);
  assert.equal((await ADM('POST', '/akun/dosen', { ...baru, email: 'ada@uji.test' })).status, 409);
  assert.equal((await ADM('POST', '/akun/dosen', { ...baru, nidn: '0312088501' })).status, 409);
  const dibuatBaru = await ADM('POST', '/akun/dosen', baru);
  assert.deepEqual([dibuatBaru.status, dibuatBaru.data.email_terkirim], [201, true]);
  assert.deepEqual(akunUji.kirim, ['baru@uji.test']); // email verifikasi dikirim saat akun dibuat
  const daftar = (await ADM('GET', '/akun/dosen?q=baru')).data;
  assert.equal(daftar.length, 1);
  assert.equal((await ADM('PUT', `/akun/${daftar[0].id_user}/aktif`, { aktif: false })).status, 200);
  assert.equal((await ADM('GET', '/akun/dosen?status=nonaktif')).data.length, 1);
  assert.equal((await ADM('PUT', `/akun/${idAdminUser}/aktif`, { aktif: false })).status, 409); // bukan akun sendiri
  assert.equal((await ADM('GET', '/dosen')).data.some((d) => d.nidn === baru.nidn), false); // nonaktif tidak bisa dipilih

  // verifikasi email: status terbaca dari Supabase, kirim ulang hanya untuk email yang belum terverifikasi
  const { id_user } = daftar[0];
  assert.equal((await ADM('GET', '/akun/dosen?q=baru')).data[0].email_terverifikasi, true);
  assert.equal((await ADM('POST', `/akun/dosen/${id_user}/verifikasi-ulang`)).status, 409);
  akunUji.sudah = false;
  assert.equal((await ADM('GET', '/akun/dosen?q=baru')).data[0].email_terverifikasi, false);
  assert.equal((await ADM('POST', `/akun/dosen/${id_user}/verifikasi-ulang`)).status, 200);
  assert.deepEqual(akunUji.kirim, ['baru@uji.test', 'baru@uji.test']);
  akunUji.sudah = null; // akun login hilang dari Supabase Auth
  assert.equal((await ADM('GET', '/akun/dosen?q=baru')).data[0].email_terverifikasi, null);
  assert.match((await ADM('POST', `/akun/dosen/${id_user}/verifikasi-ulang`)).data.error, /tidak ditemukan/);
  akunUji.sudah = true;
  assert.equal((await ADM('POST', '/akun/dosen/999999/verifikasi-ulang')).status, 404);
});

test('NPM dan nomor telepon: cek saat daftar, NPM harus berkode prodi Sistem Informasi, lepas NPM hanya bila belum punya pengajuan', async () => {
  const pengisiIseng = await mahasiswa('t-iseng', 'iseng@uji.test', '11124101', { verifikasi: 'menunggu' });
  const sudahAjukan = await mahasiswa('t-ada', 'ada2@uji.test', '11124102');
  await pengajuan(sudahAjukan);
  assert.equal((await req(null, 'GET', '/publik/npm/11124101')).data.tersedia, false);
  assert.equal((await req(null, 'GET', '/publik/npm/11124109')).data.tersedia, true);
  assert.equal((await req(null, 'GET', '/publik/npm/1234')).status, 400);
  const bukanSI = await req(null, 'GET', '/publik/npm/19990109'); // 199 bukan kode prodi Sistem Informasi
  assert.equal(bukanSI.status, 400);
  assert.match(bukanSI.data.error, /Sistem Informasi/);
  assert.equal((await req(null, 'GET', '/publik/npm/11999109')).status, 400); // angkatan 99 melebihi tahun ini
  assert.equal((await req(null, 'GET', '/publik/telepon/08120124101')).data.tersedia, false);
  assert.equal((await req(null, 'GET', '/publik/telepon/081299999999')).data.tersedia, true);
  assert.equal((await req(null, 'GET', '/publik/telepon/123')).status, 400);
  assert.equal((await ADM('POST', `/mahasiswa/${sudahAjukan}/lepas-npm`)).status, 409);
  assert.equal((await ADM('POST', `/mahasiswa/${pengisiIseng}/lepas-npm`)).status, 200);
  assert.equal((await req(null, 'GET', '/publik/npm/11124101')).data.tersedia, true);
  const { rows: [u] } = await db.query("SELECT is_aktif FROM users WHERE email = 'iseng@uji.test'");
  assert.equal(u.is_aktif, false);
});

test('detail mahasiswa admin menampilkan jenis dan surat penerimaan riwayat magang', async () => {
  const idP = await pengajuan(A, 'diterbitkan');
  const loc = await storage.simpan(Buffer.from('%PDF-1.4\n%mandiri\n'), 'mandiri');
  const { rows: [pen] } = await db.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) VALUES ($1, 'QA Intern', '2027-02-01', '2027-05-01', $2, false, 'diterima_perusahaan') RETURNING id_penerimaan", [idP, loc]);
  await db.query("INSERT INTO riwayat_magang (id_mahasiswa, nama_perusahaan, tahun, sumber, id_penerimaan) VALUES ($1, 'PT Uji', 2027, 'sistem', $2)", [A, pen.id_penerimaan]);
  const detail = (await ADM('GET', `/mahasiswa/${A}`)).data;
  const entri = detail.riwayat_magang.find((r) => r.id_penerimaan === pen.id_penerimaan);
  assert.deepEqual([entri.jenis, entri.posisi, entri.surat_penerimaan], ['mandiri', 'QA Intern', true]);
  assert.equal((await ADM('GET', `/mahasiswa/${A}/penerimaan/${pen.id_penerimaan}/surat`)).tipe, 'application/pdf');
  assert.equal((await ADM('GET', `/mahasiswa/${B}/penerimaan/${pen.id_penerimaan}/surat`)).status, 404);
});

test('profil admin: lihat profil dan ubah nomor telepon', async () => {
  const p = (await ADM('GET', '/profil')).data;
  assert.deepEqual([p.nip, p.jabatan, p.no_telepon], ['198001', 'CP Magang', '081200000001']);
  assert.equal((await ADM('PUT', '/profil', { no_telepon: '1234' })).status, 400);
  assert.equal((await ADM('PUT', '/profil', { no_telepon: '081311112222' })).status, 200);
  assert.equal((await ADM('GET', '/profil')).data.no_telepon, '081311112222');
});

test('mata kuliah: edit hanya kode dan semester, nama dan SKS terkunci', async () => {
  const mk = (await ADM('POST', '/mata-kuliah', { kode_mk: 'ED101', nama_mk: 'Uji Edit', sks: 3, semester: 5 })).data;
  await ADM('POST', '/mata-kuliah', { kode_mk: 'ED102', nama_mk: 'Uji Edit Lain', sks: 2, semester: 6 });

  // kode dinormalkan huruf besar; sks dan nama_mk dari permintaan diabaikan (SKS tetap baku)
  const baru = await ADM('PUT', `/mata-kuliah/${mk.id}`, { kode_mk: ' ed201 ', semester: 6, sks: 6, nama_mk: 'Diganti' });
  assert.equal(baru.status, 200);
  assert.deepEqual([baru.data.kode_mk, baru.data.semester, baru.data.sks, baru.data.nama_mk], ['ED201', 6, 3, 'Uji Edit']);
  const semester6 = (await ADM('GET', '/mata-kuliah?semester=6')).data;
  assert.deepEqual(semester6.filter((x) => x.id === mk.id).map((x) => [x.kode_mk, x.sks]), [['ED201', 3]]); // tersimpan, tampil di daftar semester baru
  assert.equal((await ADM('GET', '/mata-kuliah?semester=5')).data.some((x) => x.id === mk.id), false);

  assert.equal((await ADM('PUT', `/mata-kuliah/${mk.id}`, { kode_mk: 'ED201', semester: 9 })).status, 400); // semester 1-8
  assert.equal((await ADM('PUT', `/mata-kuliah/${mk.id}`, { kode_mk: 'x', semester: 5 })).status, 400); // kode 3-15 karakter
  assert.equal((await ADM('PUT', `/mata-kuliah/${mk.id}`, { semester: 5 })).status, 400); // kode wajib
  assert.equal((await ADM('PUT', `/mata-kuliah/${mk.id}`, { kode_mk: 'ed102', semester: 6 })).status, 409); // kode sudah dipakai mata kuliah lain
  assert.equal((await ADM('PUT', '/mata-kuliah/999999', { kode_mk: 'ED999', semester: 5 })).status, 404);
  assert.equal((await req('t-a', 'PUT', `/admin/mata-kuliah/${mk.id}`, { kode_mk: 'ED300', semester: 5 })).status, 403); // bukan admin
});

test('kategori perusahaan: tambah, ubah status izin, dan jaga yang masih dipakai', async () => {
  const awal = (await ADM('GET', '/kategori-perusahaan')).data;
  assert.ok(awal.length >= 5);
  assert.equal((await ADM('POST', '/kategori-perusahaan', { nama_kategori: 'BUMN', is_diizinkan: true })).status, 409);
  const baru = (await ADM('POST', '/kategori-perusahaan', { nama_kategori: 'Startup Uji', is_diizinkan: false })).data;
  assert.equal((await req(null, 'GET', '/publik/periode')).data.kategori_diizinkan.includes('Startup Uji'), false);
  assert.equal((await ADM('PUT', `/kategori-perusahaan/${baru.id}`, { nama_kategori: 'Startup Uji', is_diizinkan: true })).status, 200);
  assert.equal((await req(null, 'GET', '/publik/periode')).data.kategori_diizinkan.includes('Startup Uji'), true);
  assert.equal((await ADM('DELETE', '/kategori-perusahaan/2')).status, 409); // dipakai di pengajuan
  assert.equal((await ADM('DELETE', `/kategori-perusahaan/${baru.id}`)).status, 200);
});

test('template surat: bawaan, validasi format, aktifkan kustom dan terbitkan surat', async () => {
  const daftar = (await ADM('GET', '/template-surat')).data;
  const bawaanRek = daftar.find((t) => t.jenis_surat === 'rekomendasi' && t.bawaan);
  assert.ok(bawaanRek && bawaanRek.is_aktif);

  const isiBawaan = (await ADM('GET', `/template-surat/${bawaanRek.id}/isi`)).data.isi_template;
  assert.match(isiBawaan, /^@profil rekomendasi/);

  // Tolak jenis profil salah atau sintaks @baris rusak
  assert.equal((await ADM('POST', '/template-surat', {
    jenis_surat: 'rekomendasi', nama_template: 'Salah Profil', isi_template: '@profil konversi\n\nHalo',
  })).status, 400);
  assert.equal((await ADM('POST', '/template-surat', {
    jenis_surat: 'rekomendasi', nama_template: 'Baris Rusak', isi_template: '@profil rekomendasi\n\n@baris 80 150 160\nTanpa titik dua',
  })).status, 400);

  // Simpan template kustom aktif lalu terbitkan surat dengan template tersebut
  const kustom = (await ADM('POST', '/template-surat', {
    jenis_surat: 'rekomendasi', nama_template: 'Rekomendasi Kustom Uji', isi_template: isiBawaan.replace('SURAT REKOMENDASI', 'SURAT REKOMENDASI KUSTOM'),
  })).data;
  assert.equal(kustom.is_aktif, true);
  const idMhs = await mahasiswa('t-tmpl', 'tmpl@uji.test', '11120005');
  const idPeng = await pengajuan(idMhs);
  assert.equal((await ADM('POST', `/rekomendasi/${idPeng}/setujui`, {})).status, 200);
  const { rows: [surat] } = await db.query('SELECT id_template FROM surat WHERE id_pengajuan = $1', [idPeng]);
  assert.equal(surat.id_template, kustom.id);

  // Template bawaan / aktif / sudah terpakai tidak bisa dihapus; aktifkan kembali bawaan lalu tes template menganggur
  assert.equal((await ADM('DELETE', `/template-surat/${bawaanRek.id}`)).status, 409);
  assert.equal((await ADM('DELETE', `/template-surat/${kustom.id}`)).status, 409);
  assert.equal((await ADM('PUT', `/template-surat/${bawaanRek.id}/aktifkan`)).status, 200);
  assert.equal((await ADM('DELETE', `/template-surat/${kustom.id}`)).status, 409); // sudah dipakai di surat

  const nganggur = (await ADM('POST', '/template-surat', {
    jenis_surat: 'konversi',
    nama_template: 'Konversi Nganggur',
    isi_template: (await ADM('GET', `/template-surat/${daftar.find((t) => t.jenis_surat === 'konversi' && t.bawaan).id}/isi`)).data.isi_template,
    aktifkan: false,
  })).data;
  assert.equal(storage.isi.has(nganggur.file_template), true);
  assert.equal((await ADM('DELETE', `/template-surat/${nganggur.id}`)).status, 200);
  assert.equal(storage.isi.has(nganggur.file_template), false);
});


test('hapus akun: mahasiswa beserta datanya, dosen tanpa riwayat; dosen berriwayat dan admin ditolak', async () => {
  const hitung = async (sql, p) => (await db.query(sql, p)).rows[0].n;
  // mahasiswa dengan pengajuan, dokumen pendukung (berkas storage), dan riwayat status
  const idMhs = await mahasiswa('t-hapus', 'hapus@uji.test', '11124301');
  const idPengajuan = await pengajuan(idMhs);
  const lokasi = await storage.simpan(Buffer.from('%PDF-1.4'), 'uji/hapus');
  await db.query("INSERT INTO dokumen_pengajuan (id_pengajuan, jenis_dokumen, file_dokumen, nama_asli, ukuran) VALUES ($1, 'rangkuman_nilai', $2, 'a.pdf', 8)", [idPengajuan, lokasi]);
  await db.query("INSERT INTO riwayat_status (jenis_objek, id_objek, status_baru) VALUES ('pengajuan_rekomendasi', $1, 'diajukan')", [idPengajuan]);
  const { rows: [u] } = await db.query("SELECT id_user, auth_id FROM users WHERE email = 'hapus@uji.test'");
  assert.equal((await ADM('DELETE', `/akun/${u.id_user}`)).data.auth_dihapus, true);
  assert.deepEqual([
    await hitung('SELECT count(*)::int AS n FROM users WHERE id_user = $1', [u.id_user]),
    await hitung('SELECT count(*)::int AS n FROM mahasiswa WHERE id_mahasiswa = $1', [idMhs]),
    await hitung('SELECT count(*)::int AS n FROM pengajuan_rekomendasi WHERE id_pengajuan = $1', [idPengajuan]),
    await hitung("SELECT count(*)::int AS n FROM riwayat_status WHERE jenis_objek = 'pengajuan_rekomendasi' AND id_objek = $1", [idPengajuan]),
  ], [0, 0, 0, 0]);
  assert.equal(storage.isi.has(lokasi), false); // berkas storage ikut dihapus
  assert.ok(akunUji.dihapus.includes(u.auth_id)); // dan akun login di Supabase Auth
  assert.equal((await ADM('DELETE', `/akun/${u.id_user}`)).status, 404); // sudah tidak ada

  // dosen tanpa riwayat bisa dihapus; dosen yang sudah membimbing ditolak
  const idDosenBaru = await akun('t-dosen-hapus', 'dosenhapus@uji.test', 'dosen');
  await db.query("INSERT INTO dosen (id_user, nidn, no_telepon) VALUES ($1, '0912088599', '081200009999')", [idDosenBaru]);
  assert.equal((await ADM('DELETE', `/akun/${idDosenBaru}`)).status, 200);
  assert.equal(await hitung('SELECT count(*)::int AS n FROM dosen WHERE id_user = $1', [idDosenBaru]), 0);
  const dibimbing = await ADM('DELETE', `/akun/${idDosenUser}`);
  assert.equal(dibimbing.status, 409);
  assert.match(dibimbing.data.error, /Nonaktifkan/);

  // akun admin tidak bisa dihapus lewat fitur ini
  assert.equal((await ADM('DELETE', `/akun/${idAdminUser}`)).status, 404);
});

test('filter mata kuliah sesuai semester mahasiswa, notifikasi PTA/ATA utuh, & batas 2 periode di sisi admin', async () => {
  // Notifikasi periode menampilkan PTA/ATA + tahun secara penuh
  const besok = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const awal = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
  await db.query("UPDATE riwayat_status SET diubah_pada = now() - interval '2 days'");
  await db.query("UPDATE dokumen_akhir SET diunggah_pada = now() - interval '2 days'");
  await db.query('UPDATE periode_magang SET tahun_akademik = $1, tgl_buka = $2, tgl_tutup = $3', ['PTA 2026/2027', awal, besok]);
  const notif = (await ADM('GET', '/notifikasi')).data;
  assert.ok(notif.item.some((x) => x.nama === 'Periode PTA 2026/2027'));

  // Filter mata kuliah per semester & penolakan lintas semester pada konversi SKS
  const mkSem5 = (await ADM('POST', '/mata-kuliah', { kode_mk: 'AK051001', nama_mk: 'Sistem Operasi Sem 5', sks: 3, semester: 5 })).data;
  const mkSem6 = (await ADM('POST', '/mata-kuliah', { kode_mk: 'AK061001', nama_mk: 'Data Mining Sem 6', sks: 3, semester: 6 })).data;
  assert.equal(mkSem5.semester, 5);
  const hanyaSem5 = (await ADM('GET', '/mata-kuliah?semester=5')).data;
  assert.ok(hanyaSem5.some((x) => x.id === mkSem5.id));
  assert.equal(hanyaSem5.some((x) => x.id === mkSem6.id), false);

  const mSem5 = await mahasiswa('t-sem5', 'sem5@uji.test', '11124505', { semester: 5 });
  const rekSem5 = await pengajuan(mSem5, 'diterbitkan');
  const { rows: [pen5] } = await db.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) VALUES ($1, 'Analyst', '2027-01-04', '2027-04-02', 'x.pdf', true, 'diterima_perusahaan') RETURNING id_penerimaan", [rekSem5]);
  const { rows: [kv5] } = await db.query("INSERT INTO pengajuan_konversi (id_penerimaan, file_silabus, status) VALUES ($1, 's.pdf', 'ditinjau') RETURNING id_konversi", [pen5.id_penerimaan]);
  assert.equal((await ADM('POST', `/konversi/${kv5.id_konversi}/hasil`, { matkul: [{ id_matkul: mkSem6.id, sks_diakui: 3 }] })).status, 400);
  assert.equal((await ADM('POST', `/konversi/${kv5.id_konversi}/hasil`, { matkul: [{ id_matkul: mkSem5.id, sks_diakui: 3 }] })).status, 200);

  // Admin juga menegakkan batas 2 periode berbeda saat validasi/setujui
  const [{ id_periode: per1 }] = (await db.query('SELECT id_periode FROM periode_magang ORDER BY id_periode DESC LIMIT 1')).rows;
  const { rows: [{ id_periode: per2 }] } = await db.query("INSERT INTO periode_magang (tahun_akademik, gelombang, nama_periode, semester, tgl_buka, tgl_tutup, batas_konversi, batas_laporan, status) VALUES ('ATA 2026/2027', 1, 'G2', 'Genap', '2027-01-01', '2027-03-01', '2027-04-01', '2027-06-01', 'dipublikasikan') RETURNING id_periode");
  const { rows: [{ id_periode: per3 }] } = await db.query("INSERT INTO periode_magang (tahun_akademik, gelombang, nama_periode, semester, tgl_buka, tgl_tutup, batas_konversi, batas_laporan, status) VALUES ('PTA 2027/2028', 1, 'G3', 'Ganjil', '2027-07-01', '2027-09-01', '2027-10-01', '2027-12-01', 'dipublikasikan') RETURNING id_periode");
  const mBts = await mahasiswa('t-bts', 'bts@uji.test', '11124506', { semester: 6 });
  await db.query("INSERT INTO pengajuan_rekomendasi (id_mahasiswa, id_periode, id_kategori, nama_perusahaan, kepada, alamat_perusahaan, tgl_mulai, tgl_selesai, status) VALUES ($1, $2, 2, 'P1', 'HR', 'Depok', '2027-01-01', '2027-03-01', 'diterbitkan'), ($1, $3, 2, 'P2', 'HR', 'Depok', '2027-04-01', '2027-06-01', 'diajukan')", [mBts, per1, per2]);
  const { rows: [pKe3] } = await db.query("INSERT INTO pengajuan_rekomendasi (id_mahasiswa, id_periode, id_kategori, nama_perusahaan, kepada, alamat_perusahaan, tgl_mulai, tgl_selesai, status) VALUES ($1, $2, 2, 'P3', 'HR', 'Depok', '2027-08-01', '2027-10-01', 'diajukan') RETURNING id_pengajuan", [mBts, per3]);
  const setujuP3 = await ADM('POST', `/rekomendasi/${pKe3.id_pengajuan}/setujui`, {});
  assert.equal(setujuP3.status, 409);
  assert.match(setujuP3.data.error, /2 periode/);

  // Verifikasi nama MK 70 karakter di endpoint admin & seed 28 MK Reguler+SARMAG (idempoten, tanpa hapus tanda bintang)
  assert.equal((await ADM('POST', '/mata-kuliah', { kode_mk: 'MK70TEST', nama_mk: 'A'.repeat(70), sks: 2, semester: 7 })).status, 201);
  assert.equal((await ADM('POST', '/mata-kuliah', { kode_mk: 'MK71TEST', nama_mk: 'A'.repeat(71), sks: 2, semester: 7 })).status, 400);

  const dbSeed = await buatDbUji();
  assert.equal(await seedMataKuliah(dbSeed), 28);
  assert.equal(await seedMataKuliah(dbSeed), 28); // idempoten
  const { rows: rowsSeed } = await dbSeed.query('SELECT kode_mk, nama_mk, sks, semester FROM mata_kuliah ORDER BY semester, kode_mk');
  assert.equal(rowsSeed.length, 28);
  assert.equal(rowsSeed.filter((x) => x.semester === 5).length, 8);
  assert.equal(rowsSeed.filter((x) => x.semester === 6).length, 9);
  assert.equal(rowsSeed.filter((x) => x.semester === 7).length, 11);
  assert.equal(rowsSeed.find((x) => x.kode_mk === 'PB011206').nama_mk, 'Etika dan Profesionalisme Teknologi Sistem Informasi');
  assert.equal(rowsSeed.find((x) => x.kode_mk === 'AK011305').nama_mk, 'Interaksi Manusia dan Komputer */**');
});
