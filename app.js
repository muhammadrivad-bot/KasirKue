/**
 * KasirKu — POS & Inventori (single-file app, no build)
 * Data: localStorage + optional Google Sheet sync (Apps Script Web App / CSV).
 */
const DB_KEY='kasirku_db_v1', SETTINGS_KEY='kasirku_settings_v1', HELD_KEY='kasirku_held_v1';
const fmtIDR=(n)=>'Rp '+(Number(n)||0).toLocaleString('id-ID');
const fmtNum=(n)=>(Number(n)||0).toLocaleString('id-ID');
const todayISO=()=>{const d=new Date();const o=d.getTimezoneOffset();return new Date(d.getTime()-o*60000).toISOString().slice(0,10);};
const nowISO=()=>new Date().toISOString();
const uid=(p='id')=>p+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8);
const txId=()=>{const d=new Date();const p=(x)=>String(x).padStart(2,'0');const stamp=`${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;return `TRX-${stamp}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;};
const escapeHtml=(s)=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const parseNumber=(v)=>{if(v===null||v===undefined||v==='')return 0;if(typeof v==='number')return isFinite(v)?v:0;let s=String(v).trim().replace(/[^0-9,.,\-]/g,'');if(!s||s==='-'||s==='.'||s===',')return 0;if(s.includes('.')&&s.includes(','))s=s.replace(/\./g,'').replace(',','.');else if(s.includes(',')&&!s.includes('.')){const parts=s.split(',');s=(parts.length===2&&parts[1].length<=2)?s.replace(',','.'):s.replace(/,/g,'');}else{const parts=s.split('.');if(parts.length>2)s=s.replace(/\./g,'');else if(parts.length===2&&parts[1].length===3&&parts[0].length<=3)s=s.replace(/\./g,'');}const n=Number(s);return isFinite(n)?n:0;};
const fmtDateID=(iso)=>{if(!iso)return '-';const d=new Date(iso);if(isNaN(d))return String(iso);return d.toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'});};
const fmtDateTimeID=(iso)=>{if(!iso)return '-';const d=new Date(iso);if(isNaN(d))return String(iso);return d.toLocaleString('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});};
const monthKey=(d)=>{const dt=new Date(d);return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}`;};
const debounce=(fn,ms=250)=>{let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>fn(...a),ms);};};
const clone=(o)=>JSON.parse(JSON.stringify(o));
function toast(msg,type='info'){const w=document.getElementById('toastWrap');const el=document.createElement('div');el.className=`toast ${type}`;el.textContent=msg;w.appendChild(el);setTimeout(()=>el.remove(),3000);} 
function downloadBlob(filename,content,mime){const blob=new Blob([content],{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);} 
function csvEscape(v){const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}

function loadJSON(key,fallback){try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw):fallback;}catch(e){return fallback;}}
function saveJSON(key,val){localStorage.setItem(key,JSON.stringify(val));}
function getDefaultSettings(){return{storeName:'Kedai Sari Enak',storeAddress:'',lowStockThreshold:5,sheetCsvUrl:'https://docs.google.com/spreadsheets/d/1373xnOyE8Q8_cne2B7LRv06lRCKA_suCQ0Fevfsmx_E/export?format=csv&gid=0',sheetWebhookUrl:'https://script.google.com/macros/s/AKfycbw4h-fm1GcGN-xUUFBYf7zBIgEHotiXyEf9aB4Sv6x3zSQ6fvsT-068QPj7QmaW6PVq/exec'};}
function loadSettings(){const s=loadJSON(SETTINGS_KEY,null);let merged=s&&typeof s==='object'?{...getDefaultSettings(),...s}:getDefaultSettings();if(!merged.sheetCsvUrl)merged.sheetCsvUrl=getDefaultSettings().sheetCsvUrl;if(!merged.sheetWebhookUrl)merged.sheetWebhookUrl=getDefaultSettings().sheetWebhookUrl;let changed=false;try{const p=new URLSearchParams(location.search);const webapp=(p.get('webapp')||p.get('api')||p.get('webhook')||'').trim();const sheet=(p.get('sheet')||p.get('csv')||'').trim();if(webapp&&webapp!==merged.sheetWebhookUrl){merged.sheetWebhookUrl=webapp;changed=true;}if(sheet&&sheet!==merged.sheetCsvUrl){merged.sheetCsvUrl=sheet;changed=true;}}catch(e){}// migrate older broken default: if webhook exists but csv is old default export url, clear csv to avoid false "CSV kosong" path
const defCsv=getDefaultSettings().sheetCsvUrl; if(merged.sheetWebhookUrl && merged.sheetCsvUrl===defCsv){ merged.sheetCsvUrl=''; changed=true; }
// migrate old default store name
if((merged.storeName||'').trim()==='Toko Saya'){ merged.storeName=getDefaultSettings().storeName; changed=true; }
if(changed || !s || typeof s!=='object') saveJSON(SETTINGS_KEY,merged); return merged;}
function saveSettings(){saveJSON(SETTINGS_KEY,SETTINGS);}
function loadDB(){const db=loadJSON(DB_KEY,null);if(db&&Array.isArray(db.inventory)&&Array.isArray(db.transactions))return db;const fresh={inventory:[],transactions:[]};saveJSON(DB_KEY,fresh);return fresh;}
function saveDB(){saveJSON(DB_KEY,DB);}
function loadHeld(){const h=loadJSON(HELD_KEY,null);return Array.isArray(h)?h:[];}
function saveHeld(){saveJSON(HELD_KEY,HELD);}

let DB=loadDB();
let SETTINGS=loadSettings();
let HELD=loadHeld();
let cart=[]; // {productId,name,price,cost,qty,stockMax}
let activePayMethod='Tunai';
let salesChart=null, topProductsChart=null, paymentChart=null;
let editingInventoryId=null;
let currentSalesRange='weekly';
const $=(id)=>document.getElementById(id);
const $$=(sel,ctx=document)=>Array.from(ctx.querySelectorAll(sel));

/* ---------- Init ---------- */
document.addEventListener('DOMContentLoaded', () => {
  bindNavigation(); bindTopbar(); bindPOS(); bindInventory(); bindTransactions(); bindSettings(); bindModals();
  applySettingsToUI(); setDefaultDates(); refreshAll(); setSalesRange('weekly');
  autoSyncFromSheet();
  // Sinkron berkala agar Dashboard tetap sama antar device tanpa refresh manual
  setInterval(autoSyncFromSheet, 30000);
});
function setDefaultDates(){ const t=todayISO(); if($('invDate')) $('invDate').value=t; if($('copyTargetDate')) $('copyTargetDate').value=t; updateInvDateInfo(); }
function updateInvDateInfo(){ const el=$('invDateInfo'); if(!el) return; const d=$('invDate')?.value||todayISO(); const isToday=d===todayISO(); el.textContent=isToday ? 'Stok hari baru mulai dari 0. Isi stok yang tersedia hari ini.' : `Mengisi stok untuk ${fmtDateID(d)}. Stok yang diisi otomatis bisa dijual.`; }
function refreshAll(){ renderDashboard(); renderProductGrid(); renderCart(); renderInventoryTable(); renderTransactionsTable(); renderHeldBadge(); updateHeaderDate(); syncSettingsForm(); }
function updateHeaderDate(){ const d=new Date(); const f=d.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); $('headerDate').textContent=f; $('sidebarDate').textContent=f; $('footerYear').textContent=d.getFullYear(); }

/* ---------- Navigation ---------- */
const PAGE_META={dashboard:{title:'Dashboard',eyebrow:'Ringkasan bisnis'},pos:{title:'Kasir / POS',eyebrow:'Point of Sale'},inventory:{title:'Input Barang',eyebrow:'Stok & harga per tanggal'},transactions:{title:'Riwayat Transaksi',eyebrow:'Transaksi selesai'},settings:{title:'Pengaturan & Data',eyebrow:'Konfigurasi toko & integrasi'}};
function bindNavigation(){
  $$('.nav-item[data-page]').forEach(btn=>btn.addEventListener('click',()=>{navigateTo(btn.dataset.page); closeSidebar();}));
  const overlay=document.createElement('div'); overlay.className='sidebar-overlay'; overlay.id='sidebarOverlay'; overlay.addEventListener('click',closeSidebar); document.body.appendChild(overlay);
  $('mobileMenuBtn').addEventListener('click',()=>{const sb=document.querySelector('.sidebar'); const open=sb.classList.toggle('open'); overlay.classList.toggle('show',open);});
}
function closeSidebar(){document.querySelector('.sidebar').classList.remove('open'); const o=$('sidebarOverlay'); if(o) o.classList.remove('show');}
function navigateTo(page){ $$('.nav-item[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page)); $$('.page').forEach(p=>p.classList.toggle('active',p.id===`page-${page}`)); const m=PAGE_META[page]||{title:page,eyebrow:''}; $('pageTitle').textContent=m.title; $('pageEyebrow').textContent=m.eyebrow; if(page==='dashboard') renderDashboard(); if(page==='pos'){renderProductGrid(); renderCart();} if(page==='inventory') renderInventoryTable(); if(page==='transactions') renderTransactionsTable(); if(page==='settings') syncSettingsForm(); window.scrollTo({top:0,behavior:'smooth'}); }
function bindTopbar(){ $('quickPosBtn').addEventListener('click',()=>navigateTo('pos')); }

/* ---------- Dashboard ---------- */
function getTodayTx(){ const t=todayISO(); return DB.transactions.filter(tx=>tx.status==='done' && ((tx.dateKey||'')===t || (tx.date||'').slice(0,10)===t)); }
function buildDelta(current,prev,label){ if(!prev && !current) return `<span class="muted">Belum ada data ${label}</span>`; if(!prev) return `<span class="up">▲ Baru</span> <span class="muted">${label}</span>`; const diff=((current-prev)/prev)*100; if(Math.abs(diff)<0.5) return `<span class="muted">Stabil ${label}</span>`; const cls=diff>0?'up':'down'; const arr=diff>0?'▲':'▼'; return `<span class="${cls}">${arr} ${Math.abs(diff).toFixed(1)}%</span> <span class="muted">${label}</span>`; }
function renderDashboard(){
  const today=getTodayTx(); const omzet=today.reduce((s,tx)=>s+(Number(tx.total)||0),0); const count=today.length; const avg=count?omzet/count:0;
  const sold=today.reduce((s,tx)=>s+tx.items.reduce((a,i)=>a+(Number(i.qty)||0),0),0);
  const cogs=today.reduce((s,tx)=>s+tx.items.reduce((a,i)=>a+((Number(i.cost)||0)*(Number(i.qty)||0)),0),0);
  const profit=omzet-cogs; const margin=omzet>0?(profit/omzet)*100:0;
  $('kpiOmzet').textContent=fmtIDR(omzet); $('kpiTx').textContent=fmtNum(count); $('kpiAvg').textContent=fmtIDR(Math.round(avg));
  $('kpiSold').textContent=fmtNum(sold); $('kpiProfit').textContent=fmtIDR(profit); $('kpiMargin').textContent=(margin?margin.toFixed(1):'0')+'%';
  const y=new Date(); y.setDate(y.getDate()-1); const yk=y.toISOString().slice(0,10);
  const yTx=DB.transactions.filter(tx=>tx.status==='done' && ((tx.dateKey||'')===yk || (tx.date||'').slice(0,10)===yk));
  $('kpiOmzetNote').innerHTML=buildDelta(omzet,yTx.reduce((s,t)=>s+(Number(t.total)||0),0),'vs kemarin');
  $('kpiTxNote').innerHTML=buildDelta(count,yTx.length,'vs kemarin');
  renderLowStock(); renderPaymentSummary(today); renderTopProducts(); renderSalesChart(currentSalesRange);
}
function renderLowStock(){ const threshold=Number(SETTINGS.lowStockThreshold??5); const items=DB.inventory.map(p=>({...p,stock:Number(p.stock)||0})).filter(p=>p.stock<=threshold).sort((a,b)=>a.stock-b.stock).slice(0,8);
  $('lowStockCount').textContent=String(items.length);
  const wrap=$('lowStockList');
  if(!items.length){ wrap.innerHTML=`<div class="empty-state"><div class="empty-icon">✅</div><p>Semua stok aman.<br><span class="muted">Tidak ada produk di bawah batas stok.</span></p></div>`; return; }
  wrap.innerHTML=items.map(p=>{const out=p.stock<=0; return `<div class="low-stock-item"><div style="min-width:0;"><p class="low-stock-name">${escapeHtml(p.name)}</p><p class="low-stock-meta">Stok awal: ${fmtNum(p.forSale||p.stock)} · ${fmtDateID(p.date)}</p></div><span class="stock-pill ${out?'stock-pill-out':'stock-pill-low'}">${out?'Habis':`Sisa ${fmtNum(p.stock)}`}</span></div>`;}).join('');
}
function renderPaymentSummary(todayTx){ const methods=['Tunai','Transfer Bank','QRIS']; const colors=['#1F8F6A','#5B8FF3','#F2A33A']; const totals={Tunai:0,'Transfer Bank':0,QRIS:0};
  todayTx.forEach(tx=>{const m=totals[tx.method]!==undefined?tx.method:'Tunai'; totals[m]+=Number(tx.total)||0;}); const grand=methods.reduce((s,m)=>s+totals[m],0);
  $('paymentLegend').innerHTML=methods.map((m,i)=>{const v=totals[m]; const pct=grand>0?(v/grand*100):0; return `<div class="legend-row"><span class="legend-dot" style="background:${colors[i]}"></span><span class="legend-name">${m}</span><span class="legend-val">${pct.toFixed(0)}% <span class="legend-amt">${fmtIDR(v)}</span></span></div>`;}).join('')+`<div style="margin-top:8px;padding-top:12px;border-top:1px solid #EEF1F0;font-size:0.74rem;color:#6B7C76;display:flex;justify-content:space-between;"><span>Total hari ini</span><strong style="color:#1A2B25;">${fmtIDR(grand)}</strong></div>`;
  const has=methods.some(m=>totals[m]>0); const data=has?methods.map(m=>totals[m]):[1,1,1]; const bg=has?colors:['#E6ECEA','#EDF1EF','#F3F6F5'];
  const ctx=$('paymentChart').getContext('2d');
  if(paymentChart){ paymentChart.data.datasets[0].data=data; paymentChart.data.datasets[0].backgroundColor=bg; paymentChart.update(); }
  else { paymentChart=new Chart(ctx,{type:'doughnut',data:{labels:methods,datasets:[{data,backgroundColor:bg,borderWidth:0,hoverOffset:4,spacing:2,borderRadius:4}]},options:{responsive:true,maintainAspectRatio:false,cutout:'72%',plugins:{legend:{display:false},tooltip:{enabled:has,callbacks:{label:(c)=>` ${c.label}: ${fmtIDR(c.raw)}`}}}}}); }
}
function renderTopProducts(){ const map=new Map(); DB.transactions.filter(t=>t.status==='done').forEach(tx=>{(tx.items||[]).forEach(it=>{const k=it.productId||it.name; const prev=map.get(k)||{name:it.name,qty:0,revenue:0}; prev.qty+=Number(it.qty)||0; prev.revenue+=(Number(it.qty)||0)*(Number(it.price)||0); prev.name=it.name||prev.name; map.set(k,prev);});});
  const top=Array.from(map.values()).sort((a,b)=>b.qty-a.qty).slice(0,10);
  $('topProductsBody').innerHTML=top.length?top.map((p,i)=>`<tr><td class="td-muted" style="width:36px;">${i+1}</td><td class="td-name">${escapeHtml(p.name)}</td><td class="td-num">${fmtNum(p.qty)}</td><td class="td-num">${fmtIDR(p.revenue)}</td></tr>`).join(''):`<tr class="empty-row"><td colspan="4">Belum ada data penjualan. Transaksi yang selesai akan muncul di sini.</td></tr>`;
  const labels=top.length?top.map(p=>p.name.length>18?p.name.slice(0,18)+'…':p.name):['Belum ada data']; const values=top.length?top.map(p=>p.qty):[0];
  const cfg={type:'bar',data:{labels,datasets:[{label:'Unit terjual',data:values,backgroundColor:'#7CC9AF',hoverBackgroundColor:'#1F8F6A',borderRadius:6,borderSkipped:false,barPercentage:0.6,categoryPercentage:0.7}]},options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:(c)=>` ${fmtNum(c.raw)} unit`}}},scales:{x:{beginAtZero:true,grid:{color:'#EDF1EF',drawBorder:false},ticks:{color:'#7A8A84',font:{size:11},precision:0},border:{display:false}},y:{grid:{display:false,drawBorder:false},ticks:{color:'#4E5F59',font:{size:11,weight:'500'}},border:{display:false}}}}};
  const ctx=$('topProductsChart').getContext('2d'); if(topProductsChart){topProductsChart.data=cfg.data;topProductsChart.options=cfg.options;topProductsChart.update();} else topProductsChart=new Chart(ctx,cfg);
}

/* ---------- Sales chart ---------- */
function setSalesRange(range){ currentSalesRange=range; $$('#salesRangeTabs .seg-btn').forEach(b=>b.classList.toggle('active', b.dataset.range===range)); renderSalesChart(range); }
function renderSalesChart(range){
  const done=DB.transactions.filter(tx=>tx.status==='done');
  let labels=[], values=[];
  if(range==='daily'){ const days=[]; for(let i=13;i>=0;i--){ const d=new Date(); d.setDate(d.getDate()-i); const key=d.toISOString().slice(0,10); days.push({key,label:d.toLocaleDateString('id-ID',{day:'2-digit',month:'short'})}); } const map=new Map(days.map(d=>[d.key,0])); done.forEach(tx=>{const k=tx.dateKey||(tx.date||'').slice(0,10); if(map.has(k)) map.set(k,map.get(k)+(Number(tx.total)||0));}); labels=days.map(d=>d.label); values=days.map(d=>map.get(d.key)); }
  else if(range==='weekly'){ const now=new Date(); const day=(now.getDay()+6)%7; const curMon=new Date(now); curMon.setDate(now.getDate()-day); curMon.setHours(0,0,0,0); const weeks=[]; for(let i=7;i>=0;i--){ const m=new Date(curMon); m.setDate(curMon.getDate()-i*7); const end=new Date(m); end.setDate(m.getDate()+7); weeks.push({label:m.toLocaleDateString('id-ID',{day:'2-digit',month:'short'}),start:new Date(m),end}); } values=weeks.map(()=>0); done.forEach(tx=>{const dt=new Date(tx.date||tx.dateKey); if(isNaN(dt))return; for(let i=0;i<weeks.length;i++){ if(dt>=weeks[i].start && dt<weeks[i].end){ values[i]+=Number(tx.total)||0; break; } } }); labels=weeks.map(w=>w.label); }
  else { const months=[]; const now=new Date(); for(let i=11;i>=0;i--){ const d=new Date(now.getFullYear(),now.getMonth()-i,1); months.push({key:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`,label:d.toLocaleDateString('id-ID',{month:'short',year:'2-digit'})}); } const map=new Map(months.map(m=>[m.key,0])); done.forEach(tx=>{const dt=new Date(tx.date||tx.dateKey); if(isNaN(dt))return; const k=monthKey(dt); if(map.has(k)) map.set(k,map.get(k)+(Number(tx.total)||0)); }); labels=months.map(m=>m.label); values=months.map(m=>map.get(m.key)); }
  const ctx=$('salesChart').getContext('2d'); const grad=ctx.createLinearGradient(0,0,0,320); grad.addColorStop(0,'rgba(31,143,106,0.28)'); grad.addColorStop(1,'rgba(31,143,106,0.0)');
  const cfg={type:'line',data:{labels,datasets:[{label:'Omzet',data:values,borderColor:'#1F8F6A',backgroundColor:grad,borderWidth:2.5,pointRadius:3,pointHoverRadius:5,pointBackgroundColor:'#1F8F6A',pointBorderColor:'#FFFFFF',pointBorderWidth:2,fill:true,tension:0.4}]},options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{display:false},tooltip:{backgroundColor:'#1A2B25',padding:10,displayColors:false,callbacks:{label:(c)=>` Omzet: ${fmtIDR(c.raw)}`}}},scales:{x:{grid:{display:false,drawBorder:false},ticks:{color:'#7A8A84',font:{size:11},maxRotation:0},border:{display:false}},y:{beginAtZero:true,grid:{color:'#EDF1EF',drawBorder:false},ticks:{color:'#7A8A84',font:{size:11},callback:(v)=>{if(v>=1000000)return 'Rp '+(v/1000000).toFixed(1).replace(/\.0$/,'')+'jt'; if(v>=1000)return 'Rp '+(v/1000).toFixed(0)+'rb'; return 'Rp '+v;}},border:{display:false}}}}};
  if(salesChart){salesChart.data=cfg.data; salesChart.options=cfg.options; salesChart.update();} else salesChart=new Chart(ctx,cfg);
}

/* ---------- POS ---------- */
function bindPOS(){
  $('posSearch').addEventListener('input',debounce(renderProductGrid,150));
  $$('#payMethods .pay-method').forEach(label=>{ const radio=label.querySelector('input[type="radio"]'); label.addEventListener('click',()=>{ if(radio) radio.checked=true; setPayMethod(radio?radio.value:'Tunai'); }); radio.addEventListener('change',()=>setPayMethod(radio.value)); });
  $('cashReceived').addEventListener('input',updateChange);
  $('btnPay').addEventListener('click',handlePay);
  const topPay=$('btnPayTop'); if(topPay) topPay.addEventListener('click',()=>{ if(!cart.length){toast('Keranjang masih kosong','warn'); return;} const pay=$('btnPay'); if(pay) pay.scrollIntoView({behavior:'smooth',block:'center'}); setTimeout(()=>{ if(activePayMethod==='Tunai'){ const cr=$('cashReceived'); if(cr && !cr.value) cr.focus(); } else { pay.focus(); } }, 250); });
  $('btnHoldCart').addEventListener('click',holdCurrentCart);
  $('btnClearCart').addEventListener('click',()=>{ if(!cart.length) return; confirmDialog('Kosongkan keranjang?','Semua item di keranjang akan dihapus.',()=>{cart=[];renderCart();toast('Keranjang dikosongkan');}); });
  $('btnResumeHeld').addEventListener('click',openHeldModal);
  $$('#salesRangeTabs .seg-btn').forEach(btn=>btn.addEventListener('click',()=>setSalesRange(btn.dataset.range)));
}
function getAvailableProducts(){
  const today=todayISO();
  const todays=DB.inventory.filter(p=>(p.date||'')===today).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  return todays;
}
function productThumb(name){ const palette=[{bg:'#F2EAE6',icon:'☕'},{bg:'#EEF2E6',icon:'🥤'},{bg:'#F6EEE3',icon:'🍞'},{bg:'#EAF1F1',icon:'🧋'},{bg:'#F2ECEF',icon:'🍰'},{bg:'#EDF2EA',icon:'🥐'}]; let hash=0; for(let i=0;i<name.length;i++) hash=name.charCodeAt(i)+((hash<<5)-hash); const pick=palette[Math.abs(hash)%palette.length]; const words=name.trim().split(/\s+/).filter(Boolean); const initials=((words[0]?.[0]||'P')+(words[1]?.[0]||words[0]?.[1]||'')).toUpperCase(); return {...pick,initials}; }
function renderProductGrid(){
  const q=($('posSearch').value||'').trim().toLowerCase(); let products=getAvailableProducts(); if(q) products=products.filter(p=>(p.name||'').toLowerCase().includes(q)||(p.sku||'').toLowerCase().includes(q));
  $('posProductCount').textContent=`${products.length} produk`;
  const grid=$('productGrid');
  if(!products.length){ grid.innerHTML=`<div class="empty-state" style="grid-column:1/-1;padding:60px 20px;"><div class="empty-icon">📦</div><p style="font-weight:650;color:#5C6D67;margin-bottom:6px;">Belum ada stok untuk hari ini</p><p>Mulai hari baru dengan stok 0. Buka menu <strong>Input Barang</strong> untuk mengisi stok hari ini, atau gunakan <strong>Salin dari Tanggal</strong> lalu sesuaikan stok.</p></div>`; return; }
  grid.innerHTML=products.map(p=>{ const stock=Number(p.stock)||0; const out=stock<=0; const low=!out && stock<=Number(SETTINGS.lowStockThreshold||5); const th=productThumb(p.name||'P'); const stockLabel=out?'<span class="product-stock out">Stok habis</span>':(low?`<span class="product-stock low">Sisa ${fmtNum(stock)}</span>`:`<span class="product-stock">Stok ${fmtNum(stock)}</span>`); return `
    <div class="product-card ${out?'out-of-stock':''}" data-product-id="${escapeHtml(p.id)}" role="button" tabindex="0">
      <div class="product-thumb" style="background:${th.bg};"><span>${escapeHtml(th.initials)}</span><span class="thumb-icon">${th.icon}</span></div>
      <p class="product-category">${escapeHtml(p.date?fmtDateID(p.date):'Produk')}</p>
      <p class="product-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</p>
      <div class="product-bottom"><div><p class="product-price">${fmtIDR(p.price)}</p>${stockLabel}</div><div class="product-add" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg></div></div>
    </div>`; }).join('');
  $$('#productGrid .product-card').forEach(card=>{ const handler=()=>{ const p=DB.inventory.find(x=>x.id===card.dataset.productId); if(!p) return; if((Number(p.stock)||0)<=0){toast('Stok produk ini habis','warn'); return;} addToCart(p); }; card.addEventListener('click',handler); card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();handler();}}); });
}
function addToCart(product){ const stock=Number(product.stock)||0; const ex=cart.find(i=>i.productId===product.id); const cur=ex?ex.qty:0; if(cur+1>stock){toast(`Stok ${product.name} tidak cukup (tersisa ${stock})`,'warn'); return;} if(ex) ex.qty+=1; else cart.push({productId:product.id,name:product.name,price:Number(product.price)||0,cost:Number(product.cost)||0,qty:1,stockMax:stock}); renderCart(); const b=$('cartBadge'); b.style.transform='scale(1.25)'; setTimeout(()=>b.style.transform='',150); }
function updateCartQty(productId,delta){ const item=cart.find(i=>i.productId===productId); if(!item) return; const next=item.qty+delta; if(next<=0){cart=cart.filter(i=>i.productId!==productId); renderCart(); return;} const p=DB.inventory.find(x=>x.id===productId); const max=p?(Number(p.stock)||0):item.stockMax; if(next>max){toast(`Stok tidak cukup (maks ${max})`,'warn'); return;} item.qty=next; item.stockMax=max; renderCart(); }
function removeFromCart(productId){ cart=cart.filter(i=>i.productId!==productId); renderCart(); }
function cartTotals(){ const subtotal=cart.reduce((s,i)=>s+i.price*i.qty,0); return {subtotal,total:subtotal,count:cart.reduce((s,i)=>s+i.qty,0)}; }
function renderCart(){
  const {subtotal,total,count}=cartTotals();
  $('cartMeta').textContent=`${count} item`; $('cartSubtotal').textContent=fmtIDR(subtotal); $('cartTotal').textContent=fmtIDR(total); $('btnPayAmount').textContent=fmtIDR(total); const topAmt=$('btnPayTopAmount'); if(topAmt) topAmt.textContent=fmtIDR(total); const topBtn=$('btnPayTop'); if(topBtn) topBtn.disabled = count===0;
  const badge=$('cartBadge'); badge.textContent=String(count); badge.style.display=count===0?'none':'inline-flex';
  const wrap=$('cartItems');
  if(!cart.length){ wrap.innerHTML=`<div class="cart-empty" id="cartEmpty"><div class="cart-empty-icon"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M6 6h15l-1.5 9h-13z"/><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M6 6L5 3H2"/></svg></div><p class="cart-empty-title">Keranjang kosong</p><p class="cart-empty-sub">Klik produk untuk menambahkannya ke transaksi</p></div>`; }
  else { wrap.innerHTML=cart.map(item=>`<div class="cart-line"><div class="cart-line-info"><p class="cart-line-name">${escapeHtml(item.name)}</p><p class="cart-line-price">${fmtIDR(item.price)}</p></div><div class="cart-line-controls"><button class="qty-btn" data-action="dec" data-id="${escapeHtml(item.productId)}" aria-label="Kurangi">−</button><span class="qty-val">${item.qty}</span><button class="qty-btn" data-action="inc" data-id="${escapeHtml(item.productId)}" aria-label="Tambah">+</button></div><div class="cart-line-total">${fmtIDR(item.price*item.qty)}</div><button class="cart-line-remove" data-action="remove" data-id="${escapeHtml(item.productId)}" aria-label="Hapus item"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>`).join('');
    wrap.querySelectorAll('[data-action="dec"]').forEach(b=>b.addEventListener('click',()=>updateCartQty(b.dataset.id,-1)));
    wrap.querySelectorAll('[data-action="inc"]').forEach(b=>b.addEventListener('click',()=>updateCartQty(b.dataset.id,1)));
    wrap.querySelectorAll('[data-action="remove"]').forEach(b=>b.addEventListener('click',()=>removeFromCart(b.dataset.id)));
  }
  syncQuickCash(total); updateChange();
}
function syncQuickCash(total){ const wrap=$('quickCash'); if(total<=0){wrap.innerHTML=''; return;} const s=new Set([total, Math.ceil(total/1000)*1000, Math.ceil(total/5000)*5000, Math.ceil(total/10000)*10000, Math.ceil(total/50000)*50000, 50000,100000]); const list=Array.from(s).filter(n=>n>0&&n>=total).sort((a,b)=>a-b).slice(0,4); wrap.innerHTML=list.map(n=>`<button type="button" class="chip-btn" data-cash="${n}">${n===total?'Uang Pas':fmtIDR(n)}</button>`).join(''); wrap.querySelectorAll('[data-cash]').forEach(b=>b.addEventListener('click',()=>{ $('cashReceived').value=b.dataset.cash; updateChange(); })); }

/* ---------- Payment ---------- */
function setPayMethod(method){ activePayMethod=method; $$('#payMethods .pay-method').forEach(label=>{const radio=label.querySelector('input[type="radio"]'); const on=radio&&radio.value===method; label.classList.toggle('active',on); if(radio) radio.checked=on;}); const cash=method==='Tunai'; $('cashBlock').style.display=cash?'flex':'none'; $('noncashBlock').style.display=cash?'none':'flex'; updateChange(); }
function getCashReceived(){ return parseNumber($('cashReceived').value); }
function updateChange(){ const {total}=cartTotals(); if(activePayMethod!=='Tunai'){ $('changeValue').textContent=fmtIDR(0); $('changeValue').classList.remove('negative'); return; } const received=getCashReceived(); const change=received-total; if(received===0 && total>0){ $('changeValue').textContent=fmtIDR(0); $('changeValue').classList.remove('negative'); } else { $('changeValue').textContent=fmtIDR(Math.max(0,change)); $('changeValue').classList.toggle('negative', change<0 && total>0); } }

function handlePay(){
  if(!cart.length){toast('Keranjang masih kosong','warn'); return;}
  const {total}=cartTotals(); if(total<=0){toast('Total transaksi tidak valid','error'); return;}
  for(const item of cart){ const p=DB.inventory.find(x=>x.id===item.productId); const stock=p?(Number(p.stock)||0):0; if(!p){toast(`Produk "${item.name}" tidak ditemukan di database`,'error'); return;} if(item.qty>stock){toast(`Stok ${item.name} tidak cukup (tersisa ${stock})`,'warn'); renderCart(); return;} }
  const method=activePayMethod; let received=total, change=0;
  if(method==='Tunai'){ received=getCashReceived(); if(received<total){toast('Uang diterima kurang dari total','warn'); $('cashReceived').focus(); return;} change=received-total; } else { received=total; change=0; }
  const now=new Date();
  const customerName=(($('customerName')?.value||'').trim());
  const refNote=(($('paymentRef')?.value||'').trim());
  const noteParts=[]; if(customerName) noteParts.push(`Pelanggan: ${customerName}`); if(refNote) noteParts.push(refNote);
  const tx={ id:txId(), date:now.toISOString(), dateKey:todayISO(), customerName, items:cart.map(i=>({productId:i.productId,name:i.name,qty:i.qty,price:i.price,cost:i.cost,subtotal:i.qty*i.price})), total, method, received, change, status:'done', note: noteParts.join(' | ') };
  tx.items.forEach(it=>{ const p=DB.inventory.find(x=>x.id===it.productId); if(p){ p.stock=Math.max(0,(Number(p.stock)||0)-it.qty); p.sold=(Number(p.sold)||0)+it.qty; p.updatedAt=nowISO(); } });
  DB.transactions.unshift(tx); saveDB();
  const completed=clone(tx);
  cart=[]; $('cashReceived').value=''; $('paymentRef').value=''; if($('customerName')) $('customerName').value='';
  renderCart(); renderProductGrid(); renderDashboard(); renderTransactionsTable(); renderInventoryTable();
  showReceipt(completed); toast('Transaksi berhasil disimpan','success');
  pushInventoryToSheet().catch(()=>{}); pushTransactionToSheet(completed).catch(()=>{});
}

/* ---------- Hold / Resume ---------- */
function holdCurrentCart(){ if(!cart.length){toast('Keranjang kosong, tidak ada yang ditahan','warn'); return;} const {total,count}=cartTotals(); HELD.unshift({id:uid('hold'),heldAt:nowISO(),items:clone(cart),total,count,payMethod:activePayMethod,cashReceived:$('cashReceived').value||'',note:$('paymentRef').value||''}); saveHeld(); cart=[]; $('cashReceived').value=''; $('paymentRef').value=''; renderCart(); renderHeldBadge(); toast('Transaksi ditahan','success'); }
function renderHeldBadge(){ const c=HELD.length; $('heldCount').textContent=String(c); $('heldBar').style.display=c>0?'block':'none'; }
function openHeldModal(){ renderHeldList(); openModal('heldModal'); }
function renderHeldList(){ const wrap=$('heldList'); if(!HELD.length){wrap.innerHTML=`<div class="empty-state"><p>Tidak ada transaksi yang ditahan.</p></div>`; return;} wrap.innerHTML=HELD.map(h=>{ const names=h.items.map(i=>`${i.name} x${i.qty}`).slice(0,3).join(', '); const more=h.items.length>3?` +${h.items.length-3} lainnya`:''; return `<div class="held-item"><div class="held-item-info"><p class="held-item-title">${fmtIDR(h.total)} <span style="font-weight:500;color:#6B7C76;">· ${h.count} item</span></p><p class="held-item-meta">${fmtDateTimeID(h.heldAt)} · ${escapeHtml(names+more)}</p></div><div class="held-item-actions"><button class="btn-ghost btn-sm" data-held-action="resume" data-held-id="${h.id}">Lanjutkan</button><button class="btn-ghost btn-sm danger-text" data-held-action="delete" data-held-id="${h.id}">Hapus</button></div></div>`; }).join('');
  wrap.querySelectorAll('[data-held-action="resume"]').forEach(b=>b.addEventListener('click',()=>resumeHeld(b.dataset.heldId)));
  wrap.querySelectorAll('[data-held-action="delete"]').forEach(b=>b.addEventListener('click',()=>{ const id=b.dataset.heldId; confirmDialog('Hapus transaksi ditahan?','Transaksi yang ditahan ini akan dihapus permanen.',()=>{ HELD=HELD.filter(h=>h.id!==id); saveHeld(); renderHeldBadge(); renderHeldList(); toast('Transaksi ditahan dihapus'); }); }));
}
function resumeHeld(id){ const h=HELD.find(x=>x.id===id); if(!h) return; const doResume=()=>{ cart=clone(h.items).map(item=>{ const p=DB.inventory.find(x=>x.id===item.productId); if(!p) return null; item.stockMax=Number(p.stock)||0; item.price=Number(p.price)||0; item.cost=Number(p.cost)||0; item.name=p.name; item.qty=Math.min(item.qty,item.stockMax); return item; }).filter(Boolean).filter(i=>i.qty>0); setPayMethod(h.payMethod||'Tunai'); $('cashReceived').value=h.cashReceived||''; $('paymentRef').value=h.note||''; HELD=HELD.filter(x=>x.id!==id); saveHeld(); renderHeldBadge(); renderCart(); closeModal('heldModal'); toast('Transaksi dilanjutkan'); };
  if(cart.length>0) confirmDialog('Ganti keranjang saat ini?','Keranjang aktif akan diganti dengan transaksi yang dipilih.',doResume); else doResume(); }

/* ---------- Receipt / Modals ---------- */
function showReceipt(tx){ $('rStore').textContent=SETTINGS.storeName||'Kedai Sari Enak'; $('rAddr').textContent=SETTINGS.storeAddress||''; $('rStoreFoot').textContent=SETTINGS.storeName||'KasirKu'; $('rId').textContent=tx.id; $('rDate').textContent=fmtDateTimeID(tx.date); $('rMethod').textContent=tx.method; $('rTotal').textContent=fmtIDR(tx.total); $('rCash').textContent=fmtIDR(tx.received); $('rChange').textContent=fmtIDR(tx.change); const cash=tx.method==='Tunai'; $('rCashRow').style.display=cash?'flex':'none'; $('rChangeRow').style.display=cash?'flex':'none'; const cust=(tx.customerName||'').trim(); const custRow=$('rCustomerRow'); if(custRow){ custRow.style.display=cust?'flex':'none'; const rc=$('rCustomer'); if(rc) rc.textContent=cust; }
  $('rItems').innerHTML=(tx.items||[]).map(it=>`<div class="receipt-item"><div><p class="receipt-item-name">${escapeHtml(it.name)}</p><p class="receipt-item-qty">${it.qty} x ${fmtIDR(it.price)}</p></div><div class="receipt-item-price">${fmtIDR(it.subtotal)}</div></div>`).join(''); openModal('receiptModal'); }
function bindModals(){
  $('btnCloseReceipt').addEventListener('click',()=>closeModal('receiptModal'));
  $('btnNewTx').addEventListener('click',()=>{closeModal('receiptModal'); navigateTo('pos');});
  $('btnPrintReceipt').addEventListener('click',()=>window.print());
  $('btnCloseHeld').addEventListener('click',()=>closeModal('heldModal'));
  $$('.modal-overlay').forEach(ov=>ov.addEventListener('click',(e)=>{ if(e.target===ov && ov.id!=='receiptModal') closeModal(ov.id); }));
  $('confirmCancel').addEventListener('click',()=>closeModal('confirmModal'));
}
function openModal(id){ $(id).classList.add('show'); }
function closeModal(id){ $(id).classList.remove('show'); }
let confirmCb=null; function confirmDialog(title,msg,onOk){ $('confirmTitle').textContent=title; $('confirmMsg').textContent=msg; confirmCb=onOk; const ok=$('confirmOk'); const neu=ok.cloneNode(true); ok.parentNode.replaceChild(neu,ok); neu.id='confirmOk'; neu.addEventListener('click',()=>{ closeModal('confirmModal'); if(confirmCb) confirmCb(); confirmCb=null; }); openModal('confirmModal'); }

/* ---------- Inventory ---------- */
function bindInventory(){
  $('inventoryForm').addEventListener('submit',handleSaveInventory);
  const invDate=$('invDate'); if(invDate) invDate.addEventListener('change',()=>{updateInvDateInfo(); renderInventoryTable();});
  $('btnResetInv').addEventListener('click',resetInventoryForm);
  $('btnExportInv').addEventListener('click',exportInventoryCSV);
  $('importCsvInput').addEventListener('change',handleImportCSV);
  $('invSearch').addEventListener('input',debounce(renderInventoryTable,150));
  $('invFilterDate').addEventListener('change',renderInventoryTable);
  $('btnClearInvFilter').addEventListener('click',()=>{ $('invSearch').value=''; $('invFilterDate').value=''; renderInventoryTable(); });
  $('btnOpenCopyInv').addEventListener('click',openCopyInventoryModal);
  $('btnCloseCopyInv').addEventListener('click',()=>closeModal('copyInvModal'));
  $('btnCancelCopyInv').addEventListener('click',()=>closeModal('copyInvModal'));
  $('btnApplyCopyInv').addEventListener('click',applyCopyInventory);
  $('copySourceDate').addEventListener('change',renderCopyInventoryRows);
  $('copyTargetDate').addEventListener('change',renderCopyInventoryRows);
}
function resetInventoryForm(){ editingInventoryId=null; $('inventoryForm').reset(); $('invDate').value=todayISO(); updateInvDateInfo(); $('btnSaveInv').innerHTML=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg><span>Simpan Stok Hari Ini</span>`; }
function handleSaveInventory(e){
  e.preventDefault();
  const date=$('invDate').value; const name=($('invName').value||'').trim(); const stock=Math.max(0,Math.floor(parseNumber($('invStock').value))); const cost=Math.max(0,parseNumber($('invCost').value)); const price=Math.max(0,parseNumber($('invPrice').value)); const note=($('invNote').value||'').trim();
  const forSale = stock; // semua stok otomatis bisa dijual
  if(!date){toast('Tanggal wajib diisi','warn'); return;} if(!name){toast('Nama item wajib diisi','warn'); return;} if(price<=0){toast('Harga jual harus lebih dari 0','warn'); return;}
  if(editingInventoryId){ const p=DB.inventory.find(x=>x.id===editingInventoryId); if(p){ p.date=date; p.name=name; p.stock=stock; p.forSale=stock; p.cost=cost; p.price=price; p.note=note; p.updatedAt=nowISO(); toast('Data barang diperbarui','success'); } }
  else {
    const existingSameDay = DB.inventory.find(p=>(p.date||'')===date && (p.name||'').toLowerCase()===name.toLowerCase());
    if(existingSameDay){
      existingSameDay.stock = stock; existingSameDay.forSale = stock; existingSameDay.cost = cost; existingSameDay.price = price; existingSameDay.note = note; existingSameDay.updatedAt = nowISO();
      toast('Stok hari ini diperbarui','success');
    } else {
      DB.inventory.unshift({id:uid('p'),date,name,sku:'',stock,forSale:stock,cost,price,note,sold:0,createdAt:nowISO()});
      toast('Stok hari ini disimpan','success');
    }
  }
  saveDB(); renderInventoryTable(); renderProductGrid(); renderDashboard(); resetInventoryForm(); pushInventoryToSheet().catch(()=>{});
}
function editInventory(id){ const p=DB.inventory.find(x=>x.id===id); if(!p) return; editingInventoryId=id; $('invDate').value=p.date||todayISO(); $('invName').value=p.name||''; $('invStock').value=Number(p.stock)||0; $('invCost').value=Number(p.cost)||0; $('invPrice').value=Number(p.price)||0; $('invNote').value=p.note||''; updateInvDateInfo(); $('btnSaveInv').innerHTML=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 6 9 17l-5-5"/></svg><span>Update Stok</span>`; $('inventoryForm').scrollIntoView({behavior:'smooth',block:'start'}); $('invName').focus(); }
function deleteInventory(id){ const p=DB.inventory.find(x=>x.id===id); if(!p) return; confirmDialog('Hapus barang ini?',`"${p.name}" akan dihapus dari database. Riwayat transaksi yang sudah ada tidak berubah.`,()=>{ DB.inventory=DB.inventory.filter(x=>x.id!==id); cart=cart.filter(c=>c.productId!==id); saveDB(); renderInventoryTable(); renderProductGrid(); renderCart(); renderDashboard(); toast('Barang dihapus'); pushInventoryToSheet().catch(()=>{}); }); }
function renderInventoryTable(){
  const q=($('invSearch').value||'').trim().toLowerCase(); const dateFilter=$('invFilterDate').value;
  let rows=DB.inventory.slice(); if(q) rows=rows.filter(p=>(p.name||'').toLowerCase().includes(q)||(p.note||'').toLowerCase().includes(q)); if(dateFilter) rows=rows.filter(p=>p.date===dateFilter); const today=todayISO();
  rows.sort((a,b)=>{ const at=(a.date===today)?0:1; const bt=(b.date===today)?0:1; return at-bt || (b.date||'').localeCompare(a.date||'') || (b.createdAt||'').localeCompare(a.createdAt||''); });
  const tbody=$('invTableBody');
  if(!rows.length){ tbody.innerHTML=`<tr class="empty-row"><td colspan="9">Belum ada data barang. Tambahkan lewat form, import CSV, atau klik <strong>Salin dari Tanggal</strong> / tarik dari Google Sheet di Pengaturan.</td></tr>`; }
  else { tbody.innerHTML=rows.map(p=>{ const stock=Number(p.stock)||0; const th=Number(SETTINGS.lowStockThreshold||5); const cls=stock<=0?'stock-pill-out':(stock<=th?'stock-pill-low':'stock-pill-ok'); const nilai=stock*(Number(p.cost)||0); const sold=Number(p.sold)||0; return `<tr><td class="td-muted">${escapeHtml(fmtDateID(p.date))}</td><td class="td-name">${escapeHtml(p.name)}</td><td><span class="stock-pill ${cls}">${stock<=0?'Habis':fmtNum(stock)}</span></td><td class="td-num">${fmtNum(sold)}</td><td class="td-num td-muted">${fmtIDR(p.cost||0)}</td><td class="td-num">${fmtIDR(p.price||0)}</td><td class="td-num td-muted">${fmtIDR(nilai)}</td><td class="td-muted" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.note||'-')}</td><td style="white-space:nowrap;"><button class="action-btn" data-inv-edit="${p.id}">Edit</button><button class="action-btn danger" data-inv-del="${p.id}">Hapus</button></td></tr>`; }).join(''); }
  tbody.querySelectorAll('[data-inv-edit]').forEach(b=>b.addEventListener('click',()=>editInventory(b.dataset.invEdit)));
  tbody.querySelectorAll('[data-inv-del]').forEach(b=>b.addEventListener('click',()=>deleteInventory(b.dataset.invDel)));
  const totalStock=rows.reduce((s,p)=>s+(Number(p.stock)||0),0); const totalValue=rows.reduce((s,p)=>s+((Number(p.stock)||0)*(Number(p.cost)||0)),0);
  const todayCount = rows.filter(p=>(p.date||'')===todayISO()).length;
  $('invTableFoot').innerHTML=`<span>Menampilkan <strong>${rows.length}</strong> item (${todayCount} untuk hari ini)</span><span>Total stok: <strong>${fmtNum(totalStock)}</strong> &nbsp;·&nbsp; Nilai stok (HPP): <strong>${fmtIDR(totalValue)}</strong></span>`;
}

/* ---------- Copy from previous date ---------- */
function getInventoryDatesDesc(){ const set=new Set(); DB.inventory.forEach(p=>{if(p.date) set.add(p.date);}); return Array.from(set).sort((a,b)=>b.localeCompare(a)); }
function getSourceItemsForDate(date){ return DB.inventory.filter(p=>(p.date||'')===date).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'')); }
function openCopyInventoryModal(){
  const dates=getInventoryDatesDesc(); const sel=$('copySourceDate'); const target=$('copyTargetDate');
  if(!dates.length){ toast('Belum ada data barang yang bisa disalin. Isi/import data dulu.','warn'); return; }
  const t=$('invDate')?.value || todayISO(); target.value=t;
  sel.innerHTML=dates.map(d=>`<option value="${escapeHtml(d)}">${escapeHtml(fmtDateID(d))} (${escapeHtml(d)})</option>`).join('');
  sel.value = dates.find(d=>d!==t) || dates[0];
  renderCopyInventoryRows(); openModal('copyInvModal');
}
function renderCopyInventoryRows(){
  const sourceDate=$('copySourceDate').value; const targetDate=$('copyTargetDate').value || todayISO(); const items=getSourceItemsForDate(sourceDate); const body=$('copyInvBody');
  if(!items.length){ body.innerHTML=`<tr class="empty-row"><td colspan="5">Tidak ada item pada tanggal sumber.</td></tr>`; return; }
  const existingTarget=new Map(); DB.inventory.forEach(p=>{ if((p.date||'')===targetDate) existingTarget.set((p.name||'').toLowerCase(), p); });
  body.innerHTML=items.map(p=>{ const ex=existingTarget.get((p.name||'').toLowerCase()); const stockVal=ex?(Number(ex.stock)||0):(Number(p.stock)||0); const priceVal=ex?(Number(ex.price)||0):(Number(p.price)||0); return `
    <tr data-copy-id="${escapeHtml(p.id)}">
      <td class="td-name">${escapeHtml(p.name)}<div class="copy-source-meta">${escapeHtml(p.note||'')}</div></td>
      <td class="td-num td-muted">${fmtNum(p.stock||0)}</td>
      <td class="td-num td-muted">${fmtIDR(p.price||0)}</td>
      <td style="min-width:130px;"><input type="number" min="0" class="input input-table" data-copy-stock value="${escapeHtml(String(stockVal))}" required /></td>
      <td style="min-width:150px;"><input type="number" min="0" class="input input-table" data-copy-price value="${escapeHtml(String(priceVal))}" placeholder="${escapeHtml(String(Number(p.price)||0))}" /></td>
    </tr>`; }).join('');
}
async function applyCopyInventory(){
  const sourceDate=$('copySourceDate').value; const targetDate=$('copyTargetDate').value;
  if(!sourceDate){toast('Pilih tanggal sumber dulu','warn'); return;} if(!targetDate){toast('Pilih tanggal tujuan dulu','warn'); return;} if(sourceDate===targetDate){toast('Tanggal tujuan harus berbeda dari tanggal sumber','warn'); return;}
  const sourceItems=getSourceItemsForDate(sourceDate); if(!sourceItems.length){toast('Tidak ada item di tanggal sumber','warn'); return;}
  const rows=Array.from(document.querySelectorAll('#copyInvBody tr[data-copy-id]')); if(!rows.length){toast('Tidak ada item untuk disalin','warn'); return;}
  for(const row of rows){ const inp=row.querySelector('[data-copy-stock]'); const v=inp.value; if(v===''||v===null||isNaN(Number(v))){toast('Stok baru wajib diisi untuk semua item','warn'); inp.focus(); return;} if(Number(v)<0){toast('Stok tidak boleh negatif','warn'); inp.focus(); return;} }
  let created=0, updated=0;
  for(const row of rows){ const id=row.getAttribute('data-copy-id'); const src=sourceItems.find(x=>x.id===id); if(!src) continue;
    const stock=Math.max(0,Math.floor(parseNumber(row.querySelector('[data-copy-stock]').value)));
    const priceRaw=row.querySelector('[data-copy-price]').value; const price=(priceRaw===''||priceRaw===null)?(Number(src.price)||0):Math.max(0,parseNumber(priceRaw));
    const existing=DB.inventory.find(p=>(p.date||'')===targetDate && (p.name||'').toLowerCase()===(src.name||'').toLowerCase());
    if(existing){ existing.stock=stock; existing.forSale=stock; existing.price=price; existing.cost=Number(src.cost)||0; if(!existing.note && src.note) existing.note=src.note; existing.updatedAt=nowISO(); updated++; }
    else { DB.inventory.push({id:uid('p'),date:targetDate,name:src.name,sku:src.sku||'',stock,forSale:stock,cost:Number(src.cost)||0,price,note:src.note||'',sold:0,createdAt:nowISO()}); created++; }
  }
  saveDB(); renderInventoryTable(); renderProductGrid(); renderDashboard(); closeModal('copyInvModal'); $('invDate').value=targetDate;
  toast(`Berhasil menyalin ${created+updated} item ke ${fmtDateID(targetDate)} (${created} baru, ${updated} diperbarui)`, 'success');
  pushInventoryToSheet().catch(()=>{});
}

/* ---------- CSV Import/Export ---------- */
function detectCSVDelimiter(text){ const s=String(text||'').replace(/^\uFEFF/,''); const first=s.split(/\r\n|\n|\r/).find(l=>l.trim().length>0)||''; const cands=[',',';','\t']; let best=',',bestCount=-1; for(const d of cands){ let count=0,inQ=false; for(let i=0;i<first.length;i++){const ch=first[i]; if(ch==='\"'){ if(inQ&&first[i+1]==='\"'){i++;} else inQ=!inQ; } else if(!inQ && ch===d) count++; } if(count>bestCount){bestCount=count; best=d;} } return best; }
function parseCSV(text){ const rows=[]; let row=[],cur='',inQ=false; const s=String(text||'').replace(/\r\n/g,'\n').replace(/\r/g,'\n'); const delim=detectCSVDelimiter(s); for(let i=0;i<s.length;i++){ const ch=s[i]; if(inQ){ if(ch==='\"'){ if(s[i+1]==='\"'){cur+='\"'; i++;} else inQ=false; } else cur+=ch; } else { if(ch==='\"') inQ=true; else if(ch===delim){ row.push(cur); cur=''; } else if(ch==='\n'){ row.push(cur); rows.push(row); row=[]; cur=''; } else cur+=ch; } } if(cur.length>0||row.length>0){row.push(cur); rows.push(row);} if(rows.length>0 && rows[0].length>0) rows[0][0]=rows[0][0].replace(/^\uFEFF/,'').trim(); return rows.filter((r,idx)=>!(idx===rows.length-1 && r.every(c=>String(c||'').trim()===''))); }
function normalizeHeader(h){ return String(h||'').toLowerCase().replace(/[^a-z0-9]+/g,''); }
function normalizeDateCell(v){ const s=String(v||'').trim(); if(!s) return todayISO(); if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const m=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/); if(m){ let dd=+m[1], mm=+m[2], yy=+m[3]; if(yy<100) yy+=2000; if(mm>12 && dd<=12){ const tmp=dd; dd=mm; mm=tmp; } const dt=new Date(yy,mm-1,dd); if(!isNaN(dt)){ const off=dt.getTimezoneOffset(); return new Date(dt.getTime()-off*60000).toISOString().slice(0,10);} } const dt=new Date(s); if(!isNaN(dt)){ const off=dt.getTimezoneOffset(); return new Date(dt.getTime()-off*60000).toISOString().slice(0,10);} return todayISO(); }
function exportInventoryCSV(){ const rows=DB.inventory.slice().sort((a,b)=>(a.date||'').localeCompare(b.date||'') || (a.name||'').localeCompare(b.name||'')); const header=['Tanggal','Nama Item','Stok','Item Dijual','HPP','Harga Jual','Terjual','Catatan']; const lines=[header.join(',')]; rows.forEach(p=>lines.push([p.date||'',p.name||'',Number(p.stock)||0,Number(p.forSale)||0,Number(p.cost)||0,Number(p.price)||0,Number(p.sold)||0,p.note||''].map(csvEscape).join(','))); downloadBlob(`database-barang-${todayISO()}.csv`, lines.join('\n'), 'text/csv;charset=utf-8;'); toast('CSV database barang diunduh','success'); }
function handleImportCSV(e){ const file=e.target.files && e.target.files[0]; if(!file) return; const reader=new FileReader(); reader.onload=()=>{ try{ const text=String(reader.result||''); const rows=parseCSV(text); if(!rows.length){toast('File CSV kosong','warn'); return;} const header=rows[0].map(h=>normalizeHeader(h)); const idx=(names)=>header.findIndex(h=>names.includes(h)); const iDate=idx(['tanggal','date','tgl']); const iName=idx(['namaitem','nama','item','produk','product','namabarang']); const iStock=idx(['stok','stock','totalstok','totalstock','jumlahstok']); const iForSale=idx(['itemdijual','dijual','qtyjual','jumlahdijual','forsale','akandijual']); const iCost=idx(['hpp','modal','hargamodal','cost','hargabeli']); const iPrice=idx(['hargajual','harga','price','hargayangakandijual']); const iNote=idx(['catatan','note','notes','keterangan']); const iSold=idx(['terjual','sold','qtyterjual']); if(iName===-1){ const found=header.filter(Boolean).slice(0,8).join(', ')||'(kosong)'; toast(`Kolom "Nama Item" tidak ditemukan. Header terbaca: ${found}`,'error'); return; } let imported=0,updated=0; for(let r=1;r<rows.length;r++){ const row=rows[r]; if(!row||row.every(c=>String(c||'').trim()==='')) continue; const name=String(row[iName]||'').trim(); if(!name) continue; const date=iDate>=0?normalizeDateCell(row[iDate]):todayISO(); const stock=iStock>=0?Math.max(0,Math.floor(parseNumber(row[iStock]))):0; const forSale=iForSale>=0?Math.max(0,Math.floor(parseNumber(row[iForSale]))):stock; const cost=iCost>=0?Math.max(0,parseNumber(row[iCost])):0; const price=iPrice>=0?Math.max(0,parseNumber(row[iPrice])):0; const note=iNote>=0?String(row[iNote]||'').trim():''; const sold=iSold>=0?Math.max(0,Math.floor(parseNumber(row[iSold]))):0; const existing=DB.inventory.find(p=>(p.date||'')===date && (p.name||'').toLowerCase()===name.toLowerCase()); if(existing){ existing.stock=stock; existing.forSale=forSale; if(iCost>=0) existing.cost=cost; existing.price=price; if(iNote>=0) existing.note=note; if(iSold>=0) existing.sold=sold; existing.updatedAt=nowISO(); updated++; } else { DB.inventory.push({id:uid('p'),date,name,sku:'',stock,forSale,cost,price,note,sold,createdAt:nowISO()}); imported++; } } saveDB(); renderInventoryTable(); renderProductGrid(); renderDashboard(); toast(`Import selesai: ${imported} baru, ${updated} diperbarui`,'success'); pushInventoryToSheet().catch(()=>{}); } catch(err){ console.error(err); toast('Gagal membaca CSV: '+(err.message||'format tidak valid'),'error'); } finally { e.target.value=''; } }; reader.readAsText(file); }

/* ---------- Transactions ---------- */
function bindTransactions(){ $('txSearch').addEventListener('input',debounce(renderTransactionsTable,150)); $('txFilterDate').addEventListener('change',renderTransactionsTable); $('txFilterMethod').addEventListener('change',renderTransactionsTable); $('btnClearTxFilter').addEventListener('click',()=>{ $('txSearch').value=''; $('txFilterDate').value=''; $('txFilterMethod').value=''; renderTransactionsTable(); }); $('btnExportTx').addEventListener('click',exportTransactionsCSV); const resetBtn=$('btnResetToday'); if(resetBtn) resetBtn.addEventListener('click', resetTodayData); }
function summarizeItems(items){ if(!items||!items.length) return '-'; const s=items.map(it=>`${it.name} x${it.qty}`).join(', '); return s.length>60?s.slice(0,57)+'...':s; }

function resetTodayData(){
  const today = todayISO();
  const todaysTx = DB.transactions.filter(tx=>tx.status==='done' && ((tx.dateKey||'')===today || (tx.date||'').slice(0,10)===today));
  const todaysInv = DB.inventory.filter(p=>(p.date||'')===today);
  if(!todaysTx.length && !todaysInv.length){ toast('Tidak ada data hari ini untuk direset','warn'); return; }
  const msg = `Ini akan menghapus ${todaysTx.length} transaksi hari ini dan ${todaysInv.length} data stok tanggal ${fmtDateID(today)} dari perangkat ini. Data tanggal lain tidak dihapus.`;
  confirmDialog('Reset data hari ini?', msg, async ()=>{
    // kembalikan stok/sold untuk transaksi hari ini (jika masih ada itemnya di data hari ini)
    todaysTx.forEach(tx=>{
      (tx.items||[]).forEach(it=>{
        const p=DB.inventory.find(x=>x.id===it.productId) || DB.inventory.find(x=>(x.date||'')===today && (x.name||'').toLowerCase()===String(it.name||'').toLowerCase());
        if(p){
          p.stock = Math.max(0, (Number(p.stock)||0) + (Number(it.qty)||0));
          p.sold = Math.max(0, (Number(p.sold)||0) - (Number(it.qty)||0));
        }
      });
    });
    // Tandai transaksi hari ini sebagai void lalu kirim ke sheet agar tidak balik lagi saat sync
    const voided = todaysTx.map(tx=>({ ...clone(tx), status:'void', note: ((tx.note||'') + ' [reset hari ini]').trim() }));
    DB.transactions = DB.transactions.filter(tx=>!((tx.status==='done') && ((tx.dateKey||'')===today || (tx.date||'').slice(0,10)===today)));
    DB.inventory = DB.inventory.filter(p=>(p.date||'')!==today);
    cart=[];
    saveDB(); refreshAll();
    toast('Data hari ini berhasil direset','success');
    // sinkronkan ke sheet
    pushInventoryToSheet().catch(()=>{});
    for(const tx of voided){ try{ await pushTransactionToSheet(tx); }catch(e){} }
  });
}
function renderTransactionsTable(){ const q=($('txSearch').value||'').trim().toLowerCase(); const dateFilter=$('txFilterDate').value; const method=$('txFilterMethod').value; let rows=DB.transactions.filter(tx=>tx.status==='done'); if(q) rows=rows.filter(tx=>(tx.id||'').toLowerCase().includes(q) || (tx.customerName||'').toLowerCase().includes(q) || (tx.items||[]).some(it=>(it.name||'').toLowerCase().includes(q))); if(dateFilter) rows=rows.filter(tx=>(tx.dateKey || (tx.date||'').slice(0,10))===dateFilter); if(method) rows=rows.filter(tx=>tx.method===method); rows.sort((a,b)=>(b.date||'').localeCompare(a.date||'')); const tbody=$('txTableBody'); if(!rows.length){ tbody.innerHTML=`<tr class="empty-row"><td colspan="9">Belum ada transaksi yang cocok dengan filter.</td></tr>`; } else { tbody.innerHTML=rows.map(tx=>{ const name=(tx.customerName||'').trim(); const items=summarizeItems(tx.items||[]); const display=name?`<strong>${escapeHtml(name)}</strong><div class="td-muted" style="font-size:0.72rem;margin-top:2px;">${escapeHtml(items)}</div>`:escapeHtml(items); return `<tr><td class="td-name" style="font-family:var(--mono);font-size:0.74rem;">${escapeHtml(tx.id)}</td><td class="td-muted">${escapeHtml(fmtDateTimeID(tx.date))}</td><td style="max-width:260px;white-space:normal;min-width:180px;line-height:1.55;">${display}</td><td>${escapeHtml(tx.method||'-')}</td><td class="td-num">${fmtIDR(tx.total)}</td><td class="td-num td-muted">${fmtIDR(tx.received)}</td><td class="td-num td-muted">${fmtIDR(tx.change)}</td><td><span class="status-pill done">Selesai</span></td><td><button class="action-btn" data-tx-view="${escapeHtml(tx.id)}">Lihat</button></td></tr>`; }).join(''); } tbody.querySelectorAll('[data-tx-view]').forEach(b=>b.addEventListener('click',()=>{ const tx=DB.transactions.find(t=>t.id===b.dataset.txView); if(tx) showReceipt(tx); })); $('txTableFoot').innerHTML=`<span>Menampilkan <strong>${rows.length}</strong> transaksi</span><span>Total omzet: <strong>${fmtIDR(rows.reduce((s,tx)=>s+(Number(tx.total)||0),0))}</strong></span>`; }
function exportTransactionsCSV(){ const rows=DB.transactions.filter(tx=>tx.status==='done').slice().sort((a,b)=>(a.date||'').localeCompare(b.date||'')); const header=['No Transaksi','Tanggal','Waktu','Item','Qty Total','Metode','Total','Diterima','Kembalian','Status']; const lines=[header.join(',')]; rows.forEach(tx=>{ const dt=new Date(tx.date); const date=isNaN(dt)?(tx.dateKey||''):dt.toISOString().slice(0,10); const time=isNaN(dt)?'':dt.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit'}); const items=(tx.items||[]).map(i=>`${i.name} x${i.qty}`).join('; '); const qty=(tx.items||[]).reduce((s,i)=>s+(Number(i.qty)||0),0); lines.push([tx.id,date,time,items,qty,tx.method,tx.total,tx.received,tx.change,tx.status].map(csvEscape).join(',')); }); downloadBlob(`riwayat-transaksi-${todayISO()}.csv`, lines.join('\n'), 'text/csv;charset=utf-8;'); toast('CSV riwayat transaksi diunduh','success'); }

/* ---------- Settings / Backup ---------- */
function bindSettings(){
  $('btnSaveSettings').addEventListener('click', saveStoreSettings);
  $('btnSaveSheetConfig').addEventListener('click', saveSheetConfig);
  $('btnPullSheet').addEventListener('click', ()=>pullFromSheet({silent:false}));
  $('btnExportBackup').addEventListener('click', exportBackup);
  $('importBackupInput').addEventListener('change', importBackup);
  $('btnResetDemo').addEventListener('click', ()=>{ confirmDialog('Reset ke data contoh?','Semua data barang, transaksi, dan pengaturan di perangkat ini akan diganti dengan data contoh. Tindakan ini tidak bisa dibatalkan.', ()=>{ localStorage.removeItem(DB_KEY); localStorage.removeItem(SETTINGS_KEY); localStorage.removeItem(HELD_KEY); DB={inventory:seedInventory(),transactions:seedTransactions(seedInventory())}; saveDB(); SETTINGS=getDefaultSettings(); saveSettings(); HELD=[]; saveHeld(); cart=[]; applySettingsToUI(); refreshAll(); toast('Data direset ke contoh','success'); }); });
  $('btnClearAll').addEventListener('click', ()=>{ confirmDialog('Kosongkan semua data?','Semua barang, transaksi, dan transaksi ditahan akan dihapus dari perangkat ini. Pengaturan toko tetap disimpan. Tindakan ini tidak bisa dibatalkan.', ()=>{ DB={inventory:[],transactions:[]}; HELD=[]; cart=[]; saveDB(); saveHeld(); refreshAll(); renderDashboard(); toast('Semua data berhasil dikosongkan','success'); }); });
}
function applySettingsToUI(){ $('storeNameDisplay').textContent=SETTINGS.storeName||'Kedai Sari Enak'; $('footerStore').textContent=SETTINGS.storeName||'KasirKu'; $('storeAvatar').textContent=(SETTINGS.storeName||'T').trim().charAt(0).toUpperCase()||'T'; document.title=`${SETTINGS.storeName||'KasirKu'} — POS & Inventori`; }
function syncSettingsForm(){ $('setStoreName').value=SETTINGS.storeName||''; $('setStoreAddr').value=SETTINGS.storeAddress||''; $('setLowStock').value=Number(SETTINGS.lowStockThreshold??5); $('setSheetCsv').value=SETTINGS.sheetCsvUrl||''; $('setSheetWebhook').value=SETTINGS.sheetWebhookUrl||''; }
function saveStoreSettings(){ SETTINGS.storeName=($('setStoreName').value||'').trim()||'Kedai Sari Enak'; SETTINGS.storeAddress=($('setStoreAddr').value||'').trim(); SETTINGS.lowStockThreshold=Math.max(0,Math.floor(parseNumber($('setLowStock').value))); saveSettings(); applySettingsToUI(); renderDashboard(); renderInventoryTable(); renderProductGrid(); toast('Pengaturan toko disimpan','success'); }
function saveSheetConfig(){ SETTINGS.sheetCsvUrl=($('setSheetCsv').value||'').trim(); SETTINGS.sheetWebhookUrl=($('setSheetWebhook').value||'').trim(); saveSettings(); syncSettingsForm(); toast('Konfigurasi disimpan. Klik "Tarik dari Sheet" untuk menyinkronkan data.','success'); }
function exportBackup(){ const payload={exportedAt:nowISO(),app:'KasirKu',version:1,settings:SETTINGS,db:DB,held:HELD}; downloadBlob(`kasirku-backup-${todayISO()}.json`, JSON.stringify(payload,null,2), 'application/json'); toast('Backup JSON diunduh','success'); }
function importBackup(e){ const file=e.target.files && e.target.files[0]; if(!file) return; const reader=new FileReader(); reader.onload=()=>{ try{ const data=JSON.parse(String(reader.result||'')); const db=data.db||data; if(!db||!Array.isArray(db.inventory)||!Array.isArray(db.transactions)) throw new Error('Format backup tidak dikenali'); confirmDialog('Import backup?','Data saat ini akan diganti dengan data dari file backup.', ()=>{ DB={inventory:db.inventory,transactions:db.transactions}; if(data.settings && typeof data.settings==='object') SETTINGS={...getDefaultSettings(),...data.settings}; if(Array.isArray(data.held)) HELD=data.held; saveDB(); saveSettings(); saveHeld(); cart=[]; applySettingsToUI(); syncSettingsForm(); refreshAll(); toast('Backup berhasil diimport','success'); }); } catch(err){ console.error(err); toast('Gagal import backup: '+(err.message||'file tidak valid'),'error'); } finally { e.target.value=''; } }; reader.readAsText(file); }

/* ---------- Demo seed (only used when user clicks Reset Demo) ---------- */
function seedInventory(){ const t=todayISO(); const d1=new Date(t); d1.setDate(d1.getDate()-1); const y=d1.toISOString().slice(0,10); const d2=new Date(t); d2.setDate(d2.getDate()-2); const d2s=d2.toISOString().slice(0,10); return [
  {id:uid('p'),date:t,name:'Kopi Susu Gula Aren',sku:'KSGA',stock:24,forSale:24,cost:12000,price:18000,note:'Best seller',sold:18,createdAt:nowISO()},
  {id:uid('p'),date:t,name:'Americano',sku:'AMR',stock:30,forSale:30,cost:8000,price:15000,note:'',sold:12,createdAt:nowISO()},
  {id:uid('p'),date:t,name:'Cappuccino',sku:'CAP',stock:18,forSale:18,cost:11000,price:20000,note:'',sold:9,createdAt:nowISO()},
  {id:uid('p'),date:t,name:'Matcha Latte',sku:'MTC',stock:15,forSale:15,cost:14000,price:24000,note:'',sold:7,createdAt:nowISO()},
  {id:uid('p'),date:t,name:'Cokelat Hazelnut',sku:'CHZ',stock:12,forSale:12,cost:15000,price:25000,note:'',sold:6,createdAt:nowISO()},
  {id:uid('p'),date:t,name:'Teh Leci',sku:'TLC',stock:20,forSale:20,cost:7000,price:14000,note:'',sold:10,createdAt:nowISO()},
  {id:uid('p'),date:t,name:'Roti Cokelat',sku:'RTC',stock:8,forSale:8,cost:7000,price:12000,note:'Stok pagi',sold:11,createdAt:nowISO()},
  {id:uid('p'),date:t,name:'Croissant Butter',sku:'CRS',stock:4,forSale:4,cost:12000,price:22000,note:'Hampir habis',sold:8,createdAt:nowISO()},
  {id:uid('p'),date:y,name:'Kentang Goreng',sku:'KNT',stock:16,forSale:16,cost:9000,price:18000,note:'',sold:5,createdAt:nowISO()},
  {id:uid('p'),date:d2s,name:'Air Mineral 600ml',sku:'AMN',stock:40,forSale:40,cost:3000,price:6000,note:'',sold:14,createdAt:nowISO()},
]; }
function seedTransactions(inventory){ const t=todayISO(); const d1=new Date(); d1.setDate(d1.getDate()-1); const d2=new Date(); d2.setDate(d2.getDate()-2); const d3=new Date(); d3.setDate(d3.getDate()-4); const d4=new Date(); d4.setDate(d4.getDate()-6); const p=(name)=>inventory.find(x=>x.name===name); const mk=(dateObj,items,method,cash=null)=>{ const its=items.map(([name,qty])=>{const pr=p(name); const price=pr?pr.price:0; const cost=pr?pr.cost:0; return {productId:pr?pr.id:null,name,qty,price,cost,subtotal:price*qty};}); const total=its.reduce((s,i)=>s+i.subtotal,0); const received=method==='Tunai'?(cash??total):total; return {id:txId(),date:dateObj.toISOString(),dateKey:dateObj.toISOString().slice(0,10),items:its,total,method,received,change:method==='Tunai'?Math.max(0,received-total):0,status:'done',note:''}; }; return [
  mk(new Date(t+'T09:15:00'),[['Kopi Susu Gula Aren',2],['Roti Cokelat',1]],'QRIS'),
  mk(new Date(t+'T12:40:00'),[['Americano',1],['Croissant Butter',1],['Air Mineral 600ml',1]],'Tunai',50000),
  mk(new Date(t+'T16:05:00'),[['Matcha Latte',2],['Kentang Goreng',1]],'Transfer Bank'),
  mk(new Date(d1.getFullYear(),d1.getMonth(),d1.getDate(),14,20,0),[['Cokelat Hazelnut',2],['Roti Cokelat',2]],'Tunai',100000),
  mk(new Date(d2.getFullYear(),d2.getMonth(),d2.getDate(),11,10,0),[['Kopi Susu Gula Aren',3],['Teh Leci',2]],'QRIS'),
  mk(new Date(d3.getFullYear(),d3.getMonth(),d3.getDate(),13,45,0),[['Americano',2],['Kentang Goreng',2]],'Tunai',80000),
  mk(new Date(d4.getFullYear(),d4.getMonth(),d4.getDate(),10,30,0),[['Cappuccino',2],['Croissant Butter',2]],'Transfer Bank'),
]; }

/* ---------- Google Sheet Sync ---------- */
function normalizeSheetCsvUrl(url){ const s=(url||'').trim(); if(!s) return ''; if(s.includes('output=csv')||s.includes('tqx=out:csv')||s.includes('format=csv')) return s; const m=s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/); if(m){ const gidMatch=s.match(/[?&#]gid=([0-9]+)/); const gid=gidMatch?gidMatch[1]:'0'; return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`; } return s; }
function isAppsScriptUrl(url){ return /script\.google\.com\/macros\/s\//.test(url||''); }
function rowsFromObjects(objects){ return (objects||[]).map(obj=>{ const norm={}; Object.keys(obj||{}).forEach(k=>{norm[normalizeHeader(k)]=obj[k];}); const get=(...names)=>{ for(const n of names){ if(norm[n]!==undefined && norm[n]!=='' && norm[n]!==null) return norm[n]; const hit=Object.keys(obj||{}).find(k=>normalizeHeader(k)===n); if(hit && obj[hit]!=='' && obj[hit]!==undefined && obj[hit]!==null) return obj[hit]; } return ''; }; return { date:normalizeDateCell(get('tanggal','date','tgl')), name:String(get('namaitem','nama','item','produk','product','namabarang')||'').trim(), stock:Math.max(0,Math.floor(parseNumber(get('stok','stock','totalstok','totalstock','jumlahstok')))), forSale:Math.max(0,Math.floor(parseNumber(get('itemdijual','dijual','qtyjual','jumlahdijual','forsale','akandijual')))), cost:Math.max(0,parseNumber(get('hpp','modal','hargamodal','cost','hargabeli'))), price:Math.max(0,parseNumber(get('hargajual','harga','price'))), note:String(get('catatan','note','notes','keterangan')||'').trim(), sold:Math.max(0,Math.floor(parseNumber(get('terjual','sold','qtyterjual')))), hasSold:get('terjual','sold','qtyterjual')!=='', hasCost:get('hpp','modal','hargamodal','cost','hargabeli')!=='', hasNote:get('catatan','note','notes','keterangan')!=='' }; }).filter(r=>r.name && normalizeHeader(r.name)!=='namaitem' && normalizeHeader(r.name)!=='nama'); }
function mergeInventoryRows(parsedRows){ let imported=0,updated=0; for(const r of parsedRows){ if(!r.name) continue; const ex=DB.inventory.find(p=>(p.date||'')===r.date && (p.name||'').toLowerCase()===r.name.toLowerCase()); if(ex){ ex.stock=r.stock; ex.forSale=r.forSale||r.stock; if(r.hasCost) ex.cost=r.cost; if(r.price>0) ex.price=r.price; if(r.hasNote) ex.note=r.note; if(r.hasSold) ex.sold=r.sold; ex.updatedAt=nowISO(); updated++; } else { DB.inventory.push({id:uid('p'),date:r.date,name:r.name,sku:'',stock:r.stock,forSale:r.forSale||r.stock,cost:r.cost,price:r.price,note:r.note,sold:r.sold,createdAt:nowISO()}); imported++; } } return {imported,updated}; }
function normalizeSheetTransaction(t){
  if(!t || typeof t!=='object') return null;
  const id=String(t.id||'').trim();
  if(!id) return null;
  const items=Array.isArray(t.items)?t.items.map(it=>({
    productId:it.productId||'',
    name:String(it.name||''),
    qty:Math.max(0,Math.floor(parseNumber(it.qty))),
    price:Math.max(0,parseNumber(it.price)),
    cost:Math.max(0,parseNumber(it.cost)),
    subtotal:Math.max(0,parseNumber(it.subtotal!==undefined?it.subtotal:(parseNumber(it.price)*parseNumber(it.qty))))
  })):[];
  return {
    id,
    date:String(t.date||''),
    dateKey:t.dateKey||((String(t.date||'').slice(0,10))||todayISO()),
    customerName:String(t.customerName||'').trim(),
    items,
    total:Math.max(0,parseNumber(t.total)),
    method:t.method||'Tunai',
    received:Math.max(0,parseNumber(t.received)),
    change:Math.max(0,parseNumber(t.change)),
    status:t.status||'done',
    note:t.note||''
  };
}
function mergeSheetTransactions(list){
  let added=0,updated=0;
  for(const raw of list){
    const t=normalizeSheetTransaction(raw);
    if(!t) continue;
    const ex=DB.transactions.find(x=>x.id===t.id);
    if(ex){ Object.assign(ex,t); updated++; }
    else { DB.transactions.push(t); added++; }
  }
  DB.transactions.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  return {added,updated};
}
async function fetchSheetPayload(url){
  const res=await fetch(url,{cache:'no-store'});
  if(!res.ok) throw new Error(`HTTP ${res.status}`);
  const data=await res.json();
  if(data && data.ok===false) throw new Error(data.error||'Apps Script error');
  const objects=Array.isArray(data)?data:(Array.isArray(data.rows)?data.rows:[]);
  const txObjects=Array.isArray(data)?[]:(Array.isArray(data.transactions)?data.transactions:[]);
  return {inventory:rowsFromObjects(objects),transactions:txObjects};
}
async function rowsFromObjectsFromUrl(url){ return (await fetchSheetPayload(url)).inventory; }
async function pullFromSheet(opts={}){
  const silent=!!opts.silent;
  let url=(SETTINGS.sheetCsvUrl||'').trim();
  const webhookUrl=(SETTINGS.sheetWebhookUrl||'').trim();
  if(!url && !webhookUrl){ if(!silent) toast('Isi dulu URL Web App (Apps Script) di Pengaturan & Data.','warn'); return {skipped:true}; }
  const btn=$('btnPullSheet'); const orig=btn?btn.textContent:'';
  if(btn){ btn.disabled=true; btn.textContent='Menarik data...'; }
  try{
    let parsed=null, txList=[], source='', lastErr=null;
    const tryCsv=async()=>{
      const fetchUrl=normalizeSheetCsvUrl(url);
      const res=await fetch(fetchUrl,{cache:'no-store'});
      if(!res.ok) throw new Error(`HTTP ${res.status}`);
      const text=await res.text(); const rows=parseCSV(text);
      if(rows.length<2) return [];
      const header=rows[0].map(h=>normalizeHeader(h));
      const idx=(names)=>header.findIndex(h=>names.includes(h));
      const iDate=idx(['tanggal','date','tgl']);
      const iName=idx(['namaitem','nama','item','produk','product','namabarang']);
      const iStock=idx(['stok','stock','totalstok','totalstock','jumlahstok']);
      const iForSale=idx(['itemdijual','dijual','qtyjual','jumlahdijual','forsale','akandijual']);
      const iCost=idx(['hpp','modal','hargamodal','cost','hargabeli']);
      const iPrice=idx(['hargajual','harga','price','hargayangakandijual']);
      const iNote=idx(['catatan','note','notes','keterangan']);
      const iSold=idx(['terjual','sold','qtyterjual']);
      if(iName===-1) throw new Error('Kolom "Nama Item" tidak ditemukan di sheet.');
      const out=[];
      for(let r=1;r<rows.length;r++){
        const row=rows[r];
        if(!row||row.every(c=>String(c||'').trim()==='')) continue;
        const name=String(row[iName]||'').trim();
        if(!name) continue;
        if(normalizeHeader(name)==='namaitem'||normalizeHeader(name)==='nama') continue;
        out.push({
          date:iDate>=0?normalizeDateCell(row[iDate]):todayISO(), name,
          stock:iStock>=0?Math.max(0,Math.floor(parseNumber(row[iStock]))):0,
          forSale:iForSale>=0?Math.max(0,Math.floor(parseNumber(row[iForSale]))):(iStock>=0?Math.max(0,Math.floor(parseNumber(row[iStock]))):0),
          cost:iCost>=0?Math.max(0,parseNumber(row[iCost])):0,
          price:iPrice>=0?Math.max(0,parseNumber(row[iPrice])):0,
          note:iNote>=0?String(row[iNote]||'').trim():'',
          sold:iSold>=0?Math.max(0,Math.floor(parseNumber(row[iSold]))):0,
          hasSold:iSold>=0, hasCost:iCost>=0, hasNote:iNote>=0
        });
      }
      return out;
    };
    // Utamakan Web App (Apps Script): mengembalikan barang + transaksi sekaligus
    if(webhookUrl){
      try{ const p=await fetchSheetPayload(webhookUrl); parsed=p.inventory; txList=p.transactions||[]; source='Web App'; }
      catch(e){ lastErr=e; console.warn('Webhook GET failed, will try CSV',e); }
    }
    if((!parsed||parsed.length===0) && url && !isAppsScriptUrl(url)){
      try{ const csv=await tryCsv(); if(csv && csv.length>0){ parsed=csv; source='Sheet CSV'; } else if(!parsed){ parsed=csv; source='Sheet CSV'; } }
      catch(e){ lastErr=e; console.warn('CSV pull failed',e); }
    }
    if(url && isAppsScriptUrl(url) && (!parsed||parsed.length===0)){
      try{ const p=await fetchSheetPayload(url); if(p.inventory.length||p.transactions.length){ parsed=p.inventory; txList=p.transactions||[]; source='Web App'; } }
      catch(e){ lastErr=e; }
    }
    if(!parsed && lastErr) throw lastErr;
    if(!parsed) throw new Error('Tidak ada sumber data yang bisa dibaca. Periksa URL Web App (Apps Script) dan pastikan deployment aktif.');
    if(parsed.length===0 && txList.length===0){
      if($('footerSync')) $('footerSync').textContent='Belum ada data · v20261225g';
      if(!silent) toast('Data barang kosong dari '+(source||'sumber')+'. Pastikan tab "Stock" punya header + data.','warn');
      return {empty:true,source};
    }
    const inv=parsed.length?mergeInventoryRows(parsed):{imported:0,updated:0};
    const tx=txList.length?mergeSheetTransactions(txList):{added:0,updated:0};
    saveDB(); refreshAll();
    const trxCount=DB.transactions.filter(x=>x.status==='done').length;
    if($('footerSync')) $('footerSync').textContent=`${source} · ${DB.inventory.length} item · ${trxCount} trx · v20261225g`;
    if(!silent) toast(`Sinkronisasi (${source}) selesai: ${inv.imported} barang baru, ${inv.updated} diperbarui, ${tx.added+tx.updated} transaksi`,'success');
    return {imported:inv.imported,updated:inv.updated,txAdded:tx.added,txUpdated:tx.updated,source};
  } catch(err){
    console.error(err);
    if($('footerSync')) $('footerSync').textContent='Sinkron gagal · v20261225g';
    if(!silent) toast('Gagal menarik data sheet: '+(err.message||'periksa URL/izin akses'),'error');
    return {error:err};
  } finally { if(btn){ btn.disabled=false; btn.textContent=orig; } }
}

async function pushInventoryToSheet(){ const url=(SETTINGS.sheetWebhookUrl||'').trim(); if(!url) return; try{ const payload={type:'inventory',store:SETTINGS.storeName||'',exportedAt:nowISO(),rows:DB.inventory.map(p=>({tanggal:p.date||'',nama_item:p.name||'',stok:Number(p.stock)||0,item_dijual:Number(p.forSale)||0,hpp:Number(p.cost)||0,harga_jual:Number(p.price)||0,terjual:Number(p.sold)||0,catatan:p.note||''}))}; await fetch(url,{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload)}); } catch(e){ console.warn('pushInventoryToSheet failed',e); } }
async function pushTransactionToSheet(tx){ const url=(SETTINGS.sheetWebhookUrl||'').trim(); if(!url) return; try{ const payload={type:'transaction',store:SETTINGS.storeName||'',exportedAt:nowISO(),transaction:tx}; await fetch(url,{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload)}); } catch(e){ console.warn('pushTransactionToSheet failed',e); } }
async function autoSyncFromSheet(){ const hasSource=(SETTINGS.sheetCsvUrl||'').trim() || (SETTINGS.sheetWebhookUrl||'').trim(); if(!hasSource) return; try{ await pullFromSheet({silent:true}); } catch(e){ console.warn('Auto sync failed',e); } }
