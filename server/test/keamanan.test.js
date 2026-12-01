import test from 'node:test';
import assert from 'node:assert/strict';
import { buatApp } from '../app.js';
import { verifikatorSupabase } from '../auth.js';
import { buatDbUji, storageUji } from './dbUji.js';

const db = await buatDbUji();
const identitas = { 'token-a': { auth_id: '11111111-1111-4111-8111-111111111111', email: 'a@uji.test', nama: 'A' } };
const server = buatApp({ db, storage: storageUji(), verifikasi: async (t) => identitas[t] ?? null, batas: { gagalAuth: { jendelaMs: 60_000, maks: 3 }, tulis: { jendelaMs: 60_000, maks: 5 } } }).listen(0);
test.after(() => server.close());
const dasar = () => `http://localhost:${server.address().port}/api`;
const req = (token, method, rute, body) => fetch(`${dasar()}${rute}`, { method, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });

test('header keamanan terpasang dan tidak membocorkan teknologi', async () => {
  const res = await fetch(`${dasar()}/publik/periode`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('id bukan angka dijawab 400, bukan 500; JSON rusak 400', async () => {
  await db.query("INSERT INTO users (auth_id, email, nama, peran) VALUES ('11111111-1111-4111-8111-111111111111', 'a@uji.test', 'A', 'admin')");
  await db.query("INSERT INTO admin (id_user, nip, jabatan, no_telepon) SELECT id_user, '1', 'CP', '0812' FROM users");
  assert.equal((await req('token-a', 'GET', '/admin/rekomendasi/abc')).status, 400);
  assert.equal((await req('token-a', 'GET', "/admin/rekomendasi?q=' OR 1=1 --&status=diajukan';DROP TABLE users")).status, 200); // tidak ada SQL dinamis dari input
  assert.equal((await db.query('SELECT count(*)::int n FROM users')).rows[0].n, 1);
  const rusak = await fetch(`${dasar()}/admin/periode`, { method: 'POST', headers: { Authorization: 'Bearer token-a', 'Content-Type': 'application/json' }, body: '{rusak' });
  assert.equal(rusak.status, 400);
});

test('login OAuth Google: verifikator dan pembuatan akun mahasiswa otomatis', async () => {
  const cek = verifikatorSupabase({
    auth: {
      async getUser(t) {
        if (t !== 't-oidc') return { error: new Error('invalid') };
        return { data: { user: { id: 'uid-1', email: '  Budi@Gmail.Com ', user_metadata: { name: '  Budi Santoso  ' } } } };
      },
    },
  });
  assert.deepEqual(await cek('t-oidc'), { auth_id: 'uid-1', email: 'budi@gmail.com', nama: 'Budi Santoso' });
  assert.equal(await cek('salah'), null);

  identitas['token-google'] = { auth_id: '22222222-2222-4222-8222-222222222222', email: 'GUser@Gmail.com', nama: 'Google Mahasiswa' };
  const saya = await req('token-google', 'GET', '/saya');
  assert.equal(saya.status, 200);
  assert.deepEqual(await saya.json(), { peran: 'mahasiswa', nama: 'Google Mahasiswa', email: 'guser@gmail.com' });

  identitas['token-duplikat'] = { auth_id: '33333333-3333-4333-8333-333333333333', email: 'guser@gmail.com', nama: 'Lain' };
  assert.equal((await req('token-duplikat', 'GET', '/saya')).status, 409);

  await db.query("UPDATE users SET is_aktif = FALSE WHERE email = 'guser@gmail.com'");
  assert.equal((await req('token-google', 'GET', '/saya')).status, 403);
});

test('keamanan fitur baru: bypass batas 2 periode, bypass auto-lock, manipulasi IPK/semester/cuti, IDOR & lintas peran', async () => {
  const dbSec = await buatDbUji();
  const storageSec = storageUji();
  const idSec = {
    'sec-admin': { auth_id: 'a0000000-0000-4000-8000-000000000001', email: 'secadmin@uji.test', nama: 'Sec Admin' },
    'sec-dosen': { auth_id: 'd0000000-0000-4000-8000-000000000002', email: 'secdosen@uji.test', nama: 'Sec Dosen' },
    'sec-mhs1': { auth_id: '10000000-0000-4000-8000-000000000003', email: 'secm1@uji.test', nama: 'Sec M1' },
    'sec-mhs2': { auth_id: '20000000-0000-4000-8000-000000000004', email: 'secm2@uji.test', nama: 'Sec M2' },
    'sec-cuti': { auth_id: '30000000-0000-4000-8000-000000000005', email: 'seccuti@uji.test', nama: 'Sec Cuti' },
  };
  const srvSec = buatApp({ db: dbSec, storage: storageSec, verifikasi: async (t) => idSec[t] ?? null, batas: { gagalAuth: { jendelaMs: 60_000, maks: 50 }, tulis: { jendelaMs: 60_000, maks: 200 } } }).listen(0);
  const url = `http://localhost:${srvSec.address().port}/api`;
  const call = async (token, method, rute, body) => {
    const res = await fetch(`${url}${rute}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    const json = (res.headers.get('content-type') ?? '').includes('json');
    return { status: res.status, data: json ? await res.json() : null };
  };

  try {
    const { rows: [ua] } = await dbSec.query("INSERT INTO users (auth_id, email, nama, peran) VALUES ($1, 'secadmin@uji.test', 'Sec Admin', 'admin') RETURNING id_user", [idSec['sec-admin'].auth_id]);
    await dbSec.query("INSERT INTO admin (id_user, nip, jabatan, no_telepon) VALUES ($1, '9901', 'CP', '081200009901')", [ua.id_user]);
    const { rows: [ud] } = await dbSec.query("INSERT INTO users (auth_id, email, nama, peran) VALUES ($1, 'secdosen@uji.test', 'Sec Dosen', 'dosen') RETURNING id_user", [idSec['sec-dosen'].auth_id]);
    await dbSec.query("INSERT INTO dosen (id_user, nidn, no_telepon) VALUES ($1, '99020001', '081200009902')", [ud.id_user]);

    const hari = (o) => new Date(Date.now() + o * 86_400_000).toISOString().slice(0, 10);
    const { rows: [p1] } = await dbSec.query(
      "INSERT INTO periode_magang (tahun_akademik, gelombang, nama_periode, semester, tgl_buka, tgl_tutup, batas_konversi, batas_laporan, status) VALUES ('PTA 2026/2027', 1, 'G1', 'Ganjil', $1, $2, $3, $4, 'dipublikasikan') RETURNING id_periode",
      [hari(-10), hari(20), hari(40), hari(60)],
    );

    const profil1 = { nama: 'Sec M1', npm: '11125001', semester: 5, no_telepon: '081288880001', alamat: 'Jl. Margonda Raya No. 1, Depok', status_aktif: true, status_cuti: false };
    assert.equal((await call('sec-mhs1', 'PUT', '/mahasiswa/me', { body: undefined })).status, 400);
    assert.equal((await call('sec-mhs1', 'PUT', '/mahasiswa/me', { ...profil1, status_verifikasi: 'terverifikasi' })).status, 200);
    // Injeksi field status_verifikasi tidak memverifikasi akun secara sepihak
    assert.equal((await call('sec-mhs1', 'GET', '/mahasiswa/me')).data.status_verifikasi, 'menunggu');

    // Akses lintas peran (broken access control)
    assert.equal((await call('sec-mhs1', 'GET', '/admin/dashboard')).status, 403);
    assert.equal((await call('sec-mhs1', 'POST', '/admin/mata-kuliah', { kode_mk: 'SEC501', nama_mk: 'Bypass', sks: 3, semester: 5 })).status, 403);
    assert.equal((await call('sec-dosen', 'GET', '/admin/rekomendasi')).status, 403);
    assert.equal((await call('sec-admin', 'GET', '/mahasiswa/riwayat-magang')).status, 403);

    // Manipulasi parameter cuti & IPK: DB status_cuti=true tidak dapat di-bypass dengan konfirmasi_tidak_cuti=true
    await call('sec-cuti', 'PUT', '/mahasiswa/me', { ...profil1, nama: 'Sec Cuti', npm: '11125002', no_telepon: '081288880002', status_cuti: true });
    const reqCutiSpoof = await call('sec-cuti', 'POST', '/mahasiswa/rekomendasi', {
      id_kategori: 2, nama_perusahaan: 'PT Bypass', kepada: 'HRD', alamat_perusahaan: 'Depok',
      tgl_mulai: hari(1), tgl_selesai: hari(30), ipk: 3.9,
      sedang_cuti: false, status_cuti: false, konfirmasi_tidak_cuti: true, konfirmasi_ipk_layak: true,
    });
    assert.equal(reqCutiSpoof.status, 409);

    // Manipulasi IPK rendah dengan konfirmasi_ipk_layak=true tetap ditolak
    const reqIpkRendah = await call('sec-mhs1', 'POST', '/mahasiswa/rekomendasi', {
      id_kategori: 2, nama_perusahaan: 'PT IPK', kepada: 'HRD', alamat_perusahaan: 'Depok',
      tgl_mulai: hari(1), tgl_selesai: hari(30), ipk: 2.1,
      konfirmasi_tidak_cuti: true, konfirmasi_ipk_layak: true,
    });
    assert.equal(reqIpkRendah.status, 409);

    // Manipulasi mengubah IPK setelah status terverifikasi harus me-reset status_verifikasi -> menunggu
    const mhs1 = (await dbSec.query("SELECT id_mahasiswa FROM mahasiswa WHERE npm = '11125001'")).rows[0];
    await dbSec.query("UPDATE mahasiswa SET ipk = 3.5, status_verifikasi = 'terverifikasi' WHERE id_mahasiswa = $1", [mhs1.id_mahasiswa]);
    const rekValid = {
      id_kategori: 2, nama_perusahaan: 'PT Aman', kepada: 'HRD', alamat_perusahaan: 'Depok',
      tgl_mulai: hari(1), tgl_selesai: hari(30), ipk: 3.85,
      id_periode: 9999, status: 'diterbitkan', semester: 8,
      konfirmasi_tidak_cuti: true, konfirmasi_ipk_layak: true,
    };
    const r1 = await call('sec-mhs1', 'POST', '/mahasiswa/rekomendasi', rekValid);
    assert.equal(r1.status, 201);
    assert.deepEqual([r1.data.status, r1.data.semester, r1.data.id_periode], ['draft', 5, p1.id_periode]);
    assert.equal((await call('sec-mhs1', 'GET', '/mahasiswa/me')).data.status_verifikasi, 'menunggu');

    // Bypass batas 2 periode (draft periode 3 atau kirim langsung)
    const { rows: [p2] } = await dbSec.query(
      "INSERT INTO periode_magang (tahun_akademik, gelombang, nama_periode, semester, tgl_buka, tgl_tutup, batas_konversi, batas_laporan, status) VALUES ('ATA 2026/2027', 1, 'G2', 'Genap', $1, $2, $3, $4, 'dipublikasikan') RETURNING id_periode",
      [hari(-5), hari(25), hari(45), hari(65)],
    );
    await dbSec.query("INSERT INTO pengajuan_rekomendasi (id_mahasiswa, id_periode, id_kategori, nama_perusahaan, kepada, alamat_perusahaan, tgl_mulai, tgl_selesai, ipk, semester, status) VALUES ($1, $2, 2, 'PT P1', 'HRD', 'Depok', $3, $4, 3.5, 5, 'diterbitkan'), ($1, $5, 2, 'PT P2', 'HRD', 'Depok', $3, $4, 3.5, 5, 'diterbitkan')", [mhs1.id_mahasiswa, p1.id_periode, hari(1), hari(30), p2.id_periode]);
    const { rows: [p3] } = await dbSec.query(
      "INSERT INTO periode_magang (tahun_akademik, gelombang, nama_periode, semester, tgl_buka, tgl_tutup, batas_konversi, batas_laporan, status) VALUES ('PTA 2027/2028', 1, 'G3', 'Ganjil', $1, $2, $3, $4, 'dipublikasikan') RETURNING id_periode",
      [hari(-2), hari(30), hari(50), hari(70)],
    );
    assert.equal((await call('sec-mhs1', 'POST', '/mahasiswa/rekomendasi', rekValid)).status, 409);
    const { rows: [draftBypass] } = await dbSec.query("INSERT INTO pengajuan_rekomendasi (id_mahasiswa, id_periode, id_kategori, nama_perusahaan, kepada, alamat_perusahaan, tgl_mulai, tgl_selesai, ipk, semester, status) VALUES ($1, $2, 2, 'Bypass', 'HRD', 'Depok', $3, $4, 3.5, 5, 'draft') RETURNING id_pengajuan", [mhs1.id_mahasiswa, p3.id_periode, hari(1), hari(30)]);
    assert.equal((await call('sec-mhs1', 'POST', `/mahasiswa/rekomendasi/${draftBypass.id_pengajuan}/kirim`)).status, 409);

    // Manipulasi semester mata kuliah pada konversi SKS
    const mkSem7 = (await call('sec-admin', 'POST', '/admin/mata-kuliah', { kode_mk: 'SEC701', nama_mk: 'MK Sem 7', sks: 3, semester: 7 })).data;
    const { rows: [penA] } = await dbSec.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) SELECT id_pengajuan, 'Dev', $2, $3, 's.pdf', true, 'selesai' FROM pengajuan_rekomendasi WHERE id_mahasiswa = $1 AND id_periode = $4 RETURNING id_penerimaan", [mhs1.id_mahasiswa, hari(1), hari(30), p1.id_periode]);
    const { rows: [penB] } = await dbSec.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) SELECT id_pengajuan, 'QA', $2, $3, 's.pdf', true, 'selesai' FROM pengajuan_rekomendasi WHERE id_mahasiswa = $1 AND id_periode = $4 RETURNING id_penerimaan", [mhs1.id_mahasiswa, hari(1), hari(30), p2.id_periode]);
    const { rows: [kvA] } = await dbSec.query("INSERT INTO pengajuan_konversi (id_penerimaan, file_silabus, status) VALUES ($1, 's.pdf', 'ditinjau') RETURNING id_konversi", [penA.id_penerimaan]);
    assert.equal((await call('sec-admin', 'POST', `/admin/konversi/${kvA.id_konversi}/hasil`, { matkul: [{ id_matkul: mkSem7.id, sks_diakui: 3 }] })).status, 400);

    // Auto-lock akun pasca periode ke-2 selesai + uji IDOR milik mahasiswa lain
    await call('sec-mhs2', 'PUT', '/mahasiswa/me', { ...profil1, nama: 'Sec M2', npm: '11125003', no_telepon: '081288880003' });
    const mhs2 = (await dbSec.query("SELECT id_mahasiswa FROM mahasiswa WHERE npm = '11125003'")).rows[0];
    const locLain = await storageSec.simpan(Buffer.from('%PDF-1.4\nlain'), 'sec');
    const { rows: [rekLain] } = await dbSec.query("INSERT INTO pengajuan_rekomendasi (id_mahasiswa, id_periode, id_kategori, nama_perusahaan, kepada, alamat_perusahaan, tgl_mulai, tgl_selesai, ipk, semester, status) VALUES ($1, $2, 2, 'PT Milik Lain', 'HRD', 'Depok', $3, $4, 3.6, 5, 'diterbitkan') RETURNING id_pengajuan", [mhs2.id_mahasiswa, p1.id_periode, hari(1), hari(30)]);
    await dbSec.query("INSERT INTO surat (jenis_surat, nomor_surat, id_pengajuan, file_pdf) VALUES ('rekomendasi', 'REK-LAIN', $1, $2)", [rekLain.id_pengajuan, locLain]);
    const { rows: [penLain] } = await dbSec.query("INSERT INTO penerimaan_magang (id_pengajuan, posisi, tgl_mulai, tgl_selesai, file_surat_penerimaan, pilih_konversi, status) VALUES ($1, 'Intern', $2, $3, $4, false, 'selesai') RETURNING id_penerimaan", [rekLain.id_pengajuan, hari(1), hari(30), locLain]);
    await dbSec.query("INSERT INTO dokumen_akhir (id_penerimaan, jenis_dokumen, file_dokumen, nama_asli, status_periksa) VALUES ($1, 'nilai_mitra', $2, 'nilai-lain.pdf', 'disetujui')", [penLain.id_penerimaan, locLain]);

    // mhs1 sudah punya 2 penerimaan 'selesai' -> semua endpoint selain riwayat & arsip milik sendiri wajib 403 AKUN_TERKUNCI
    for (const [mtd, ep, bd] of [
      ['PUT', '/mahasiswa/me', profil1],
      ['GET', '/mahasiswa/dashboard'],
      ['GET', '/mahasiswa/notifikasi'],
      ['POST', '/mahasiswa/riwayat', { nama_perusahaan: 'PT Bypass', tahun: 2025 }],
      ['POST', '/mahasiswa/rekomendasi', rekValid],
      ['POST', '/mahasiswa/konversi', { id_pengajuan: draftBypass.id_pengajuan, posisi: 'X', tgl_mulai: hari(1), tgl_selesai: hari(10) }],
      ['POST', '/mahasiswa/dokumen-magang/logbook'],
    ]) {
      const res = await call('sec-mhs1', mtd, ep, bd);
      assert.deepEqual([res.status, res.data?.kode], [403, 'AKUN_TERKUNCI'], `${mtd} ${ep}`);
    }

    // Read-only riwayat sendiri diizinkan, namun IDOR arsip mahasiswa lain ditolak (404)
    assert.equal((await call('sec-mhs1', 'GET', '/mahasiswa/riwayat-magang')).status, 200);
    assert.equal((await call('sec-mhs1', 'GET', `/mahasiswa/rekomendasi/${rekLain.id_pengajuan}/surat`)).status, 404);
    assert.equal((await call('sec-mhs1', 'GET', `/mahasiswa/riwayat-magang/${penLain.id_penerimaan}/nilai`)).status, 404);
    assert.equal((await call('sec-mhs1', 'GET', `/mahasiswa/penerimaan/${penLain.id_penerimaan}/surat-penerimaan`)).status, 404);
    assert.ok(penB);
  } finally {
    srvSec.close();
  }
});

test('token salah berulang dari satu IP diblokir sementara (429)', async () => {
  const hasil = [];
  for (let i = 0; i < 5; i++) hasil.push((await req('token-ngawur', 'GET', '/saya')).status);
  assert.deepEqual(hasil, [401, 401, 401, 429, 429]);
  assert.ok((await req('token-a', 'GET', '/saya')).status === 429); // IP yang sama ikut terblokir sementara
});
