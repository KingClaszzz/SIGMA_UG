// Pengaturan situs yang mudah diganti di satu tempat.

// Link undangan grup WhatsApp yang tampil di Landing Page.
// Cara mengganti: isi VITE_WA_GROUP_URL di client/.env (dan di Environment Variables Vercel, lalu deploy ulang),
// atau ubah nilai bawaan di bawah ini dengan link asli, mis. https://chat.whatsapp.com/AbCdEfGhIjK123
export const WA_GROUP_URL = import.meta.env.VITE_WA_GROUP_URL || 'https://chat.whatsapp.com/GANTI_DENGAN_KODE_UNDANGAN_GRUP';
