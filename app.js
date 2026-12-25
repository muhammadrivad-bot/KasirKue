/**
 * KasirKu — POS & Inventori
 * Single-file front-end app (no build step).
 * Data is stored in localStorage and can be synced with Google Sheets (pull via published CSV, push via Apps Script webhook).
 */

/* ===========================
   CONSTANTS & UTILITIES
=========================== */
const DB_KEY = 'kasirku_db_v1';
const SETTINGS_KEY = 'kasirku_settings_v1';
const HELD_KEY = 'kasirku_held_v1';

const fmtIDR = (n) => {
  const num = Number(n) || 0;
  return 'Rp ' + num.toLocaleString('id-ID');
};
const fmtNum = (n) => (Number(n) || 0).toLocaleString('id-ID');
const todayISO = () => {
  const d = new Date();
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 10);
};
const nowISO = () => new Date().toISOString();
const uid = (p = 'id') => p + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
const txId = () => {
  const d = new Date();
  const pad = (x) => String(x).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `TRX-${stamp}-${rand}`;
};
const escapeHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const parseNumber = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  // handle "Rp 10.000", "10,000", "10.000,50"
  let s = String(v).trim();
  s = s.replace(/[^0-9,.\-]/g, '');
  if (s === '' || s === '-' || s === '.' || s === ',') return 0;
  // If has both . and , assume Indonesian format: 1.234,56
  if (s.indexOf('.') > -1 && s.indexOf(',') > -1) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.indexOf(',') > -1 && s.indexOf('.') === -1) {
    // could be decimal comma or thousand comma; treat as decimal if single comma with <=2 decimals
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) s = s.replace(',', '.');
    else s = s.replace(/,/g, '');
  } else {
    // only dots: could be thousand separators (1.000.000) or decimal (10.5)
    const parts = s.split('.');
    if (parts.length > 2) s = s.replace(/\./g, '');
    else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3) {
      // ambiguous like 1.000 -> treat as thousand separator in ID context
      s = s.replace(/\./g, '');
    }
    // else keep dot as decimal
  }
  const n = Number(s);
  return isFinite(n) ? n : 0;
};

const fmtDateID = (isoOrDate) => {
  if (!isoOrDate) return '-';
  const d = (isoOrDate instanceof Date) ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return String(isoOrDate);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
};
const fmtDateTimeID = (isoOrDate) => {
  if (!isoOrDate) return '-';
  const d = (isoOrDate instanceof Date) ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return String(isoOrDate);
  return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const fmtTimeID = (isoOrDate) => {
  const d = (isoOrDate instanceof Date) ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
};
const monthKey = (d) => {
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}`;
};
const weekKey = (d) => {
  // ISO-ish week label based on Monday start
  const dt = new Date(d);
  const day = (dt.getDay() + 6) % 7; // Mon=0
  const monday = new Date(dt); monday.setDate(dt.getDate() - day); monday.setHours(0,0,0,0);
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
  return { key: monday.toISOString().slice(0,10), label: `${monday.getDate()} ${monday.toLocaleDateString('id-ID',{month:'short'})}`, range: `${fmtDateID(monday)} - ${fmtDateID(sunday)}` };
};
const relativeDayLabel = (isoDate) => {
  const t = todayISO();
  if (isoDate === t) return 'Hari ini';
  const d = new Date(t); d.setDate(d.getDate() - 1);
  const y = d.toISOString().slice(0,10);
  if (isoDate === y) return 'Kemarin';
  return fmtDateID(isoDate);
};
const debounce = (fn, ms=250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const clone = (obj) => JSON.parse(JSON.stringify(obj));

function toast(msg, type = 'info') {
  const wrap = document.getElementById('toastWrap');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.remove(); }, 3000);
}

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

function csvEscape(v) {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/* ===========================
   STORAGE & DEFAULT DATA
=========================== */
function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    console.warn('loadJSON error', key, e);
    return fallback;
  }
}
function saveJSON(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function getDefaultSettings() {
  return {
    storeName: 'Toko Saya',
    storeAddress: '',
    lowStockThreshold: 5,
    // Default to the user's provided Google Sheet (export CSV endpoint)
    sheetCsvUrl: 'https://docs.google.com/spreadsheets/d/1373xnOyE8Q8_cne2B7LRv06lRCKA_suCQ0Fevfsmx_E/export?format=csv&gid=0',
    sheetWebhookUrl: '',
  };
}

function seedInventory() {
  // Demo data with recent dates so dashboard looks alive
  const t = todayISO();
  const d1 = new Date(t); d1.setDate(d1.getDate() - 1); const y = d1.toISOString().slice(0,10);
  const d2 = new Date(t); d2.setDate(d2.getDate() - 2); const d2s = d2.toISOString().slice(0,10);
  return [
    { id: uid('p'), date: t,  name: 'Kopi Susu Gula Aren', sku: 'KSGA', stock: 24, forSale: 24, cost: 12000, price: 18000, note: 'Best seller', sold: 18, createdAt: nowISO() },
    { id: uid('p'), date: t,  name: 'Americano',            sku: 'AMR',  stock: 30, forSale: 30, cost: 8000,  price: 15000, note: '', sold: 12, createdAt: nowISO() },
    { id: uid('p'), date: t,  name: 'Cappuccino',           sku: 'CAP',  stock: 18, forSale: 18, cost: 11000, price: 20000, note: '', sold: 9, createdAt: nowISO() },
    { id: uid('p'), date: t,  name: 'Matcha Latte',         sku: 'MTC',  stock: 15, forSale: 15, cost: 14000, price: 24000, note: '', sold: 7, createdAt: nowISO() },
    { id: uid('p'), date: t,  name: 'Cokelat Hazelnut',     sku: 'CHZ',  stock: 12, forSale: 12, cost: 15000, price: 25000, note: '', sold: 6, createdAt: nowISO() },
    { id: uid('p'), date: t,  name: 'Teh Leci',             sku: 'TLC',  stock: 20, forSale: 20, cost: 7000,  price: 14000, note: '', sold: 10, createdAt: nowISO() },
    { id: uid('p'), date: t,  name: 'Roti Cokelat',         sku: 'RTC',  stock: 8,  forSale: 8,  cost: 7000,  price: 12000, note: 'Stok pagi', sold: 11, createdAt: nowISO() },
    { id: uid('p'), date: t,  name: 'Croissant Butter',     sku: 'CRS',  stock: 4,  forSale: 4,  cost: 12000, price: 22000, note: 'Hampir habis', sold: 8, createdAt: nowISO() },
    { id: uid('p'), date: y,  name: 'Kentang Goreng',       sku: 'KNT',  stock: 16, forSale: 16, cost: 9000,  price: 18000, note: '', sold: 5, createdAt: nowISO() },
    { id: uid('p'), date: d2s,name: 'Air Mineral 600ml',    sku: 'AMN',  stock: 40, forSale: 40, cost: 3000,  price: 6000,  note: '', sold: 14, createdAt: nowISO() },
  ];
}

function seedTransactions(inventory) {
  // Build a few realistic transactions across recent days so charts/summary have data
  const t = todayISO();
  const d1 = new Date(); d1.setDate(d1.getDate() - 1);
  const d2 = new Date(); d2.setDate(d2.getDate() - 2);
  const d3 = new Date(); d3.setDate(d3.getDate() - 4);
  const d4 = new Date(); d4.setDate(d4.getDate() - 6);

  const p = (name) => inventory.find(x => x.name === name);
  const mk = (dateObj, itemsNamesQty, method, cashGiven=null) => {
    const items = itemsNamesQty.map(([name, qty]) => {
      const prod = p(name);
      const price = prod ? prod.price : 0;
      const cost = prod ? prod.cost : 0;
      return { productId: prod ? prod.id : null, name, qty, price, cost, subtotal: price * qty };
    });
    const total = items.reduce((s,i) => s + i.subtotal, 0);
    const received = method === 'Tunai' ? (cashGiven != null ? cashGiven : total) : total;
    return {
      id: txId(),
      date: dateObj.toISOString(),
      dateKey: dateObj.toISOString().slice(0,10),
      items,
      total,
      method,
      received,
      change: method === 'Tunai' ? Math.max(0, received - total) : 0,
      status: 'done',
      note: '',
    };
  };

  const todayMorning = new Date(t + 'T09:15:00');
  const todayNoon = new Date(t + 'T12:40:00');
  const todayAfternoon = new Date(t + 'T16:05:00');

  return [
    mk(todayMorning, [['Kopi Susu Gula Aren', 2], ['Roti Cokelat', 1]], 'QRIS'),
    mk(todayNoon, [['Americano', 1], ['Croissant Butter', 1], ['Air Mineral 600ml', 1]], 'Tunai', 50000),
    mk(todayAfternoon, [['Matcha Latte', 2], ['Kentang Goreng', 1]], 'Transfer Bank'),
    mk(new Date(d1.getFullYear(), d1.getMonth(), d1.getDate(), 14, 20, 0), [['Cokelat Hazelnut', 2], ['Roti Cokelat', 2]], 'Tunai', 100000),
    mk(new Date(d2.getFullYear(), d2.getMonth(), d2.getDate(), 11, 10, 0), [['Kopi Susu Gula Aren', 3], ['Teh Leci', 2]], 'QRIS'),
    mk(new Date(d3.getFullYear(), d3.getMonth(), d3.getDate(), 13, 45, 0), [['Americano', 2], ['Kentang Goreng', 2]], 'Tunai', 80000),
    mk(new Date(d4.getFullYear(), d4.getMonth(), d4.getDate(), 10, 30, 0), [['Cappuccino', 2], ['Croissant Butter', 2]], 'Transfer Bank'),
  ];
}

function loadDB() {
  const db = loadJSON(DB_KEY, null);
  if (db && Array.isArray(db.inventory) && Array.isArray(db.transactions)) return db;
  // Fresh install: start empty (no demo data). User can import from Sheet or use Reset Demo.
  const fresh = { inventory: [], transactions: [] };
  saveJSON(DB_KEY, fresh);
  return fresh;
}

function saveDB() { saveJSON(DB_KEY, DB); }

function loadSettings() {
  const s = loadJSON(SETTINGS_KEY, null);
  if (s && typeof s === 'object') {
    const merged = { ...getDefaultSettings(), ...s };
    // If user hasn't set a sheet URL but default exists, keep default (don't overwrite user choice)
    if (!merged.sheetCsvUrl) merged.sheetCsvUrl = getDefaultSettings().sheetCsvUrl;
    return merged;
  }
  const def = getDefaultSettings();
  saveJSON(SETTINGS_KEY, def);
  return def;
}
function saveSettings() { saveJSON(SETTINGS_KEY, SETTINGS); }

function loadHeld() {
  const h = loadJSON(HELD_KEY, null);
  return Array.isArray(h) ? h : [];
}
function saveHeld() { saveJSON(HELD_KEY, HELD); }

/* ===========================
   APP STATE
=========================== */
let DB = loadDB();
let SETTINGS = loadSettings();
let HELD = loadHeld();

let cart = []; // { productId, name, price, cost, qty, stockMax }
let activePayMethod = 'Tunai';
let salesChart = null;
let topProductsChart = null;
let paymentChart = null;
let editingInventoryId = null;

/* ===========================
   DOM HELPERS
=========================== */
const $ = (id) => document.getElementById(id);
const $$ = (sel, ctx=document) => Array.from(ctx.querySelectorAll(sel));

/* ===========================
   INITIALISATION
=========================== */
document.addEventListener('DOMContentLoaded', () => {
  bindNavigation();
  bindTopbar();
  bindPOS();
  bindInventory();
  bindTransactions();
  bindSettings();
  bindModals();
  applySettingsToUI();
  setDefaultDates();
  refreshAll();
  // default chart range
  setSalesRange('weekly');
});

function setDefaultDates() {
  const t = todayISO();
  if ($('invDate')) $('invDate').value = t;
}

function refreshAll() {
  renderDashboard();
  renderProductGrid();
  renderCart();
  renderInventoryTable();
  renderTransactionsTable();
  renderHeldBadge();
  updateHeaderDate();
}

function updateHeaderDate() {
  const d = new Date();
  const formatted = d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('headerDate').textContent = formatted;
  $('sidebarDate').textContent = formatted;
  $('footerYear').textContent = d.getFullYear();
}

/* ===========================
   NAVIGATION
=========================== */
const PAGE_META = {
  dashboard:    { title: 'Dashboard',        eyebrow: 'Ringkasan bisnis' },
  pos:          { title: 'Kasir / POS',      eyebrow: 'Point of Sale' },
  inventory:    { title: 'Input Barang',     eyebrow: 'Stok & harga per tanggal' },
  transactions: { title: 'Riwayat Transaksi', eyebrow: 'Transaksi selesai' },
  settings:     { title: 'Pengaturan & Data', eyebrow: 'Konfigurasi toko & integrasi' },
};

function bindNavigation() {
  $$('.nav-item[data-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      const page = btn.dataset.page;
      navigateTo(page);
      closeSidebar();
    });
  });

  // mobile sidebar
  const overlay = document.createElement('div');
  overlay.className = 'sidebar-overlay';
  overlay.id = 'sidebarOverlay';
  overlay.addEventListener('click', closeSidebar);
  document.body.appendChild(overlay);

  $('mobileMenuBtn').addEventListener('click', () => {
    const sb = document.querySelector('.sidebar');
    const isOpen = sb.classList.toggle('open');
    overlay.classList.toggle('show', isOpen);
  });
}

function openSidebar() {
  document.querySelector('.sidebar').classList.add('open');
  $('sidebarOverlay').classList.add('show');
}
function closeSidebar() {
  document.querySelector('.sidebar').classList.remove('open');
  const ov = $('sidebarOverlay');
  if (ov) ov.classList.remove('show');
}

function navigateTo(page) {
  $$('.nav-item[data-page]').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === `page-${page}`));
  const meta = PAGE_META[page] || { title: page, eyebrow: '' };
  $('pageTitle').textContent = meta.title;
  $('pageEyebrow').textContent = meta.eyebrow;
  // refresh page-specific content
  if (page === 'dashboard') renderDashboard();
  if (page === 'pos') { renderProductGrid(); renderCart(); }
  if (page === 'inventory') renderInventoryTable();
  if (page === 'transactions') renderTransactionsTable();
  if (page === 'settings') syncSettingsForm();
  // scroll content to top
  document.querySelector('.content').scrollTop = 0;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function bindTopbar() {
  $('quickPosBtn').addEventListener('click', () => navigateTo('pos'));
}

/* ===========================
   DASHBOARD
=========================== */
function getTodayTransactions() {
  const t = todayISO();
  return DB.transactions.filter(tx => tx.status === 'done' && (tx.dateKey === t || (tx.date && tx.date.slice(0,10) === t)));
}

function renderDashboard() {
  const todayTx = getTodayTransactions();
  const omzet = todayTx.reduce((s, tx) => s + (Number(tx.total) || 0), 0);
  const txCount = todayTx.length;
  const avg = txCount ? omzet / txCount : 0;
  const sold = todayTx.reduce((s, tx) => s + tx.items.reduce((a,i) => a + (Number(i.qty)||0), 0), 0);
  const cogs = todayTx.reduce((s, tx) => s + tx.items.reduce((a,i) => a + ((Number(i.cost)||0) * (Number(i.qty)||0)), 0), 0);
  const profit = omzet - cogs;
  const margin = omzet > 0 ? (profit / omzet) * 100 : 0;

  $('kpiOmzet').textContent = fmtIDR(omzet);
  $('kpiTx').textContent = fmtNum(txCount);
  $('kpiAvg').textContent = fmtIDR(Math.round(avg));
  $('kpiSold').textContent = fmtNum(sold);
  $('kpiProfit').textContent = fmtIDR(profit);
  $('kpiMargin').textContent = (margin ? margin.toFixed(1) : '0') + '%';

  // comparison note vs yesterday
  const y = new Date(); y.setDate(y.getDate() - 1); const yKey = y.toISOString().slice(0,10);
  const yTx = DB.transactions.filter(tx => tx.status === 'done' && (tx.dateKey === yKey || (tx.date && tx.date.slice(0,10) === yKey)));
  const yOmzet = yTx.reduce((s,tx)=>s+(Number(tx.total)||0),0);
  $('kpiOmzetNote').innerHTML = buildDeltaNote(omzet, yOmzet, 'vs kemarin');
  $('kpiTxNote').innerHTML = buildDeltaNote(txCount, yTx.length, 'vs kemarin');

  renderLowStock();
  renderPaymentSummary(todayTx);
  renderTopProducts();
  renderSalesChart(currentSalesRange);
}

function buildDeltaNote(current, prev, label) {
  if (!prev && !current) return `<span class="muted">Belum ada data ${label}</span>`;
  if (!prev) return `<span class="up">▲ Baru</span> <span class="muted">${label}</span>`;
  const diff = ((current - prev) / prev) * 100;
  if (Math.abs(diff) < 0.5) return `<span class="muted">Stabil ${label}</span>`;
  const cls = diff > 0 ? 'up' : 'down';
  const arrow = diff > 0 ? '▲' : '▼';
  return `<span class="${cls}">${arrow} ${Math.abs(diff).toFixed(1)}%</span> <span class="muted">${label}</span>`;
}

function renderLowStock() {
  const threshold = Number(SETTINGS.lowStockThreshold ?? 5);
  const items = DB.inventory
    .map(p => ({ ...p, stock: Number(p.stock)||0 }))
    .filter(p => p.stock <= threshold)
    .sort((a,b) => a.stock - b.stock)
    .slice(0, 8);

  $('lowStockCount').textContent = String(items.length);
  const wrap = $('lowStockList');
  if (items.length === 0) {
    wrap.innerHTML = `<div class="empty-state"><div class="empty-icon">✅</div><p>Semua stok aman.<br><span class="muted">Tidak ada produk di bawah batas stok.</span></p></div>`;
    return;
  }
  wrap.innerHTML = items.map(p => {
    const pillClass = p.stock <= 0 ? 'stock-pill-out' : 'stock-pill-low';
    const pillText = p.stock <= 0 ? 'Habis' : `Sisa ${fmtNum(p.stock)}`;
    return `
      <div class="low-stock-item">
        <div style="min-width:0;">
          <p class="low-stock-name">${escapeHtml(p.name)}</p>
          <p class="low-stock-meta">Stok awal: ${fmtNum(p.forSale || p.stock)} · ${fmtDateID(p.date)}</p>
        </div>
        <span class="stock-pill ${pillClass}">${pillText}</span>
      </div>`;
  }).join('');
}

function renderPaymentSummary(todayTx) {
  const methods = ['Tunai', 'Transfer Bank', 'QRIS'];
  const colors = { 'Tunai': '#1F8F6A', 'Transfer Bank': '#5B8FF3', 'QRIS': '#F2A33A' };
  const totals = { 'Tunai': 0, 'Transfer Bank': 0, 'QRIS': 0 };
  todayTx.forEach(tx => {
    const m = methods.includes(tx.method) ? tx.method : 'Tunai';
    totals[m] += Number(tx.total) || 0;
  });
  const grand = methods.reduce((s,m) => s + totals[m], 0);

  // legend
  const legend = $('paymentLegend');
  legend.innerHTML = methods.map(m => {
    const val = totals[m];
    const pct = grand > 0 ? (val / grand * 100) : 0;
    return `
      <div class="legend-row">
        <span class="legend-dot" style="background:${colors[m]}"></span>
        <span class="legend-name">${m}</span>
        <span class="legend-val">${pct.toFixed(0)}% <span class="legend-amt">${fmtIDR(val)}</span></span>
      </div>`;
  }).join('') + `<div style="margin-top:8px;padding-top:12px;border-top:1px solid #EEF1F0;font-size:0.74rem;color:#6B7C76;display:flex;justify-content:space-between;"><span>Total hari ini</span><strong style="color:#1A2B25;">${fmtIDR(grand)}</strong></div>`;

  // chart
  const ctx = $('paymentChart').getContext('2d');
  const data = methods.map(m => totals[m]);
  const hasData = data.some(v => v > 0);
  const chartData = hasData ? data : [1,1,1];
  const chartColors = hasData ? methods.map(m => colors[m]) : ['#E6ECEA', '#EDF1EF', '#F3F6F5'];

  if (paymentChart) {
    paymentChart.data.datasets[0].data = chartData;
    paymentChart.data.datasets[0].backgroundColor = chartColors;
    paymentChart.update();
  } else {
    paymentChart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: methods,
        datasets: [{
          data: chartData,
          backgroundColor: chartColors,
          borderWidth: 0,
          hoverOffset: 4,
          spacing: 2,
          borderRadius: 4,
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '72%',
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: hasData,
            callbacks: {
              label: (c) => ` ${c.label}: ${fmtIDR(c.raw)}`
            }
          }
        }
      }
    });
  }
}

function renderTopProducts() {
  // aggregate sold qty and revenue across all done transactions
  const map = new Map();
  DB.transactions.filter(tx => tx.status === 'done').forEach(tx => {
    (tx.items || []).forEach(it => {
      const key = it.productId || it.name;
      const prev = map.get(key) || { name: it.name, qty: 0, revenue: 0 };
      prev.qty += Number(it.qty) || 0;
      prev.revenue += (Number(it.qty)||0) * (Number(it.price)||0);
      // keep latest name
      if (it.name) prev.name = it.name;
      map.set(key, prev);
    });
  });
  let arr = Array.from(map.values()).sort((a,b) => b.qty - a.qty);
  const top = arr.slice(0, 10);

  // table
  const tbody = $('topProductsBody');
  if (top.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="4">Belum ada data penjualan. Transaksi yang selesai akan muncul di sini.</td></tr>`;
  } else {
    tbody.innerHTML = top.map((p, i) => `
      <tr>
        <td class="td-muted" style="width:36px;">${i+1}</td>
        <td class="td-name">${escapeHtml(p.name)}</td>
        <td class="td-num">${fmtNum(p.qty)}</td>
        <td class="td-num">${fmtIDR(p.revenue)}</td>
      </tr>`).join('');
  }

  // chart
  const labels = top.map(p => p.name.length > 18 ? p.name.slice(0,18) + '…' : p.name);
  const values = top.map(p => p.qty);
  const ctx = $('topProductsChart').getContext('2d');
  const config = {
    type: 'bar',
    data: {
      labels: labels.length ? labels : ['Belum ada data'],
      datasets: [{
        label: 'Unit terjual',
        data: values.length ? values : [0],
        backgroundColor: '#7CC9AF',
        hoverBackgroundColor: '#1F8F6A',
        borderRadius: 6,
        borderSkipped: false,
        barPercentage: 0.6,
        categoryPercentage: 0.7,
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: (c) => ` ${fmtNum(c.raw)} unit` }
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          grid: { color: '#EDF1EF', drawBorder: false },
          ticks: { color: '#7A8A84', font: { size: 11, family: "'Plus Jakarta Sans'" }, precision: 0 },
          border: { display: false }
        },
        y: {
          grid: { display: false, drawBorder: false },
          ticks: { color: '#4E5F59', font: { size: 11, family: "'Plus Jakarta Sans'", weight: '500' } },
          border: { display: false }
        }
      }
    }
  };

  if (topProductsChart) {
    topProductsChart.data = config.data;
    topProductsChart.options = config.options;
    topProductsChart.update();
  } else {
    topProductsChart = new Chart(ctx, config);
  }
}

/* ===========================
   SALES CHART (Daily / Weekly / Monthly)
=========================== */
let currentSalesRange = 'weekly';

function bindSalesRange() {
  // called once
}
function setSalesRange(range) {
  currentSalesRange = range;
  $$('#salesRangeTabs .seg-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.range === range);
  });
  renderSalesChart(range);
}

function renderSalesChart(range) {
  const done = DB.transactions.filter(tx => tx.status === 'done');
  let labels = [];
  let values = [];

  if (range === 'daily') {
    // last 14 days
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0,10);
      days.push({ key, label: d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) });
    }
    const map = new Map(days.map(d => [d.key, 0]));
    done.forEach(tx => {
      const k = tx.dateKey || (tx.date ? tx.date.slice(0,10) : null);
      if (k && map.has(k)) map.set(k, map.get(k) + (Number(tx.total)||0));
    });
    labels = days.map(d => d.label);
    values = days.map(d => map.get(d.key));
  } else if (range === 'weekly') {
    // last 8 weeks
    const weeks = [];
    const now = new Date();
    // find current week's monday
    const day = (now.getDay() + 6) % 7;
    const curMonday = new Date(now); curMonday.setDate(now.getDate() - day); curMonday.setHours(0,0,0,0);
    for (let i = 7; i >= 0; i--) {
      const m = new Date(curMonday); m.setDate(curMonday.getDate() - i*7);
      const key = m.toISOString().slice(0,10);
      const label = m.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      weeks.push({ key, label, start: new Date(m), end: new Date(m.getFullYear(), m.getMonth(), m.getDate() + 7) });
    }
    const totals = weeks.map(() => 0);
    done.forEach(tx => {
      const dt = new Date(tx.date || tx.dateKey);
      if (isNaN(dt.getTime())) return;
      for (let i = 0; i < weeks.length; i++) {
        if (dt >= weeks[i].start && dt < weeks[i].end) { totals[i] += (Number(tx.total)||0); break; }
      }
    });
    labels = weeks.map(w => w.label);
    values = totals;
  } else { // monthly
    const months = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      const label = d.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
      months.push({ key, label });
    }
    const map = new Map(months.map(m => [m.key, 0]));
    done.forEach(tx => {
      const dt = new Date(tx.date || tx.dateKey);
      if (isNaN(dt.getTime())) return;
      const k = monthKey(dt);
      if (map.has(k)) map.set(k, map.get(k) + (Number(tx.total)||0));
    });
    labels = months.map(m => m.label);
    values = months.map(m => map.get(m.key));
  }

  const ctx = $('salesChart').getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 320);
  gradient.addColorStop(0, 'rgba(31, 143, 106, 0.28)');
  gradient.addColorStop(1, 'rgba(31, 143, 106, 0.0)');

  const config = {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Omzet',
        data: values,
        borderColor: '#1F8F6A',
        backgroundColor: gradient,
        borderWidth: 2.5,
        pointRadius: 3,
        pointHoverRadius: 5,
        pointBackgroundColor: '#1F8F6A',
        pointBorderColor: '#FFFFFF',
        pointBorderWidth: 2,
        fill: true,
        tension: 0.4,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1A2B25',
          padding: 10,
          displayColors: false,
          callbacks: {
            label: (c) => ` Omzet: ${fmtIDR(c.raw)}`
          }
        }
      },
      scales: {
        x: {
          grid: { display: false, drawBorder: false },
          ticks: { color: '#7A8A84', font: { size: 11, family: "'Plus Jakarta Sans'" }, maxRotation: 0 },
          border: { display: false }
        },
        y: {
          beginAtZero: true,
          grid: { color: '#EDF1EF', drawBorder: false },
          ticks: {
            color: '#7A8A84',
            font: { size: 11, family: "'Plus Jakarta Sans'" },
            callback: (v) => {
              if (v >= 1000000) return 'Rp ' + (v/1000000).toFixed(1).replace(/\.0$/,'') + 'jt';
              if (v >= 1000) return 'Rp ' + (v/1000).toFixed(0) + 'rb';
              return 'Rp ' + v;
            }
          },
          border: { display: false }
        }
      }
    }
  };

  if (salesChart) {
    salesChart.data = config.data;
    salesChart.options = config.options;
    salesChart.update();
  } else {
    salesChart = new Chart(ctx, config);
  }
}

/* ===========================
   POS / KASIR
=========================== */
function bindPOS() {
  $('posSearch').addEventListener('input', debounce(() => renderProductGrid(), 150));

  $$('#payMethods .pay-method').forEach(label => {
    label.addEventListener('click', () => {
      const radio = label.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      setPayMethod(radio ? radio.value : 'Tunai');
    });
    // also handle change on the radio
    const radio = label.querySelector('input[type="radio"]');
    radio.addEventListener('change', () => setPayMethod(radio.value));
  });

  $('cashReceived').addEventListener('input', () => updateChange());

  $('btnPay').addEventListener('click', handlePay);
  $('btnHoldCart').addEventListener('click', holdCurrentCart);
  $('btnClearCart').addEventListener('click', () => {
    if (cart.length === 0) return;
    confirmDialog('Kosongkan keranjang?', 'Semua item di keranjang akan dihapus.', () => {
      cart = []; renderCart(); toast('Keranjang dikosongkan');
    });
  });
  $('btnResumeHeld').addEventListener('click', openHeldModal);

  // sales range tabs
  $$('#salesRangeTabs .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => setSalesRange(btn.dataset.range));
  });
}

function getAvailableProducts() {
  // Products available for POS: inventory items (optionally latest per name).
  // We use all items; if multiple entries for same name+date, they still show.
  // Show those with forSale > 0 or stock > 0.
  return DB.inventory
    .map(p => ({ ...p }))
    .sort((a,b) => (b.date || '').localeCompare(a.date || '') || a.name.localeCompare(b.name));
}

function renderProductGrid() {
  const q = ($('posSearch').value || '').trim().toLowerCase();
  let products = getAvailableProducts();
  if (q) products = products.filter(p => (p.name || '').toLowerCase().includes(q) || (p.sku||'').toLowerCase().includes(q));

  $('posProductCount').textContent = `${products.length} produk`;
  const grid = $('productGrid');
  if (products.length === 0) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;padding:60px 20px;">
        <div class="empty-icon">📦</div>
        <p style="font-weight:650;color:#5C6D67;margin-bottom:6px;">Produk tidak ditemukan</p>
        <p>Tambah barang lewat menu <strong>Input Barang</strong> atau ubah kata kunci pencarian.</p>
      </div>`;
    return;
  }

  grid.innerHTML = products.map(p => {
    const stock = Number(p.stock) || 0;
    const out = stock <= 0;
    const low = !out && stock <= Number(SETTINGS.lowStockThreshold || 5);
    const thumb = productThumb(p.name);
    const stockLabel = out ? '<span class="product-stock out">Stok habis</span>'
      : low ? `<span class="product-stock low">Sisa ${fmtNum(stock)}</span>`
      : `<span class="product-stock">Stok ${fmtNum(stock)}</span>`;
    return `
      <div class="product-card ${out ? 'out-of-stock' : ''}" data-product-id="${escapeHtml(p.id)}" role="button" tabindex="0" aria-label="Tambah ${escapeHtml(p.name)}">
        <div class="product-thumb" style="background:${thumb.bg};">
          <span>${escapeHtml(thumb.initials)}</span>
          <span class="thumb-icon">${thumb.icon}</span>
        </div>
        <p class="product-category">${escapeHtml(p.date ? fmtDateID(p.date) : 'Produk')}</p>
        <p class="product-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</p>
        <div class="product-bottom">
          <div>
            <p class="product-price">${fmtIDR(p.price)}</p>
            ${stockLabel}
          </div>
          <div class="product-add" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>
          </div>
        </div>
      </div>`;
  }).join('');

  // bind clicks
  $$('#productGrid .product-card').forEach(card => {
    const handler = () => {
      const id = card.dataset.productId;
      const p = DB.inventory.find(x => x.id === id);
      if (!p) return;
      if ((Number(p.stock)||0) <= 0) { toast('Stok produk ini habis', 'warn'); return; }
      addToCart(p);
    };
    card.addEventListener('click', handler);
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handler(); } });
  });
}

function productThumb(name) {
  const palette = [
    { bg: '#F2EAE6', icon: '☕' },
    { bg: '#EEF2E6', icon: '🥤' },
    { bg: '#F6EEE3', icon: '🍞' },
    { bg: '#EAF1F1', icon: '🧋' },
    { bg: '#F2ECEF', icon: '🍰' },
    { bg: '#EDF2EA', icon: '🥐' },
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  const pick = palette[Math.abs(hash) % palette.length];
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = (words[0]?.[0] || 'P') + (words[1]?.[0] || words[0]?.[1] || '');
  return { ...pick, initials: initials.toUpperCase() };
}

/* ===========================
   CART LOGIC
=========================== */
function addToCart(product) {
  const stock = Number(product.stock) || 0;
  const existing = cart.find(i => i.productId === product.id);
  const currentQty = existing ? existing.qty : 0;
  if (currentQty + 1 > stock) {
    toast(`Stok ${product.name} tidak cukup (tersisa ${stock})`, 'warn');
    return;
  }
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      productId: product.id,
      name: product.name,
      price: Number(product.price) || 0,
      cost: Number(product.cost) || 0,
      qty: 1,
      stockMax: stock,
    });
  }
  renderCart();
  // subtle feedback
  pulseCartBadge();
}

function pulseCartBadge() {
  const badge = $('cartBadge');
  badge.style.transform = 'scale(1.25)';
  setTimeout(() => { badge.style.transform = ''; }, 150);
}

function updateCartQty(productId, delta) {
  const item = cart.find(i => i.productId === productId);
  if (!item) return;
  const next = item.qty + delta;
  if (next <= 0) {
    cart = cart.filter(i => i.productId !== productId);
    renderCart();
    return;
  }
  // check stock limit against current inventory
  const product = DB.inventory.find(p => p.id === productId);
  const max = product ? (Number(product.stock)||0) : item.stockMax;
  if (next > max) {
    toast(`Stok tidak cukup (maks ${max})`, 'warn');
    return;
  }
  item.qty = next;
  item.stockMax = max;
  renderCart();
}

function removeFromCart(productId) {
  cart = cart.filter(i => i.productId !== productId);
  renderCart();
}

function cartTotals() {
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  return { subtotal, total: subtotal, count: cart.reduce((s,i)=>s+i.qty,0) };
}

function renderCart() {
  const { subtotal, total, count } = cartTotals();
  $('cartMeta').textContent = `${count} item`;
  $('cartSubtotal').textContent = fmtIDR(subtotal);
  $('cartTotal').textContent = fmtIDR(total);
  $('btnPayAmount').textContent = fmtIDR(total);

  // badge
  const badge = $('cartBadge');
  badge.textContent = String(count);
  badge.dataset.empty = count === 0 ? 'true' : 'false';
  badge.style.display = count === 0 ? 'none' : 'inline-flex';

  const wrap = $('cartItems');
  if (cart.length === 0) {
    wrap.innerHTML = `
      <div class="cart-empty" id="cartEmpty">
        <div class="cart-empty-icon">
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M6 6h15l-1.5 9h-13z"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M6 6L5 3H2"/></svg>
        </div>
        <p class="cart-empty-title">Keranjang kosong</p>
        <p class="cart-empty-sub">Klik produk untuk menambahkannya ke transaksi</p>
      </div>`;
  } else {
    wrap.innerHTML = cart.map(item => `
      <div class="cart-line">
        <div class="cart-line-info">
          <p class="cart-line-name">${escapeHtml(item.name)}</p>
          <p class="cart-line-price">${fmtIDR(item.price)}</p>
        </div>
        <div class="cart-line-controls">
          <button class="qty-btn" data-action="dec" data-id="${escapeHtml(item.productId)}" aria-label="Kurangi">−</button>
          <span class="qty-val">${item.qty}</span>
          <button class="qty-btn" data-action="inc" data-id="${escapeHtml(item.productId)}" aria-label="Tambah">+</button>
        </div>
        <div class="cart-line-total">${fmtIDR(item.price * item.qty)}</div>
        <button class="cart-line-remove" data-action="remove" data-id="${escapeHtml(item.productId)}" aria-label="Hapus item">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>`).join('');

    wrap.querySelectorAll('[data-action="dec"]').forEach(btn => btn.addEventListener('click', () => updateCartQty(btn.dataset.id, -1)));
    wrap.querySelectorAll('[data-action="inc"]').forEach(btn => btn.addEventListener('click', () => updateCartQty(btn.dataset.id, 1)));
    wrap.querySelectorAll('[data-action="remove"]').forEach(btn => btn.addEventListener('click', () => removeFromCart(btn.dataset.id)));
  }

  syncQuickCash(total);
  updateChange();
}

function syncQuickCash(total) {
  const wrap = $('quickCash');
  if (total <= 0) { wrap.innerHTML = ''; return; }
  // Build smart suggestions
  const suggestions = new Set();
  suggestions.add(total); // uang pas
  // round ups
  const rounders = [10000, 20000, 50000, 100000];
  rounders.forEach(r => { if (r >= total) suggestions.add(r); });
  // next 10k/50k above total
  suggestions.add(Math.ceil(total / 10000) * 10000);
  suggestions.add(Math.ceil(total / 50000) * 50000);
  // common notes
  [50000, 100000].forEach(n => { if (n >= total) suggestions.add(n); });

  const list = Array.from(suggestions).filter(n => n > 0 && n >= total).sort((a,b)=>a-b).slice(0, 4);
  wrap.innerHTML = list.map(n => `<button type="button" class="chip-btn" data-cash="${n}">${n === total ? 'Uang Pas' : fmtIDR(n)}</button>`).join('');
  wrap.querySelectorAll('[data-cash]').forEach(btn => {
    btn.addEventListener('click', () => {
      $('cashReceived').value = btn.dataset.cash;
      updateChange();
    });
  });
}

/* ===========================
   PAYMENT
=========================== */
function setPayMethod(method) {
  activePayMethod = method;
  $$('#payMethods .pay-method').forEach(label => {
    const radio = label.querySelector('input[type="radio"]');
    const isActive = radio && radio.value === method;
    label.classList.toggle('active', isActive);
    if (radio) radio.checked = isActive;
  });
  const isCash = method === 'Tunai';
  $('cashBlock').style.display = isCash ? 'flex' : 'none';
  $('noncashBlock').style.display = isCash ? 'none' : 'flex';
  updateChange();
}

function getCashReceived() {
  return parseNumber($('cashReceived').value);
}

function updateChange() {
  const { total } = cartTotals();
  const isCash = activePayMethod === 'Tunai';
  if (!isCash) {
    $('changeValue').textContent = fmtIDR(0);
    $('changeValue').classList.remove('negative');
    return;
  }
  const received = getCashReceived();
  const change = received - total;
  if (received === 0 && total > 0) {
    $('changeValue').textContent = fmtIDR(0);
    $('changeValue').classList.remove('negative');
  } else {
    $('changeValue').textContent = fmtIDR(Math.max(0, change));
    $('changeValue').classList.toggle('negative', change < 0 && total > 0);
  }
}

function handlePay() {
  if (cart.length === 0) { toast('Keranjang masih kosong', 'warn'); return; }
  const { total } = cartTotals();
  if (total <= 0) { toast('Total transaksi tidak valid', 'error'); return; }

  // Validate stock again (in case changed)
  for (const item of cart) {
    const p = DB.inventory.find(x => x.id === item.productId);
    const stock = p ? (Number(p.stock)||0) : 0;
    if (!p) { toast(`Produk "${item.name}" tidak ditemukan di database`, 'error'); return; }
    if (item.qty > stock) { toast(`Stok ${item.name} tidak cukup (tersisa ${stock})`, 'warn'); renderCart(); return; }
  }

  const method = activePayMethod;
  let received = total;
  let change = 0;
  if (method === 'Tunai') {
    received = getCashReceived();
    if (received < total) {
      toast('Uang diterima kurang dari total', 'warn');
      $('cashReceived').focus();
      return;
    }
    change = received - total;
  } else {
    received = total;
    change = 0;
  }

  // Build transaction
  const now = new Date();
  const tx = {
    id: txId(),
    date: now.toISOString(),
    dateKey: todayISO(),
    items: cart.map(i => ({
      productId: i.productId,
      name: i.name,
      qty: i.qty,
      price: i.price,
      cost: i.cost,
      subtotal: i.qty * i.price,
    })),
    total,
    method,
    received,
    change,
    status: 'done',
    note: method === 'Tunai' ? '' : (($('paymentRef').value || '').trim()),
  };

  // Deduct stock
  tx.items.forEach(it => {
    const p = DB.inventory.find(x => x.id === it.productId);
    if (p) {
      p.stock = Math.max(0, (Number(p.stock)||0) - it.qty);
      // also track sold aggregate
      p.sold = (Number(p.sold)||0) + it.qty;
      p.updatedAt = nowISO();
    }
  });

  DB.transactions.unshift(tx);
  saveDB();

  // reset cart & payment
  const completedTx = clone(tx);
  cart = [];
  $('cashReceived').value = '';
  $('paymentRef').value = '';
  renderCart();
  renderProductGrid();
  renderDashboard();
  renderTransactionsTable();
  renderInventoryTable();

  showReceipt(completedTx);
  toast('Transaksi berhasil disimpan', 'success');

  // Optional: push to sheet webhook (fire and forget)
  pushTransactionToSheet(completedTx).catch(() => {});
}

/* ===========================
   HOLD / RESUME TRANSACTIONS
=========================== */
function holdCurrentCart() {
  if (cart.length === 0) { toast('Keranjang kosong, tidak ada yang ditahan', 'warn'); return; }
  const { total, count } = cartTotals();
  const heldTx = {
    id: uid('hold'),
    heldAt: nowISO(),
    items: clone(cart),
    total,
    count,
    payMethod: activePayMethod,
    cashReceived: $('cashReceived').value || '',
    note: $('paymentRef').value || '',
  };
  HELD.unshift(heldTx);
  saveHeld();
  cart = [];
  $('cashReceived').value = '';
  $('paymentRef').value = '';
  renderCart();
  renderHeldBadge();
  toast('Transaksi ditahan', 'success');
}

function renderHeldBadge() {
  const count = HELD.length;
  $('heldCount').textContent = String(count);
  $('heldBar').style.display = count > 0 ? 'block' : 'none';
}

function openHeldModal() {
  renderHeldList();
  openModal('heldModal');
}

function renderHeldList() {
  const wrap = $('heldList');
  if (HELD.length === 0) {
    wrap.innerHTML = `<div class="empty-state"><p>Tidak ada transaksi yang ditahan.</p></div>`;
    return;
  }
  wrap.innerHTML = HELD.map(h => {
    const names = h.items.map(i => `${i.name} x${i.qty}`).slice(0, 3).join(', ');
    const more = h.items.length > 3 ? ` +${h.items.length - 3} lainnya` : '';
    return `
      <div class="held-item">
        <div class="held-item-info">
          <p class="held-item-title">${fmtIDR(h.total)} <span style="font-weight:500;color:#6B7C76;">· ${h.count} item</span></p>
          <p class="held-item-meta">${fmtDateTimeID(h.heldAt)} · ${escapeHtml(names + more)}</p>
        </div>
        <div class="held-item-actions">
          <button class="btn-ghost btn-sm" data-held-action="resume" data-held-id="${h.id}">Lanjutkan</button>
          <button class="btn-ghost btn-sm danger-text" data-held-action="delete" data-held-id="${h.id}">Hapus</button>
        </div>
      </div>`;
  }).join('');

  wrap.querySelectorAll('[data-held-action="resume"]').forEach(btn => {
    btn.addEventListener('click', () => resumeHeld(btn.dataset.heldId));
  });
  wrap.querySelectorAll('[data-held-action="delete"]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.heldId;
      confirmDialog('Hapus transaksi ditahan?', 'Transaksi yang ditahan ini akan dihapus permanen.', () => {
        HELD = HELD.filter(h => h.id !== id);
        saveHeld(); renderHeldBadge(); renderHeldList();
        toast('Transaksi ditahan dihapus');
      });
    });
  });
}

function resumeHeld(id) {
  const h = HELD.find(x => x.id === id);
  if (!h) return;
  // If current cart has items, confirm replace
  const doResume = () => {
    cart = clone(h.items);
    // revalidate against current stock caps
    cart.forEach(item => {
      const p = DB.inventory.find(x => x.id === item.productId);
      item.stockMax = p ? (Number(p.stock)||0) : item.stockMax;
      item.price = p ? (Number(p.price)||0) : item.price; // refresh price
      item.cost = p ? (Number(p.cost)||0) : item.cost;
      item.name = p ? p.name : item.name;
    });
    // remove items that no longer exist or have 0 stock? keep but cap at stock
    cart = cart.filter(item => {
      const p = DB.inventory.find(x => x.id === item.productId);
      return p && (Number(p.stock)||0) > 0;
    }).map(item => {
      const p = DB.inventory.find(x => x.id === item.productId);
      const max = Number(p.stock)||0;
      item.qty = Math.min(item.qty, max);
      return item;
    });

    setPayMethod(h.payMethod || 'Tunai');
    $('cashReceived').value = h.cashReceived || '';
    $('paymentRef').value = h.note || '';

    HELD = HELD.filter(x => x.id !== id);
    saveHeld();
    renderHeldBadge();
    renderCart();
    closeModal('heldModal');
    toast('Transaksi dilanjutkan');
  };

  if (cart.length > 0) {
    confirmDialog('Ganti keranjang saat ini?', 'Keranjang yang sedang aktif akan diganti dengan transaksi yang dipilih. Keranjang aktif tidak otomatis ditahan.', () => doResume());
  } else {
    doResume();
  }
}

/* ===========================
   RECEIPT MODAL
=========================== */
function showReceipt(tx) {
  $('rStore').textContent = SETTINGS.storeName || 'Toko Saya';
  $('rAddr').textContent = SETTINGS.storeAddress || '';
  $('rStoreFoot').textContent = SETTINGS.storeName || 'KasirKu';
  $('rId').textContent = tx.id;
  $('rDate').textContent = fmtDateTimeID(tx.date);
  $('rMethod').textContent = tx.method;
  $('rTotal').textContent = fmtIDR(tx.total);
  $('rCash').textContent = fmtIDR(tx.received);
  $('rChange').textContent = fmtIDR(tx.change);

  const isCash = tx.method === 'Tunai';
  $('rCashRow').style.display = isCash ? 'flex' : 'none';
  $('rChangeRow').style.display = isCash ? 'flex' : 'none';

  $('rItems').innerHTML = (tx.items || []).map(it => `
    <div class="receipt-item">
      <div>
        <p class="receipt-item-name">${escapeHtml(it.name)}</p>
        <p class="receipt-item-qty">${it.qty} x ${fmtIDR(it.price)}</p>
      </div>
      <div class="receipt-item-price">${fmtIDR(it.subtotal)}</div>
    </div>`).join('');

  openModal('receiptModal');
}

function bindModals() {
  $('btnCloseReceipt').addEventListener('click', () => closeModal('receiptModal'));
  $('btnNewTx').addEventListener('click', () => { closeModal('receiptModal'); navigateTo('pos'); });
  $('btnPrintReceipt').addEventListener('click', () => window.print());

  $('btnCloseHeld').addEventListener('click', () => closeModal('heldModal'));

  // close on overlay click
  $$('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        // don't close receipt by accidental outside click? allow for held/confirm
        if (overlay.id === 'receiptModal') return;
        overlay.classList.remove('show');
      }
    });
  });

  // confirm modal
  $('confirmCancel').addEventListener('click', () => closeModal('confirmModal'));
}

function openModal(id) { $(id).classList.add('show'); }
function closeModal(id) { $(id).classList.remove('show'); }

let confirmCallback = null;
function confirmDialog(title, msg, onOk) {
  $('confirmTitle').textContent = title;
  $('confirmMsg').textContent = msg;
  confirmCallback = onOk;
  const okBtn = $('confirmOk');
  // reset button
  const newOk = okBtn.cloneNode(true);
  okBtn.parentNode.replaceChild(newOk, okBtn);
  newOk.id = 'confirmOk';
  newOk.addEventListener('click', () => {
    closeModal('confirmModal');
    if (typeof confirmCallback === 'function') confirmCallback();
    confirmCallback = null;
  });
  openModal('confirmModal');
}

/* ===========================
   INVENTORY / INPUT BARANG
=========================== */
function bindInventory() {
  $('inventoryForm').addEventListener('submit', handleSaveInventory);
  $('btnResetInv').addEventListener('click', resetInventoryForm);
  $('btnExportInv').addEventListener('click', exportInventoryCSV);
  $('importCsvInput').addEventListener('change', handleImportCSV);
  $('invSearch').addEventListener('input', debounce(renderInventoryTable, 150));
  $('invFilterDate').addEventListener('change', renderInventoryTable);
  $('btnClearInvFilter').addEventListener('click', () => {
    $('invSearch').value = ''; $('invFilterDate').value = ''; renderInventoryTable();
  });
}

function resetInventoryForm() {
  editingInventoryId = null;
  $('inventoryForm').reset();
  $('invDate').value = todayISO();
  $('btnSaveInv').innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>
    <span>Simpan ke Database</span>`;
}

function handleSaveInventory(e) {
  e.preventDefault();
  const date = $('invDate').value;
  const name = ($('invName').value || '').trim();
  const stock = Math.max(0, Math.floor(parseNumber($('invStock').value)));
  const forSale = Math.max(0, Math.floor(parseNumber($('invSold').value)));
  const cost = Math.max(0, parseNumber($('invCost').value));
  const price = Math.max(0, parseNumber($('invPrice').value));
  const note = ($('invNote').value || '').trim();

  if (!date) { toast('Tanggal wajib diisi', 'warn'); return; }
  if (!name) { toast('Nama item wajib diisi', 'warn'); return; }
  if (price <= 0) { toast('Harga jual harus lebih dari 0', 'warn'); return; }
  if (forSale > stock) { toast('Item akan dijual tidak boleh melebihi stok', 'warn'); return; }

  if (editingInventoryId) {
    const p = DB.inventory.find(x => x.id === editingInventoryId);
    if (p) {
      p.date = date; p.name = name; p.stock = stock; p.forSale = forSale;
      p.cost = cost; p.price = price; p.note = note; p.updatedAt = nowISO();
      toast('Data barang diperbarui', 'success');
    }
  } else {
    const item = {
      id: uid('p'),
      date, name,
      sku: '',
      stock,
      forSale,
      cost,
      price,
      note,
      sold: 0,
      createdAt: nowISO(),
    };
    DB.inventory.unshift(item);
    toast('Barang disimpan ke database', 'success');
  }

  saveDB();
  renderInventoryTable();
  renderProductGrid();
  renderDashboard();
  resetInventoryForm();

  // optional push to sheet
  pushInventoryToSheet().catch(() => {});
}

function editInventory(id) {
  const p = DB.inventory.find(x => x.id === id);
  if (!p) return;
  editingInventoryId = id;
  $('invDate').value = p.date || todayISO();
  $('invName').value = p.name || '';
  $('invStock').value = Number(p.stock) || 0;
  $('invSold').value = Number(p.forSale) || 0;
  $('invCost').value = Number(p.cost) || 0;
  $('invPrice').value = Number(p.price) || 0;
  $('invNote').value = p.note || '';
  $('btnSaveInv').innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 6 9 17l-5-5"/></svg>
    <span>Update Barang</span>`;
  // scroll form into view
  $('inventoryForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('invName').focus();
}

function deleteInventory(id) {
  const p = DB.inventory.find(x => x.id === id);
  if (!p) return;
  confirmDialog('Hapus barang ini?', `"${p.name}" akan dihapus dari database. Riwayat transaksi yang sudah ada tidak berubah.`, () => {
    DB.inventory = DB.inventory.filter(x => x.id !== id);
    // also remove from cart
    cart = cart.filter(c => c.productId !== id);
    saveDB();
    renderInventoryTable();
    renderProductGrid();
    renderCart();
    renderDashboard();
    toast('Barang dihapus');
  });
}

function renderInventoryTable() {
  const q = ($('invSearch').value || '').trim().toLowerCase();
  const dateFilter = $('invFilterDate').value;
  let rows = DB.inventory.slice();
  if (q) rows = rows.filter(p => (p.name||'').toLowerCase().includes(q) || (p.note||'').toLowerCase().includes(q));
  if (dateFilter) rows = rows.filter(p => p.date === dateFilter);
  rows.sort((a,b) => (b.date||'').localeCompare(a.date||'') || (b.createdAt||'').localeCompare(a.createdAt||''));

  const tbody = $('invTableBody');
  if (rows.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="9">Belum ada data barang. Tambahkan lewat form di atas, import CSV, atau tarik dari Google Sheet di menu <strong>Pengaturan &amp; Data</strong>.</td></tr>`;
  } else {
    tbody.innerHTML = rows.map(p => {
      const stock = Number(p.stock)||0;
      const threshold = Number(SETTINGS.lowStockThreshold || 5);
      const stockClass = stock <= 0 ? 'stock-pill-out' : (stock <= threshold ? 'stock-pill-low' : 'stock-pill-ok');
      const stockLabel = stock <= 0 ? 'Habis' : fmtNum(stock);
      const nilai = stock * (Number(p.cost)||0);
      return `
        <tr>
          <td class="td-muted">${escapeHtml(fmtDateID(p.date))}</td>
          <td class="td-name">${escapeHtml(p.name)}</td>
          <td><span class="stock-pill ${stockClass}">${stockLabel}</span></td>
          <td class="td-num">${fmtNum(p.forSale || 0)}</td>
          <td class="td-num td-muted">${fmtIDR(p.cost || 0)}</td>
          <td class="td-num">${fmtIDR(p.price || 0)}</td>
          <td class="td-num td-muted">${fmtIDR(nilai)}</td>
          <td class="td-muted" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.note || '-')}</td>
          <td style="white-space:nowrap;">
            <button class="action-btn" data-inv-edit="${p.id}">Edit</button>
            <button class="action-btn danger" data-inv-del="${p.id}">Hapus</button>
          </td>
        </tr>`;
    }).join('');
  }

  tbody.querySelectorAll('[data-inv-edit]').forEach(btn => btn.addEventListener('click', () => editInventory(btn.dataset.invEdit)));
  tbody.querySelectorAll('[data-inv-del]').forEach(btn => btn.addEventListener('click', () => deleteInventory(btn.dataset.invDel)));

  // foot summary
  const totalItems = rows.length;
  const totalStock = rows.reduce((s,p) => s + (Number(p.stock)||0), 0);
  const totalValue = rows.reduce((s,p) => s + ((Number(p.stock)||0) * (Number(p.cost)||0)), 0);
  $('invTableFoot').innerHTML = `
    <span>Menampilkan <strong>${totalItems}</strong> item</span>
    <span>Total stok: <strong>${fmtNum(totalStock)}</strong> &nbsp;·&nbsp; Nilai stok (HPP): <strong>${fmtIDR(totalValue)}</strong></span>`;
}

/* ===========================
   CSV IMPORT / EXPORT (INVENTORY)
=========================== */
function exportInventoryCSV() {
  const rows = DB.inventory.slice().sort((a,b) => (a.date||'').localeCompare(b.date||'') || (a.name||'').localeCompare(b.name||''));
  const header = ['Tanggal', 'Nama Item', 'Stok', 'Item Dijual', 'HPP', 'Harga Jual', 'Terjual', 'Catatan'];
  const lines = [header.join(',')];
  rows.forEach(p => {
    lines.push([
      csvEscape(p.date || ''),
      csvEscape(p.name || ''),
      csvEscape(Number(p.stock)||0),
      csvEscape(Number(p.forSale)||0),
      csvEscape(Number(p.cost)||0),
      csvEscape(Number(p.price)||0),
      csvEscape(Number(p.sold)||0),
      csvEscape(p.note || ''),
    ].join(','));
  });
  downloadBlob(`database-barang-${todayISO()}.csv`, lines.join('\n'), 'text/csv;charset=utf-8;');
  toast('CSV database barang diunduh', 'success');
}

function handleImportCSV(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const text = String(reader.result || '');
      const rows = parseCSV(text);
      if (rows.length === 0) { toast('File CSV kosong', 'warn'); return; }
      // map headers
      const header = rows[0].map(h => normalizeHeader(h));
      const idx = (names) => header.findIndex(h => names.includes(h));
      const iDate = idx(['tanggal','date','tgl']);
      const iName = idx(['namaitem','nama','item','produk','product','namabarang']);
      const iStock = idx(['stok','stock','totalstok','totalstock','jumlahstok']);
      const iForSale = idx(['itemdijual','dijual','qtyjual','jumlahdijual','forsale','akan dijual']);
      const iCost = idx(['hpp','modal','hargamodal','cost','harga beli']);
      const iPrice = idx(['hargajual','harga','price','hargayangakandijual']);
      const iNote = idx(['catatan','note','notes','keterangan']);
      const iSold = idx(['terjual','sold','qtyterjual']);

      if (iName === -1) {
        toast('Kolom "Nama Item" tidak ditemukan di CSV', 'error');
        return;
      }

      let imported = 0;
      let updated = 0;
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row || row.every(c => String(c||'').trim() === '')) continue;
        const name = String(row[iName] || '').trim();
        if (!name) continue;
        const date = iDate >= 0 ? normalizeDateCell(row[iDate]) : todayISO();
        const stock = iStock >= 0 ? Math.max(0, Math.floor(parseNumber(row[iStock]))) : 0;
        const forSale = iForSale >= 0 ? Math.max(0, Math.floor(parseNumber(row[iForSale]))) : stock;
        const cost = iCost >= 0 ? Math.max(0, parseNumber(row[iCost])) : 0;
        const price = iPrice >= 0 ? Math.max(0, parseNumber(row[iPrice])) : 0;
        const note = iNote >= 0 ? String(row[iNote] || '').trim() : '';
        const sold = iSold >= 0 ? Math.max(0, Math.floor(parseNumber(row[iSold]))) : 0;

        // upsert by (date + name)
        const existing = DB.inventory.find(p => (p.date||'') === date && (p.name||'').toLowerCase() === name.toLowerCase());
        if (existing) {
          existing.stock = stock;
          existing.forSale = forSale;
          existing.cost = cost;
          existing.price = price;
          existing.note = note;
          if (iSold >= 0) existing.sold = sold;
          existing.updatedAt = nowISO();
          updated++;
        } else {
          DB.inventory.push({
            id: uid('p'),
            date, name, sku: '',
            stock, forSale, cost, price, note, sold,
            createdAt: nowISO(),
          });
          imported++;
        }
      }

      saveDB();
      renderInventoryTable();
      renderProductGrid();
      renderDashboard();
      toast(`Import selesai: ${imported} baru, ${updated} diperbarui`, 'success');
    } catch (err) {
      console.error(err);
      toast('Gagal membaca CSV: ' + (err.message || 'format tidak valid'), 'error');
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
}

function normalizeHeader(h) {
  return String(h || '')
    .toLowerCase()
    .replace(/[\u00A0]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeDateCell(v) {
  const s = String(v || '').trim();
  if (!s) return todayISO();
  // ISO yyyy-mm-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // dd/mm/yyyy or d/m/yyyy
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    let dd = Number(m[1]), mm = Number(m[2]), yy = Number(m[3]);
    if (yy < 100) yy += 2000;
    // detect if looks like mm/dd/yyyy (US) - unlikely in ID but handle: if mm > 12 then swap
    if (mm > 12 && dd <= 12) { const tmp = dd; dd = mm; mm = tmp; }
    const dt = new Date(yy, mm - 1, dd);
    if (!isNaN(dt.getTime())) {
      const off = dt.getTimezoneOffset();
      const local = new Date(dt.getTime() - off*60000);
      return local.toISOString().slice(0,10);
    }
  }
  // try native parse
  const dt = new Date(s);
  if (!isNaN(dt.getTime())) {
    const off = dt.getTimezoneOffset();
    const local = new Date(dt.getTime() - off*60000);
    return local.toISOString().slice(0,10);
  }
  return todayISO();
}

function parseCSV(text) {
  // Simple CSV parser supporting quoted fields and commas/newlines inside quotes
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  // normalize line endings
  const s = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i+1] === '"') { cur += '"'; i++; }
        else { inQuotes = false; }
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cur); cur = '';
      } else if (ch === '\n') {
        row.push(cur);
        rows.push(row);
        row = []; cur = '';
      } else {
        cur += ch;
      }
    }
  }
  // last cell
  if (cur.length > 0 || row.length > 0) { row.push(cur); rows.push(row); }
  // trim BOM on first header cell
  if (rows.length > 0 && rows[0].length > 0) {
    rows[0][0] = rows[0][0].replace(/^\uFEFF/, '');
  }
  return rows;
}

/* ===========================
   TRANSACTIONS PAGE
=========================== */
function bindTransactions() {
  $('txSearch').addEventListener('input', debounce(renderTransactionsTable, 150));
  $('txFilterDate').addEventListener('change', renderTransactionsTable);
  $('txFilterMethod').addEventListener('change', renderTransactionsTable);
  $('btnClearTxFilter').addEventListener('click', () => {
    $('txSearch').value = ''; $('txFilterDate').value = ''; $('txFilterMethod').value = '';
    renderTransactionsTable();
  });
  $('btnExportTx').addEventListener('click', exportTransactionsCSV);
}

function renderTransactionsTable() {
  const q = ($('txSearch').value || '').trim().toLowerCase();
  const dateFilter = $('txFilterDate').value;
  const methodFilter = $('txFilterMethod').value;

  let rows = DB.transactions.slice().filter(tx => tx.status === 'done');
  if (q) {
    rows = rows.filter(tx => {
      const inId = (tx.id||'').toLowerCase().includes(q);
      const inItems = (tx.items||[]).some(it => (it.name||'').toLowerCase().includes(q));
      return inId || inItems;
    });
  }
  if (dateFilter) rows = rows.filter(tx => (tx.dateKey || (tx.date||'').slice(0,10)) === dateFilter);
  if (methodFilter) rows = rows.filter(tx => tx.method === methodFilter);
  rows.sort((a,b) => (b.date||'').localeCompare(a.date||''));

  const tbody = $('txTableBody');
  if (rows.length === 0) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="9">Belum ada transaksi yang cocok dengan filter.</td></tr>`;
  } else {
    tbody.innerHTML = rows.map(tx => {
      const itemsSummary = summarizeItems(tx.items || []);
      const dt = fmtDateTimeID(tx.date);
      return `
        <tr>
          <td class="td-name" style="font-family:var(--mono);font-size:0.74rem;">${escapeHtml(tx.id)}</td>
          <td class="td-muted">${escapeHtml(dt)}</td>
          <td style="max-width:260px;white-space:normal;min-width:180px;line-height:1.55;">${escapeHtml(itemsSummary)}</td>
          <td>${escapeHtml(tx.method || '-')}</td>
          <td class="td-num">${fmtIDR(tx.total)}</td>
          <td class="td-num td-muted">${fmtIDR(tx.received)}</td>
          <td class="td-num td-muted">${fmtIDR(tx.change)}</td>
          <td><span class="status-pill done">Selesai</span></td>
          <td><button class="action-btn" data-tx-view="${escapeHtml(tx.id)}">Lihat</button></td>
        </tr>`;
    }).join('');
  }

  tbody.querySelectorAll('[data-tx-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tx = DB.transactions.find(t => t.id === btn.dataset.txView);
      if (tx) showReceipt(tx);
    });
  });

  const total = rows.reduce((s,tx)=>s+(Number(tx.total)||0), 0);
  $('txTableFoot').innerHTML = `
    <span>Menampilkan <strong>${rows.length}</strong> transaksi</span>
    <span>Total omzet: <strong>${fmtIDR(total)}</strong></span>`;
}

function summarizeItems(items) {
  if (!items || items.length === 0) return '-';
  const names = items.map(it => `${it.name} x${it.qty}`);
  const s = names.join(', ');
  return s.length > 60 ? s.slice(0, 57) + '...' : s;
}

function exportTransactionsCSV() {
  const rows = DB.transactions.filter(tx => tx.status === 'done').slice().sort((a,b)=>(a.date||'').localeCompare(b.date||''));
  const header = ['No Transaksi','Tanggal','Waktu','Item','Qty Total','Metode','Total','Diterima','Kembalian','Status'];
  const lines = [header.join(',')];
  rows.forEach(tx => {
    const dt = new Date(tx.date);
    const date = isNaN(dt.getTime()) ? (tx.dateKey || '') : dt.toISOString().slice(0,10);
    const time = isNaN(dt.getTime()) ? '' : dt.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
    const items = (tx.items||[]).map(i => `${i.name} x${i.qty}`).join('; ');
    const qty = (tx.items||[]).reduce((s,i)=>s+(Number(i.qty)||0),0);
    lines.push([
      csvEscape(tx.id), csvEscape(date), csvEscape(time), csvEscape(items), csvEscape(qty),
      csvEscape(tx.method), csvEscape(tx.total), csvEscape(tx.received), csvEscape(tx.change), csvEscape(tx.status)
    ].join(','));
  });
  downloadBlob(`riwayat-transaksi-${todayISO()}.csv`, lines.join('\n'), 'text/csv;charset=utf-8;');
  toast('CSV riwayat transaksi diunduh', 'success');
}

/* ===========================
   SETTINGS & BACKUP
=========================== */
function bindSettings() {
  $('btnSaveSettings').addEventListener('click', saveStoreSettings);
  $('btnSaveSheetConfig').addEventListener('click', saveSheetConfig);
  $('btnPullSheet').addEventListener('click', pullFromSheet);
  $('btnExportBackup').addEventListener('click', exportBackup);
  $('importBackupInput').addEventListener('change', importBackup);
  $('btnResetDemo').addEventListener('click', () => {
    confirmDialog('Reset ke data contoh?', 'Semua data barang, transaksi, dan pengaturan di perangkat ini akan diganti dengan data contoh. Tindakan ini tidak bisa dibatalkan.', () => {
      localStorage.removeItem(DB_KEY);
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem(HELD_KEY);
      DB = loadDB();
      SETTINGS = loadSettings();
      HELD = loadHeld();
      cart = [];
      applySettingsToUI();
      refreshAll();
      syncSettingsForm();
      toast('Data direset ke contoh', 'success');
    });
  });

  const clearBtn = $('btnClearAll');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      confirmDialog('Kosongkan semua data?', 'Semua barang, transaksi, dan transaksi ditahan akan dihapus dari perangkat ini. Pengaturan toko tetap disimpan. Tindakan ini tidak bisa dibatalkan.', () => {
        DB = { inventory: [], transactions: [] };
        HELD = [];
        cart = [];
        saveDB();
        saveHeld();
        refreshAll();
        renderDashboard();
        toast('Semua data berhasil dikosongkan', 'success');
      });
    });
  }
}

function applySettingsToUI() {
  $('storeNameDisplay').textContent = SETTINGS.storeName || 'Toko Saya';
  $('footerStore').textContent = SETTINGS.storeName || 'KasirKu';
  const avatar = (SETTINGS.storeName || 'T').trim().charAt(0).toUpperCase() || 'T';
  $('storeAvatar').textContent = avatar;
  document.title = `${SETTINGS.storeName || 'KasirKu'} — POS & Inventori`;
}

function syncSettingsForm() {
  $('setStoreName').value = SETTINGS.storeName || '';
  $('setStoreAddr').value = SETTINGS.storeAddress || '';
  $('setLowStock').value = Number(SETTINGS.lowStockThreshold ?? 5);
  $('setSheetCsv').value = SETTINGS.sheetCsvUrl || '';
  $('setSheetWebhook').value = SETTINGS.sheetWebhookUrl || '';
}

function saveStoreSettings() {
  const name = ($('setStoreName').value || '').trim() || 'Toko Saya';
  const addr = ($('setStoreAddr').value || '').trim();
  const low = Math.max(0, Math.floor(parseNumber($('setLowStock').value)));
  SETTINGS.storeName = name;
  SETTINGS.storeAddress = addr;
  SETTINGS.lowStockThreshold = low;
  saveSettings();
  applySettingsToUI();
  renderDashboard(); // threshold affects low stock
  renderInventoryTable();
  renderProductGrid();
  toast('Pengaturan toko disimpan', 'success');
}

function saveSheetConfig() {
  SETTINGS.sheetCsvUrl = ($('setSheetCsv').value || '').trim();
  SETTINGS.sheetWebhookUrl = ($('setSheetWebhook').value || '').trim();
  saveSettings();
  toast('Konfigurasi spreadsheet disimpan', 'success');
}

function exportBackup() {
  const payload = {
    exportedAt: nowISO(),
    app: 'KasirKu',
    version: 1,
    settings: SETTINGS,
    db: DB,
    held: HELD,
  };
  downloadBlob(`kasirku-backup-${todayISO()}.json`, JSON.stringify(payload, null, 2), 'application/json');
  toast('Backup JSON diunduh', 'success');
}

function importBackup(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result || ''));
      const db = data.db || data;
      if (!db || !Array.isArray(db.inventory) || !Array.isArray(db.transactions)) {
        throw new Error('Format backup tidak dikenali');
      }
      confirmDialog('Import backup?', 'Data saat ini akan diganti dengan data dari file backup.', () => {
        DB = { inventory: db.inventory, transactions: db.transactions };
        if (data.settings && typeof data.settings === 'object') SETTINGS = { ...getDefaultSettings(), ...data.settings };
        if (Array.isArray(data.held)) HELD = data.held;
        saveDB(); saveSettings(); saveHeld();
        cart = [];
        applySettingsToUI();
        syncSettingsForm();
        refreshAll();
        toast('Backup berhasil diimport', 'success');
      });
    } catch (err) {
      console.error(err);
      toast('Gagal import backup: ' + (err.message || 'file tidak valid'), 'error');
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
}

/* ===========================
   GOOGLE SHEETS SYNC (OPTIONAL)
   - Pull: use "Publish to web" CSV URL
   - Push: use Google Apps Script Web App URL (POST JSON)
=========================== */
function normalizeSheetCsvUrl(url) {
  const s = (url || '').trim();
  if (!s) return '';
  // Already a published CSV link
  if (s.includes('output=csv')) return s;
  // Convert edit/share URL to export CSV URL
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) {
    const id = m[1];
    // keep gid if present
    const gidMatch = s.match(/[?&#]gid=([0-9]+)/);
    const gid = gidMatch ? gidMatch[1] : '0';
    return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
  }
  return s;
}

async function pullFromSheet() {
  let url = (SETTINGS.sheetCsvUrl || '').trim();
  if (!url) {
    toast('Isi dulu URL CSV (Publish to web) di pengaturan', 'warn');
    return;
  }
  url = normalizeSheetCsvUrl(url);
  const btn = $('btnPullSheet');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Menarik data...';
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const rows = parseCSV(text);
    if (rows.length < 2) { toast('Sheet kosong atau format tidak terbaca', 'warn'); return; }

    const header = rows[0].map(h => normalizeHeader(h));
    const idx = (names) => header.findIndex(h => names.includes(h));
    const iDate = idx(['tanggal','date','tgl']);
    const iName = idx(['namaitem','nama','item','produk','product','namabarang']);
    const iStock = idx(['stok','stock','totalstok','totalstock','jumlahstok']);
    const iForSale = idx(['itemdijual','dijual','qtyjual','jumlahdijual','forsale','akan dijual']);
    const iCost = idx(['hpp','modal','hargamodal','cost','hargabeli','harga beli']);
    const iPrice = idx(['hargajual','harga','price','hargayangakandijual']);
    const iNote = idx(['catatan','note','notes','keterangan']);
    const iSold = idx(['terjual','sold','qtyterjual']);

    if (iName === -1) throw new Error('Kolom "Nama Item" tidak ditemukan di sheet.');

    let imported = 0;
    let updated = 0;
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || row.every(c => String(c||'').trim() === '')) continue;
      const name = String(row[iName] || '').trim();
      if (!name) continue;
      // skip header-like repeated rows
      if (normalizeHeader(name) === 'nama item' || normalizeHeader(name) === 'nama') continue;

      const date = iDate >= 0 ? normalizeDateCell(row[iDate]) : todayISO();
      const stock = iStock >= 0 ? Math.max(0, Math.floor(parseNumber(row[iStock]))) : 0;
      const forSale = iForSale >= 0 ? Math.max(0, Math.floor(parseNumber(row[iForSale]))) : stock;
      const cost = iCost >= 0 ? Math.max(0, parseNumber(row[iCost])) : 0;
      const price = iPrice >= 0 ? Math.max(0, parseNumber(row[iPrice])) : 0;
      const note = iNote >= 0 ? String(row[iNote] || '').trim() : '';
      const sold = iSold >= 0 ? Math.max(0, Math.floor(parseNumber(row[iSold]))) : 0;

      const existing = DB.inventory.find(p => (p.date||'') === date && (p.name||'').toLowerCase() === name.toLowerCase());
      if (existing) {
        existing.stock = stock; existing.forSale = forSale; existing.cost = cost;
        existing.price = price; existing.note = note;
        if (iSold >= 0) existing.sold = sold;
        existing.updatedAt = nowISO();
        updated++;
      } else {
        DB.inventory.push({ id: uid('p'), date, name, sku: '', stock, forSale, cost, price, note, sold, createdAt: nowISO() });
        imported++;
      }
    }

    saveDB();
    renderInventoryTable();
    renderProductGrid();
    renderDashboard();
    toast(`Sinkronisasi selesai: ${imported} baru, ${updated} diperbarui`, 'success');
  } catch (err) {
    console.error(err);
    toast('Gagal menarik data sheet: ' + (err.message || 'periksa URL/izin publish'), 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

async function pushInventoryToSheet() {
  const url = (SETTINGS.sheetWebhookUrl || '').trim();
  if (!url) return; // silently skip if not configured
  try {
    const payload = {
      type: 'inventory',
      store: SETTINGS.storeName || '',
      exportedAt: nowISO(),
      rows: DB.inventory.map(p => ({
        tanggal: p.date || '',
        nama_item: p.name || '',
        stok: Number(p.stock)||0,
        item_dijual: Number(p.forSale)||0,
        hpp: Number(p.cost)||0,
        harga_jual: Number(p.price)||0,
        terjual: Number(p.sold)||0,
        catatan: p.note || '',
      })),
    };
    // Use no-cors friendly mode: Apps Script web apps often need this when called from browser.
    // We send as text/plain to avoid preflight issues.
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    console.warn('pushInventoryToSheet failed', e);
  }
}

async function pushTransactionToSheet(tx) {
  const url = (SETTINGS.sheetWebhookUrl || '').trim();
  if (!url) return;
  try {
    const payload = {
      type: 'transaction',
      store: SETTINGS.storeName || '',
      exportedAt: nowISO(),
      transaction: tx,
    };
    await fetch(url, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    console.warn('pushTransactionToSheet failed', e);
  }
}
