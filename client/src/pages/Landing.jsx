// HALAMAN PUBLIK (tanpa login). Dasar visual dari Figma "Landing Page", disesuaikan untuk web:
// ukuran fluid, header menempel, hero beranimasi, dan beberapa seksi tambahan.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { icon, logo } from '../assets';
import Maskot from '../components/Maskot.jsx';
import { Partikel } from './MaskotHero.jsx';
import { useApi } from '../api';
import { WA_GROUP_URL } from '../konfigurasi';
import { labelBulan, rentang, rentangOpsional, sisaHari, tanggalPanjang } from '../format';
import './landing.css';

const kartuPeriode = {
  pengajuan: {
    judul: 'Periode Pengajuan Surat Permohonan Magang',
    isi: 'Mahasiswa dapat mengajukan surat permohonan magang kepada Program Studi sesuai dengan ketentuan yang berlaku.',
    warna: 'ungu',
  },
  konversi: {
    judul: 'Periode Pengajuan Konversi Mata Kuliah Magang',
    isi: 'Mahasiswa yang telah diterima magang dapat mengajukan konversi SKS.',
    warna: 'kuning',
  },
};

const statusPeriode = {
  dibuka: ['Sedang dibuka', 'dibuka', 'dot-green'],
  akan_dibuka: ['Akan dibuka', 'akan', 'dot-grey'],
  ditutup: ['Ditutup', 'akan', 'dot-grey'],
};

const langkah = [
  ['step-doc', 'Ajukan Surat Rekomendasi', 'Isi formulir online dan pilih perusahaan tujuan.'],
  ['step-verified', 'Validasi Kelayakan', 'Persyaratan akademik diperiksa oleh pengelola.'],
  ['step-send-1', 'Surat Terbit Otomatis', 'Unduh surat rekomendasi langsung dari akunmu.'],
  ['step-send-2', 'Surat Perusahaan', 'Kirim surat penerimaan dan silabus perusahaan.'],
  ['step-reg', 'Konversi SKS', 'Pantau hasil konversi dan unduh surat final.'],
];

const navigasi = [
  ['periode', 'Periode Magang'], ['tahapan', 'Tahapan'],
  ['syarat', 'Syarat'], ['tanya', 'Tanya Jawab'],
];

// Syarat mengikuti BR-02 dan BR-03 pada SRS.
const syarat = (tahunAkademik) => [
  'Mahasiswa aktif semester 5 atau lebih',
  tahunAkademik ? `Aktif di semester ${tahunAkademik}` : 'Aktif pada semester berjalan',
  'Tidak memiliki nilai E',
  'IPK minimal 3.00',
  'Tidak pernah cuti kuliah',
  'Maksimal telah mengikuti magang 2 kali',
];

const tanya = [
  ['Siapa yang boleh mengajukan surat rekomendasi?', 'Mahasiswa Sistem Informasi yang aktif di semester berjalan, minimal semester 5, IPK minimal 3.00, tidak memiliki nilai E, dan tidak pernah cuti. Admin Prodi memeriksa kelengkapannya.'],
  ['Berapa kali saya boleh magang?', 'Maksimal dua kali, termasuk magang mandiri. Pengajuan ketiga akan ditolak saat validasi.'],
  ['Bagaimana mendapatkan surat rekomendasi?', 'Ajukan lewat SIGMA UG selama periode dibuka. Setelah Admin Prodi menyetujui, surat PDF terbit otomatis dan bisa Anda unduh dari akun.'],
  ['Apa itu konversi SKS?', 'Pengakuan kegiatan magang sebagai mata kuliah. Setelah diterima perusahaan, unggah surat penerimaan dan silabus, lalu Admin Prodi menentukan mata kuliah dan SKS yang diakui.'],
  ['Surat konversi perlu ditandatangani?', 'Ya. Surat konversi diunduh dalam bentuk PDF, dicetak, lalu ditandatangani basah di luar sistem.'],
];

// shortcut: daftar umum dari desain Figma, dipakai bila API periode belum terhubung/gagal. Data asli dari tabel kategori_perusahaan.
const MITRA_UMUM = ['Kementerian / Instansi Pemerintah', 'BUMN', 'Program MAGENTA', 'Perusahaan Terbuka (Tbk.)'];

const kontak = { alamat: 'Kampus Depok, Universitas Gunadarma', telepon: '0821-2745-3186', email: 'esurket@gunadarma.ac.id' };

// Logo WhatsApp (Simple Icons, domain publik) agar tidak perlu berkas gambar tambahan; warnanya mengikuti `color`.
function IkonWA({ ukuran = 22 }) {
  return (
    <svg className="ikon-wa" viewBox="0 0 24 24" width={ukuran} height={ukuran} fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  );
}

function Merek({ kecil }) {
  return (
    <Link to="/" className={`merek${kecil ? ' kecil' : ''}`}>
      <img src={logo} alt="" width="48" height="48" />
      <span>
        <span className="merek-nama">SIGMA</span>
        <span className="merek-sub">Universitas Gunadarma</span>
      </span>
    </Link>
  );
}

function KartuPeriode({ j }) {
  const k = kartuPeriode[j.jenis];
  const [label, kelas, dot] = statusPeriode[j.status];
  const sisa = j.status === 'dibuka' ? sisaHari(j.tutup) : null;
  return (
    <article className={`kartu-periode ${k.warna}${j.status === 'dibuka' ? ' periode-aktif' : ''}`} data-amati>
      <div className="kartu-atas">
        <span className="pil-bulan">{labelBulan(j.buka, j.tutup)}</span>
        {sisa !== null && <span className="sisa">{sisa} hari lagi</span>}
      </div>
      <h3>{k.judul}</h3>
      <p>{k.isi}</p>
      <div className="kartu-kaki">
        <img src={icon('calendar')} alt="" width="22" height="22" />
        <span>{rentang(j.buka, j.tutup)}</span>
        <span className={`status ${kelas}`}>
          <img src={icon(dot)} alt="" width="22" height="22" />
          {label}
        </span>
      </div>
    </article>
  );
}

// Ilustrasi hero: maskot beranimasi dikelilingi cincin partikel interaktif (tanpa teks atau data apa pun).
function VisualHero() {
  return (
    <div className="visual">
      <Partikel />
      <span className="orb-kecil" aria-hidden="true" />
      <span className="cincin" aria-hidden="true" />
      <span className="kilau k1" aria-hidden="true">✦</span>
      <span className="kilau k2" aria-hidden="true">✦</span>
      <span className="kilau k3" aria-hidden="true">✦</span>
      <Maskot pose="jas" className="maskot-hero" />
    </div>
  );
}

export default function Landing() {
  const { data: periode, error: galatPeriode } = useApi('/publik/periode');
  const [menempel, setMenempel] = useState(false);
  const [bagianAktif, setBagianAktif] = useState(null);
  const halaman = useRef(null);
  const pengajuanDibuka = periode?.jadwal?.some((j) => j.jenis === 'pengajuan' && j.status === 'dibuka');

  useEffect(() => {
    const root = halaman.current;
    const bagian = navigasi.map(([id]) => document.getElementById(id));
    const header = root.querySelector('.lp-header');
    const orb = root.querySelector('.orb-kecil');
    let frame = 0;
    function perbarui() {
      frame = 0;
      setMenempel(window.scrollY > 8);
      const batas = header.offsetHeight + Math.min(window.innerHeight * 0.18, 140);
      const aktif = bagian.find((el) => {
        const posisi = el.getBoundingClientRect();
        return posisi.top <= batas && posisi.bottom > batas;
      });
      setBagianAktif(aktif?.id ?? null);
      orb.style.setProperty('--geser', `${Math.max(0, Math.min(16, window.scrollY * 0.035))}px`);
    }
    const gulir = () => { if (!frame) frame = requestAnimationFrame(perbarui); };
    gulir();
    window.addEventListener('scroll', gulir, { passive: true });
    window.addEventListener('resize', gulir);
    const ukuran = new ResizeObserver(gulir);
    ukuran.observe(root);
    return () => {
      window.removeEventListener('scroll', gulir);
      window.removeEventListener('resize', gulir);
      ukuran.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  // Elemen .reveal muncul halus saat masuk layar; tanpa IntersectionObserver langsung tampil.
  useEffect(() => {
    const el = halaman.current.querySelectorAll(':is(.reveal, [data-amati]):not(.tampil)');
    if (!('IntersectionObserver' in window)) return el.forEach((e) => e.classList.add('tampil'));
    const io = new IntersectionObserver((hasil) => hasil.forEach((h) => {
      if (h.isIntersecting) { h.target.classList.add('tampil'); io.unobserve(h.target); }
    }), { threshold: 0.15 });
    el.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [periode]);

  return (
    <div className="lp" ref={halaman}>
      <header className={`lp-header${menempel ? ' menempel' : ''}`}>
        <div className="wrap lp-header-isi">
          <Merek />
          <nav aria-label="Navigasi utama">
            {navigasi.map(([id, label]) => (
              <a key={id} href={`#${id}`} aria-current={bagianAktif === id ? 'location' : undefined}>{label}</a>
            ))}
          </nav>
          <Link to="/masuk" className="btn-masuk">Masuk</Link>
        </div>
      </header>

      <section className="hero">
        <div className="wrap hero-isi">
          <div className="hero-teks">
            <h1 className="masuk" style={{ '--urut': 1 }}>Program<br />Magang Akademik</h1>
            <p className="hero-lead masuk" style={{ '--urut': 2 }}>
              SIGMA UG menginformasikan syarat mahasiswa, periode pengajuan surat permohonan magang, konfirmasi penerimaan, hingga konversi mata kuliah magang bagi seluruh mahasiswa Prodi Sistem Informasi.
            </p>
            <div className="hero-aksi masuk" style={{ '--urut': 3 }}>
              {pengajuanDibuka ? <>
                <Link to="/masuk" className="btn-utama">Ajukan Surat Rekomendasi <img src={icon('arrow-right')} alt="" width="22" height="22" /></Link>
                <a href="#periode" className="btn-garis"><img src={icon('calendar-lg')} alt="" width="22" height="22" /> Lihat Periode Magang</a>
              </> : <>
                <a href="#periode" className="btn-utama">Lihat Periode Magang <img src={icon('arrow-right')} alt="" width="22" height="22" /></a>
                <Link to="/masuk" className="btn-garis">Masuk Mahasiswa</Link>
              </>}
              <a href={WA_GROUP_URL} target="_blank" rel="noopener noreferrer" className="btn-garis btn-wa">
                <IkonWA />
                Gabung Grup WhatsApp
              </a>
            </div>
            <ul className="hero-poin masuk" style={{ '--urut': 4 }}>
              <li>Satu pintu</li>
              <li>Surat terbit otomatis</li>
              <li>Status bisa dipantau</li>
            </ul>
          </div>
          <VisualHero />
        </div>
      </section>



      <section id="periode" className="pengumuman">
        <div className="wrap">
          <h2 className="reveal"><img src={icon('announcement')} alt="" width="44" height="44" />Pengumuman Periode Magang</h2>
          <div className="kartu-grid">
            {periode?.tersedia && periode.jadwal.map((j) => <KartuPeriode key={j.jenis} j={j} />)}
            {(galatPeriode || (periode && !periode.tersedia)) && (
              <div className="belum-periode" role="status">
                <span className="belum-ikon" aria-hidden="true">!</span>
                <div>
                  <strong>Belum ada pengumuman periode magang</strong>
                  <p>
                    {galatPeriode
                      ? 'Informasi periode belum dapat dimuat saat ini. Silakan muat ulang halaman beberapa saat lagi.'
                      : 'Program Studi belum mengumumkan jadwal pengajuan surat rekomendasi dan konversi SKS. Pengumuman akan tampil di sini begitu periode dibuka, jadi silakan cek kembali secara berkala.'}
                  </p>
                </div>
              </div>
            )}
          </div>
          {periode?.tersedia && (periode.tgl_pengumuman || periode.tgl_mulai_pelaksanaan || periode.tgl_selesai_pelaksanaan || periode.batas_laporan) && (
            <div className="jadwal-rinci">
              {periode.tgl_pengumuman && (
                <div>
                  <small>Pengumuman / Konfirmasi</small>
                  <strong>{tanggalPanjang(periode.tgl_pengumuman)}</strong>
                </div>
              )}
              {(periode.tgl_mulai_pelaksanaan || periode.tgl_selesai_pelaksanaan) && (
                <div>
                  <small>Pelaksanaan Magang</small>
                  <strong>{rentangOpsional(periode.tgl_mulai_pelaksanaan, periode.tgl_selesai_pelaksanaan)}</strong>
                </div>
              )}
              {periode.batas_laporan && (
                <div>
                  <small>Pengumpulan Laporan &amp; Sertifikat</small>
                  <strong>
                    {periode.tgl_buka_dokumen ? rentang(periode.tgl_buka_dokumen, periode.batas_laporan) : `Maks. ${tanggalPanjang(periode.batas_laporan)}`}
                  </strong>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section id="tahapan" className="tahapan wrap">
        <h2 className="reveal">Tahapan Program Magang</h2>
        <p className="tahapan-sub reveal">Lima langkah dari pengajuan surat sampai surat konversi di tangan Anda.</p>
        <ol className="langkah" data-amati>
          {langkah.map(([ikon, judul, isi], i) => (
            <li key={judul} style={{ '--urut': i }}>
              <span className="lingkar"><img src={icon(ikon)} alt="" width="34" height="34" /></span>
              <span className="nomor">{String(i + 1).padStart(2, '0')}</span>
              <h3>{judul}</h3>
              <p>{isi}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="syarat" className="syarat">
        <div className="wrap syarat-grid">
          <div className="kartu-syarat reveal">
            <p className="label">SYARAT MAHASISWA</p>
            <h3>Yang diperlukan untuk mengikuti magang</h3>
            <ul className="daftar-syarat">
              {syarat(periode?.tahun_akademik).map((s) => <li key={s}><img src={icon('check')} alt="" width="30" height="30" />{s}</li>)}
            </ul>
          </div>
          <div className="kartu-syarat reveal" style={{ '--urut': 1 }}>
            <p className="label">MITRA MAGANG</p>
            <h3>Jenis perusahaan penerima magang</h3>
            <ul className="daftar-mitra">
              {(periode?.kategori_diizinkan?.length ? periode.kategori_diizinkan : MITRA_UMUM).map((m) => <li key={m}><img src={icon('enterprise')} alt="" width="26" height="26" />{m}</li>)}
            </ul>
          </div>
        </div>
      </section>

      <section id="tanya" className="tanya wrap">
        <h2 className="reveal">Pertanyaan yang sering diajukan</h2>
        <div className="tanya-daftar reveal">
          {tanya.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="ajakan wrap reveal">
        <Maskot pose="laptop" className="maskot-cta" />
        <div>
          <h2>Siap mengajukan surat rekomendasi?</h2>
          <p>Masuk ke SIGMA UG, lengkapi data diri, dan ajukan dalam beberapa menit.</p>
        </div>
        <Link to="/masuk" className="btn-kuning-besar">Masuk Mahasiswa</Link>
      </section>

      <footer className="lp-footer">
        <div className="wrap footer-isi">
          <Merek kecil />
          <div className="footer-desk">
            <p>Sistem Informasi Gerbang Magang Akademik</p>
            <p>Program Studi Sistem Informasi</p>
          </div>
          <div className="footer-kol">
            <p className="footer-judul">TAUTAN</p>
            <a href="#periode">Periode Magang</a>
            <a href="#tahapan">Tahapan</a>
            <a href="#syarat">Syarat &amp; Ketentuan</a>
            <Link to="/masuk">Masuk Mahasiswa</Link>
          </div>
          <div className="footer-kol kontak">
            <p className="footer-judul">KONTAK LAYANAN MAGANG</p>
            <p><img src={icon('location')} alt="" width="20" height="20" />{kontak.alamat}</p>
            <p><img src={icon('phone')} alt="" width="16" height="16" />{kontak.telepon}</p>
            <p><img src={icon('mail')} alt="" width="19" height="19" />{kontak.email}</p>
            <a href={WA_GROUP_URL} target="_blank" rel="noopener noreferrer" className="tautan-wa"><IkonWA ukuran={18} />Grup WhatsApp Magang</a>
          </div>
        </div>
        <p className="hak-cipta">© 2026 Program Studi Sistem Informasi · Fakultas Ilmu Komputer dan Teknologi Informasi · Universitas Gunadarma</p>
      </footer>
    </div>
  );
}
