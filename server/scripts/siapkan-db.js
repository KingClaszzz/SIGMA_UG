// Menyiapkan Supabase sekali (aman diulang): membuat tabel dari db/schema.sql dan bucket penyimpanan privat.
// Pemakaian: npm run db:siapkan   (butuh server/.env terisi)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { dbDariUrl } from '../db.js';

// Seed daftar mata kuliah Semester 5, 6, dan 7 (Reguler + SARMAG, satu tabel unik per kode_mk).
export const MATA_KULIAH_AWAL = [
  // Semester 5 (3KA01 s/d 3KA33 + 3KA34 SARMAG; MK yang sama dengan Sem 6 disatukan di Sem 6)
  ['AK011211', 'Pemrograman Berbasis Web **', 2, 5],
  ['AK011229', 'Metode Penelitian', 2, 5],
  ['AK011237', 'Jejaring Sosial Dan Konten Kreatif', 2, 5],
  ['AK011305', 'Interaksi Manusia dan Komputer */**', 3, 5],
  ['AK011332', 'Sistem Keamanan dan Teknologi Informasi*', 3, 5],
  ['IT011308', 'Graf dan Analisis Algoritma', 3, 5],
  ['IT011234', 'Konsep Data Mining', 2, 5],
  ['IT011240', 'Pengantar Sain Data **', 2, 5],

  // Semester 6 (3KA01)
  ['AK011204', 'Grafik Komputer dan Pengolahan Citra **', 2, 6],
  ['AK011228', 'Manajemen Layanan Sistem Informasi', 2, 6],
  ['AK011238', 'Pemodelan dan Visualisasi Data **', 2, 6],
  ['AK011302', 'Analisis & Perencanaan Sistem Info. */**', 3, 6],
  ['AK011331', 'Disain dan Manajemen Jaringan Komputer *', 3, 6],
  ['IT000106', 'Praktikum Terapan Teori Graf', 1, 6],
  ['IT000205', 'Terapan Teori Graf', 2, 6],
  ['IT011222', 'Sistem Berbasis Pengetahuan **', 2, 6],
  ['PB011207', 'Penulisan Ilmiah / Kerja Praktek', 2, 6],

  // Semester 7 (4KA01 s/d 4KA34 + 4KA35 SARMAG; AK011228 tetap mengikuti Sem 6)
  ['AK011224', 'Sistem Penunjang Keputusan *', 2, 7],
  ['AK011225', 'Sistem Terdistribusi', 2, 7],
  ['AK011235', 'Sistem Multimedia', 2, 7],
  ['AK011326', 'Testing dan Implementasi Sistem *', 3, 7],
  ['AK011416', 'Pengelolaan Proyek Sistem Informasi', 4, 7],
  ['IT011243', 'Business Intelligence', 2, 7],
  ['IT000108', 'Praktikum Robotika Cerdas', 1, 7],
  ['IT000207', 'Robotika Cerdas', 2, 7],
  ['PB011201', 'Pengantar Bisnis Teknologi Informasi', 2, 7],
  ['PB011206', 'Etika dan Profesionalisme Teknologi Sistem Informasi', 2, 7],
  ['PB011609', 'Skripsi / Evaluasi Komprehensif', 6, 7],
];

export async function seedMataKuliah(db) {
  for (const [kode, nama, sks, semester] of MATA_KULIAH_AWAL) {
    await db.query(
      `INSERT INTO mata_kuliah (kode_mk, nama_mk, sks, semester) VALUES ($1, $2, $3, $4)
       ON CONFLICT (kode_mk) DO UPDATE SET nama_mk = EXCLUDED.nama_mk, sks = EXCLUDED.sks, semester = EXCLUDED.semester`,
      [kode, nama, sks, semester],
    );
  }
  return MATA_KULIAH_AWAL.length;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const { DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_BUCKET = 'sigma-berkas' } = process.env;
  if (!DATABASE_URL || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('Isi dulu server/.env (lihat server/.env.example).');
    process.exit(1);
  }

  const db = dbDariUrl(DATABASE_URL);
  await db.query(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  console.log('Tabel siap.');

  const totalSeed = await seedMataKuliah(db);
  console.log(`Seed ${totalSeed} mata kuliah (Sem 5–7 Reguler & SARMAG) siap.`);

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { error } = await supabase.storage.createBucket(SUPABASE_BUCKET, { public: false, fileSizeLimit: 2 * 1024 * 1024, allowedMimeTypes: ['application/pdf'] });
  if (error && !/already exists/i.test(error.message)) throw error;
  console.log(`Bucket "${SUPABASE_BUCKET}" siap.`);
  process.exit(0);
}
