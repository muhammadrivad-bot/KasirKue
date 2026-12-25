/**
 * KasirKu — Google Apps Script Web App (Database Spreadsheet)
 *
 * SETUP:
 * 1) Buka spreadsheet Anda.
 * 2) Extensions > Apps Script
 * 3) Hapus kode default, tempel SELURUH isi file ini ke Code.gs
 * 4) Pastikan SHEET_NAME sesuai tab data barang ("Stock") dan SPREADSHEET_ID sesuai sheet Anda.
 * 5) Klik Save.
 * 6) Deploy > Manage deployments > Edit (atau New deployment)
 *    - Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    - Version: New version (wajib setiap kali kode diubah)
 * 7) Deploy, lalu copy URL .../exec
 * 8) Tes: buka URL .../exec -> harus muncul {"ok":true,"rows":[...],"transactions":[...]}
 *
 * Endpoint ini menyinkronkan:
 * - Tab "Stock"       : stok, harga, terjual per tanggal
 * - Tab "Transaksi"   : riwayat transaksi lengkap (untuk Dashboard di semua device)
 */

const SHEET_NAME = 'Stock'; // nama tab data barang
const TX_SHEET_NAME = 'Transaksi'; // nama tab riwayat transaksi
const SPREADSHEET_ID = '1373xnOyE8Q8_cne2B7LRv06lRCKA_suCQ0Fevfsmx_E'; // fallback

const STOCK_HEADERS = ['Tanggal', 'Nama Item', 'Stok', 'Item Dijual', 'HPP', 'Harga Jual', 'Terjual', 'Catatan'];
const TX_HEADERS = ['No Transaksi', 'Tanggal', 'Item', 'Total', 'Metode', 'Diterima', 'Kembalian', 'Status', 'Catatan', 'Detail JSON'];

function getSpreadsheet_() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) return ss;
  } catch (e) {}
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function getSheet_() {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.getSheets()[0];
  if (!sh) throw new Error('Sheet tidak ditemukan');
  return sh;
}

function getTxSheet_() {
  const ss = getSpreadsheet_();
  let sh = ss.getSheetByName(TX_SHEET_NAME);
  if (!sh) sh = ss.insertSheet(TX_SHEET_NAME);
  return sh;
}

function ensureHeaders_(sh, headers) {
  const lastCol = Math.max(sh.getLastColumn(), headers.length, 1);
  const lastRow = sh.getLastRow();
  if (lastRow === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    return;
  }
  const existing = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  const hasAny = existing.some(v => String(v).trim() !== '');
  if (!hasAny) sh.getRange(1, 1, 1, headers.length).setValues([headers]);
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sheetToObjects_(sh) {
  const values = sh.getDataRange().getValues();
  if (!values || values.length === 0) return { headers: [], rows: [] };
  const headers = values.shift().map(h => String(h).trim());
  const rows = values
    .filter(r => r.some(c => String(c).trim() !== ''))
    .map(r => {
      const obj = {};
      headers.forEach((h, i) => { obj[h || ('col_' + (i + 1))] = r[i]; });
      return obj;
    });
  return { headers, rows };
}

function localDateKey_(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d.getTime())) return s.slice(0, 10);
  return Utilities.formatDate(d, 'Asia/Jakarta', 'yyyy-MM-dd');
}

function parseLegacyItems_(text, priceByName) {
  return String(text || '')
    .split(';')
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const m = part.match(/^(.*?)\s+x\s*(\d+)\s*$/i);
      const name = m ? m[1].trim() : part;
      const qty = m ? Number(m[2]) || 1 : 1;
      const ref = priceByName[name.toLowerCase()] || { price: 0, cost: 0, id: '' };
      return {
        productId: ref.id,
        name,
        qty,
        price: Number(ref.price) || 0,
        cost: Number(ref.cost) || 0,
        subtotal: qty * (Number(ref.price) || 0)
      };
    });
}

function doGet(e) {
  try {
    const sh = getSheet_();
    const stock = sheetToObjects_(sh);

    const priceByName = {};
    stock.rows.forEach(r => {
      const key = String(r['Nama Item'] || '').trim().toLowerCase();
      if (key && !priceByName[key]) {
        priceByName[key] = {
          price: Number(r['Harga Jual']) || 0,
          cost: Number(r['HPP']) || 0,
          id: ''
        };
      }
    });

    const txSh = getTxSheet_();
    const txData = sheetToObjects_(txSh);
    const transactions = txData.rows.map(r => {
      const detail = String(r['Detail JSON'] || '').trim();
      if (detail) {
        try {
          const t = JSON.parse(detail);
          t.id = t.id || String(r['No Transaksi'] || '');
          t.status = t.status || 'done';
          t.dateKey = t.dateKey || localDateKey_(t.date || r['Tanggal']);
          return t;
        } catch (err) {}
      }
      // Fallback untuk baris lama tanpa Detail JSON
      const items = parseLegacyItems_(r['Item'], priceByName);
      const total = Number(r['Total']) || items.reduce((s, i) => s + i.subtotal, 0);
      const received = Number(r['Diterima']) || total;
      return {
        id: String(r['No Transaksi'] || ''),
        date: String(r['Tanggal'] || ''),
        dateKey: localDateKey_(r['Tanggal']),
        items,
        total,
        method: String(r['Metode'] || 'Tunai'),
        received,
        change: Number(r['Kembalian']) || Math.max(0, received - total),
        status: 'done',
        note: String(r['Catatan'] || '')
      };
    }).filter(t => t.id);

    return jsonOutput_({ ok: true, rows: stock.rows, transactions });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(body);
    const sh = getSheet_();

    if (payload.type === 'inventory' && Array.isArray(payload.rows)) {
      ensureHeaders_(sh, STOCK_HEADERS);
      const lastRow = sh.getLastRow();
      const lastCol = Math.max(sh.getLastColumn(), STOCK_HEADERS.length);
      if (lastRow > 1) sh.getRange(2, 1, lastRow - 1, lastCol).clearContent();

      const values = payload.rows.map(r => [
        r.tanggal || '',
        r.nama_item || '',
        Number(r.stok) || 0,
        Number(r.item_dijual) || 0,
        Number(r.hpp) || 0,
        Number(r.harga_jual) || 0,
        Number(r.terjual) || 0,
        r.catatan || ''
      ]);
      if (values.length > 0) sh.getRange(2, 1, values.length, STOCK_HEADERS.length).setValues(values);
      sh.getRange(1, 1, 1, STOCK_HEADERS.length).setValues([STOCK_HEADERS]);
    }

    if (payload.type === 'transaction' && payload.transaction) {
      const tx = getTxSheet_();
      ensureHeaders_(tx, TX_HEADERS);
      const t = payload.transaction;
      const id = String(t.id || '');
      const itemsText = (t.items || []).map(i => `${i.name} x${i.qty}`).join('; ');
      const rowValues = [
        id,
        t.date || '',
        itemsText,
        Number(t.total) || 0,
        t.method || '',
        Number(t.received) || 0,
        Number(t.change) || 0,
        t.status || 'done',
        t.note || '',
        JSON.stringify(t)
      ];

      // Upsert berdasarkan No Transaksi agar tidak dobel saat retry
      const existing = tx.getDataRange().getValues();
      let foundRow = -1;
      for (let i = 1; i < existing.length; i++) {
        if (String(existing[i][0] || '') === id && id) { foundRow = i + 1; break; }
      }
      if (foundRow > 0) {
        tx.getRange(foundRow, 1, 1, TX_HEADERS.length).setValues([rowValues]);
      } else {
        tx.appendRow(rowValues);
      }
      tx.getRange(1, 1, 1, TX_HEADERS.length).setValues([TX_HEADERS]);
    }

    return jsonOutput_({ ok: true });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
