const logger = require('../../lib/logger');

/**
 * Helper bersama untuk fitur-fitur di grup redm/ (semuanya memakai Garuda API).
 * File ini bukan modul (bukan folder), jadi tidak dimuat otomatis oleh loader.
 */

const RETRY_MS = 60 * 1000;

/**
 * Muat data dari Garuda API saat bot start (misal katalog). Kalau gagal, dicoba ulang tiap 1 menit sampai berhasil.
 * Warning hanya ditulis saat penyebab gagalnya berubah, supaya console bot tidak penuh tiap menit.
 * @param {string} label nama data untuk log, misal 'katalog kuda'
 * @param {() => Promise<void>} load
 */
async function loadWithRetry(label, load, lastError = null) {
  try {
    await load();
  } catch (err) {
    if (err.code !== lastError) {
      logger.warn(`Gagal memuat ${label} dari API (${err.code}): ${err.message}. Dicoba ulang tiap 1 menit.`);
    }
    setTimeout(() => loadWithRetry(label, load, err.code), RETRY_MS);
  }
}

module.exports = { loadWithRetry };
