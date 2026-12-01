import { useOutletContext } from 'react-router-dom';
import { unduhBerkas, useApi } from '../api';
import Badge from '../components/Badge.jsx';
import TautanBerkas from '../components/Berkas.jsx';
import Muat from '../components/Muat.jsx';
import { beritahu } from '../components/Pemberitahuan.jsx';
import { rentang, tanggalAngka } from '../format';
import './mahasiswa.css';

const unduh = (path, nama) => unduhBerkas(path, nama).catch((e) => beritahu({ jenis: 'galat', judul: 'Berkas tidak dapat diunduh', teks: e.message }));

function labelPeriode(item) {
  const parts = [];
  if (item.semester) parts.push(`Semester ${item.semester}`);
  if (item.tahun_akademik) parts.push(item.tahun_akademik);
  return parts.length ? parts.join(' · ') : '–';
}

export default function RiwayatMagang() {
  const { me } = useOutletContext();
  const { data, error } = useApi('/mahasiswa/riwayat-magang');
  const terkunci = Boolean(data?.akun_terkunci ?? me?.akun_terkunci);

  return (
    <div className="halaman">
      <header className="halaman-kepala masuk">
        <div>
          <h1 className="judul">Riwayat Magang Mahasiswa</h1>
          <p className="sub">Arsip informasi periode magang, perusahaan, surat rekomendasi & konversi, serta nilai magang Anda.</p>
        </div>
      </header>

      {terkunci && (
        <p className="banner-peringatan" role="status">
          <strong>Akun terkunci (Mode Baca)</strong>
          Periode magang ke-2 Anda telah berstatus selesai. Seluruh menu lain dinonaktifkan dan Anda hanya dapat mengakses Riwayat Magang Mahasiswa secara read-only.
        </p>
      )}

      {error ? (
        <p className="pesan galat" role="alert">{error.message}</p>
      ) : !data ? (
        <Muat />
      ) : data.daftar.length === 0 && data.riwayat_manual.length === 0 ? (
        <section className="kartu masuk">
          <p className="kosong">Belum ada riwayat pengajuan atau pelaksanaan magang.</p>
        </section>
      ) : (
        <>
          {data.daftar.map((item) => (
            <section key={item.id} className="kartu masuk" style={{ marginBottom: 16 }}>
              <div className="kartu-kepala">
                <div>
                  <h2>{item.nama_perusahaan}</h2>
                  <p className="catatan-kecil" style={{ marginTop: 2 }}>
                    {labelPeriode(item)}
                    {item.nama_periode ? ` (${item.nama_periode})` : ''}
                  </p>
                </div>
                <Badge nilai={item.penerimaan?.status ?? item.status_rekomendasi} />
              </div>

              <dl className="kv-grid" style={{ marginTop: 12 }}>
                <div className="kv"><dt>Periode Magang</dt><dd>{labelPeriode(item)}</dd></div>
                <div className="kv"><dt>Tempat / Perusahaan Magang</dt><dd>{item.nama_perusahaan}</dd></div>
                <div className="kv"><dt>Posisi</dt><dd>{item.posisi ?? '–'}</dd></div>
                <div className="kv"><dt>Rentang Pelaksanaan</dt><dd>{item.tgl_mulai && item.tgl_selesai ? rentang(item.tgl_mulai, item.tgl_selesai) : '–'}</dd></div>
                <div className="kv"><dt>Dosen Pendamping</dt><dd>{item.konversi?.dosen_pendamping ?? '–'}</dd></div>
                <div className="kv"><dt>Total SKS Konversi</dt><dd>{item.konversi ? `${item.konversi.total_sks} SKS` : '–'}</dd></div>
              </dl>

              <h3 className="seksi">Arsip Bukti Surat</h3>
              <ul className="daftar-dok">
                <li>
                  <span>
                    Surat Rekomendasi
                    {item.surat_rekomendasi
                      ? ` · ${item.surat_rekomendasi.nomor_surat} (${tanggalAngka(item.surat_rekomendasi.diterbitkan_pada)})`
                      : ` · ${item.nomor_rekomendasi} (belum terbit)`}
                  </span>
                  {item.surat_rekomendasi ? (
                    <span style={{ display: 'flex', gap: 8 }}>
                      <TautanBerkas className="btn garis kecil" path={`/mahasiswa/rekomendasi/${item.id}/surat`}>Lihat</TautanBerkas>
                      <button type="button" className="btn isi kecil" onClick={() => unduh(`/mahasiswa/rekomendasi/${item.id}/surat`, `Surat Rekomendasi ${item.surat_rekomendasi.nomor_surat.replaceAll('/', '-')}.pdf`)}>Unduh PDF</button>
                    </span>
                  ) : (
                    <Badge nilai={item.status_rekomendasi} />
                  )}
                </li>
                <li>
                  <span>
                    Surat Konversi SKS
                    {item.konversi?.surat_konversi
                      ? ` · ${item.konversi.surat_konversi.nomor_surat} (${tanggalAngka(item.konversi.surat_konversi.diterbitkan_pada)})`
                      : item.penerimaan?.pilih_konversi === false
                        ? ' · Tidak mengambil konversi (Magang Mandiri)'
                        : item.konversi
                          ? ` · ${item.konversi.nomor} (belum terbit)`
                          : ' · Belum diajukan'}
                  </span>
                  {item.konversi?.surat_konversi ? (
                    <span style={{ display: 'flex', gap: 8 }}>
                      <TautanBerkas className="btn garis kecil" path={`/mahasiswa/konversi/${item.konversi.id}/surat`}>Lihat</TautanBerkas>
                      <button type="button" className="btn isi kecil" onClick={() => unduh(`/mahasiswa/konversi/${item.konversi.id}/surat`, `Surat Konversi ${item.konversi.surat_konversi.nomor_surat.replaceAll('/', '-')}.pdf`)}>Unduh PDF</button>
                    </span>
                  ) : (
                    item.konversi && <Badge nilai={item.konversi.status} />
                  )}
                </li>
                {item.penerimaan?.surat_penerimaan && (
                  <li>
                    <span>Surat Penerimaan Perusahaan</span>
                    <TautanBerkas className="btn garis kecil" path={`/mahasiswa/penerimaan/${item.penerimaan.id}/surat-penerimaan`}>Lihat</TautanBerkas>
                  </li>
                )}
              </ul>

              <h3 className="seksi">Nilai Magang</h3>
              {item.nilai_magang ? (
                <ul className="daftar-dok">
                  <li>
                    <span>
                      Nilai Akhir Mitra ({item.nilai_magang.nama_berkas})
                      {item.nilai_magang.diperiksa_pada ? ` · diperiksa ${tanggalAngka(item.nilai_magang.diperiksa_pada)}` : ''}
                    </span>
                    <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Badge nilai={item.nilai_magang.status} />
                      <TautanBerkas className="btn garis kecil" path={`/mahasiswa/riwayat-magang/${item.nilai_magang.id_penerimaan}/nilai`}>Lihat</TautanBerkas>
                      <button type="button" className="btn isi kecil" onClick={() => unduh(`/mahasiswa/riwayat-magang/${item.nilai_magang.id_penerimaan}/nilai`, item.nilai_magang.nama_berkas)}>Unduh PDF</button>
                    </span>
                  </li>
                </ul>
              ) : (
                <p className="kosong">Belum ada berkas nilai magang yang diunggah.</p>
              )}

              {item.konversi?.matkul?.length > 0 && (
                <>
                  <h3 className="seksi">Mata Kuliah Konversi</h3>
                  <div className="tabel-wrap">
                    <table>
                      <thead><tr><th>Kode</th><th>Mata Kuliah</th><th>Semester</th><th>SKS Diakui</th></tr></thead>
                      <tbody>
                        {item.konversi.matkul.map((mk) => (
                          <tr key={mk.kode_mk}>
                            <td>{mk.kode_mk}</td>
                            <td>{mk.nama_mk}</td>
                            <td>{mk.semester ?? item.semester ?? '–'}</td>
                            <td>{mk.sks_diakui} SKS</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          ))}

          {data.riwayat_manual.length > 0 && (
            <section className="kartu masuk">
              <h2>Riwayat Magang Tercatat Lainnya</h2>
              <div className="tabel-wrap" style={{ marginTop: 12 }}>
                <table>
                  <thead><tr><th>Perusahaan</th><th>Tahun</th></tr></thead>
                  <tbody>
                    {data.riwayat_manual.map((r) => (
                      <tr key={r.id}><td>{r.nama_perusahaan}</td><td>{r.tahun}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
