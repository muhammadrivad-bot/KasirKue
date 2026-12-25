/**
 * KasirKu — Google Apps Script Web App (Database Spreadsheet)
 *
 * Cara pakai:
 * 1) Buka spreadsheet Anda.
 * 2) Extensions > Apps Script
 * 3) Hapus kode default, tempel seluruh isi file ini.
 * 4) Ubah SHEET_NAME jika nama tab bukan "Sheet1".
 * 5) Deploy > New deployment > Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6) Copy URL Web App (https://script.google.com/macros/s/.../exec)
 * 7) Tempel URL itu di aplikasi KasirKu > Pengaturan & Data > "URL Web App (Apps Script)".
 *
 * Aplikasi akan POST data inventory/transaction ke endpoint ini.
 */

const SHEET_NAME = 'Sheet1'; // ganti sesuai nama tab

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.getSheets()[0];
  return sh;
}

function ensureHeaders_(sh, headers) {
  if (sh.getLastRow() === 0) {
    sh.appendRow(headers);
    return headers;
  }
  const existing = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), headers.length)).getValues()[0];
  const hasAny = existing.some(v => String(v).trim() !== '');
  if (!hasAny) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return existing;
}

function doGet(e) {
  const sh = getSheet_();
  const data = sh.getDataRange().getValues();
  const headers = data.shift() || [];
  const rows = data
    .filter(r => r.some(c => String(c).trim() !== ''))
    .map(r => {
      const obj = {};
      headers.forEach((h, i) => { obj[String(h).trim()] = r[i]; });
      return obj;
    });
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, rows }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(body);
    const sh = getSheet_();

    if (payload.type === 'inventory' && Array.isArray(payload.rows)) {
      const headers = ['Tanggal', 'Nama Item', 'Stok', 'Item Dijual', 'HPP', 'Harga Jual', 'Terjual', 'Catatan'];
      ensureHeaders_(sh, headers);

      // Clear existing data rows (keep header)
      const lastRow = sh.getLastRow();
      if (lastRow > 1) sh.getRange(2, 1, lastRow - 1, headers.length).clearContent();

      const values = payload.rows.map(r => [
        r.tanggal || '',
        r.nama_item || '',
        Number(r.stok) || 0,
        Number(r.item_dijual) || 0,
        Number(r.hpp) || 0,
        Number(r.harga_jual) || 0,
        Number(r.terjual) || 0,
        r.catatan || '',
      ]);
      if (values.length > 0) {
        sh.getRange(2, 1, values.length, headers.length).setValues(values);
      }
    }

    if (payload.type === 'transaction' && payload.transaction) {
      // Log transactions to a separate tab
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      let tx = ss.getSheetByName('Transaksi');
      if (!tx) tx = ss.insertSheet('Transaksi');
      const headers = ['No Transaksi', 'Tanggal', 'Item', 'Total', 'Metode', 'Diterima', 'Kembalian'];
      ensureHeaders_(tx, headers);
      const t = payload.transaction;
      const items = (t.items || []).map(i => `${i.name} x${i.qty}`).join('; ');
      tx.appendRow([t.id || '', t.date || '', items, t.total || 0, t.method || '', t.received || 0, t.change || 0]);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
