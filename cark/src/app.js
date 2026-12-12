'use strict';
/* Çark Atölyesi — arayüz, kayıt, çizim, ses, liste kütüphanesi. */
const $ = id => document.getElementById(id), TAU = Math.PI * 2, MAX_ENTRIES = 200, MAX_HISTORY = 200, MAX_LISTS = 100;
// Çarkın oranları (tuval genişliğine göre)
const R_FRAC = 0.40, RIM_FRAC = 0.042, HUB_FRAC = 0.078;

const palettes = [
  { name: 'Gökkuşağı', colors: ['#ff5e6c', '#ff9f43', '#feca57', '#7bed9f', '#2ed6a6', '#48dbfb', '#5f8bff', '#b56cff'] },
  { name: 'Pastel', colors: ['#c0a4ea', '#6fa6ad', '#edbd7d', '#e295a4', '#989cdb', '#8fb69b', '#cea3cc', '#b5b076'] },
  { name: 'Canlı', colors: ['#ed7379', '#f0aa6b', '#e7cf7b', '#a8ca87', '#73beb9', '#78a7da', '#ad90d9', '#d68bc5'] },
  { name: 'Kumarhane', colors: ['#c81d25', '#1d1d24', '#c81d25', '#1d1d24', '#c81d25', '#1d1d24', '#c81d25', '#0b6e4f'] },
  { name: 'Gün batımı', colors: ['#ff6b6b', '#ff8e53', '#ffb35c', '#ffd36e', '#f78fb3', '#e66da7', '#c56cf0', '#ff9ff3'] },
  { name: 'Okyanus', colors: ['#0b7fab', '#18a8c9', '#4fd1d9', '#8be3d8', '#2e6fbf', '#5a8fe0', '#1fb5a5', '#7dc4f0'] },
  { name: 'Orman', colors: ['#2d6a4f', '#40916c', '#52b788', '#74c69d', '#95d5b2', '#588157', '#a3b18a', '#386641'] },
  { name: 'Mor tonlar', colors: ['#b49bdd', '#9b87c9', '#816eba', '#6958a5', '#c9b4ea', '#a391ca', '#8d7eba', '#7163a4'] }
];
const THEMES = [
  { id: 'ametist', name: 'Ametist', a: '#b99bff', b: '#ff8fd8', bg: '#14111f' },
  { id: 'altin', name: 'Kumarhane', a: '#f2c75c', b: '#1f5a3c', bg: '#0f1713' },
  { id: 'okyanus', name: 'Okyanus', a: '#5fd3f3', b: '#7c8cff', bg: '#0b1522' },
  { id: 'gul', name: 'Gül', a: '#ff8db5', b: '#ffc27a', bg: '#1b0f16' },
  { id: 'neon', name: 'Neon', a: '#39ffb4', b: '#ff3df2', bg: '#0b0a14' }
];
const SHAPE_NAMES = { circle: 'Dairesel çark', polygon: 'Çokgen çark', badge: 'Rozet çark', star: 'Yıldız çark', flower: 'Çiçek çark', ring: 'Halka çark' };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
const paletteOf = w => (palettes[w && w.palette] || palettes[0]).colors;
const entry = (name, i = 0, colors = palettes[0].colors) => ({ id: uid(), name, color: colors[i % colors.length], image: '', weight: 1, imageSize: 100, imageShape: 'circle' });
const newWheel = (name = 'Yeni çark', examples = false) => ({
  id: uid(), name,
  entries: examples ? ['Mehmet', 'Elif', 'Zeynep', 'Ali', 'Deniz', 'Ece', 'Mert', 'Duru'].map((n, i) => entry(n, i)) : [],
  shape: 'circle', animation: 'classic', duration: 5, sound: 'wood', volume: 55, confetti: true, background: '', bgDim: 25,
  wheelBg: false, weighted: false, elimination: 'manual', imageScale: 100, spins: 0, created: Date.now(),
  palette: 0, bulbs: true, listId: '', base: null
});

let state, db = null, spinning = false, rotation = 0, pendingResult = null, imageEntryId = null, undo = null, toastTimer, saveTimer, saveRunning = false, saveAgain = false;
const imageCache = new Map(); let audio = null, audioMaster = null;
let chainRun = null, drag = null, presentation = false, presentationOwnsFullscreen = false;
let highlight = null, TV = {}, animRaf = 0;

function current() { return state.wheels.find(w => w.id === state.activeId) || state.wheels[0]; }
function notify(msg) { $('toast').textContent = msg; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200); }

/* ---------- Kayıt (IndexedDB) ---------- */
async function openDatabase() { return new Promise((resolve, reject) => { const req = indexedDB.open('cark-atolyesi', 1); req.onupgradeneeded = () => req.result.createObjectStore('data'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
async function readState() { return new Promise((resolve, reject) => { const tx = db.transaction('data', 'readonly'), req = tx.objectStore('data').get('state'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); }
async function persist() {
  if (saveRunning) { saveAgain = true; return; }
  saveRunning = true;
  try {
    do {
      saveAgain = false;
      const snapshot = structuredClone(state);
      await new Promise((resolve, reject) => {
        const tx = db.transaction('data', 'readwrite');
        tx.objectStore('data').put(snapshot, 'state');
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
      });
      $('saveStatus').textContent = 'Tüm değişiklikler kaydedildi';
      $('saveStatus').style.color = 'var(--green)';
    } while (saveAgain);
  } catch (e) {
    $('saveStatus').textContent = 'Kayıt yapılamadı · Yedekle';
    $('saveStatus').style.color = 'var(--danger)';
    notify('Kayıt yapılamadı. Çarklarını Yedekle düğmesiyle dışa aktar.');
  } finally { saveRunning = false; }
}
function changed(redraw = true) {
  $('saveStatus').textContent = db ? 'Kaydediliyor…' : 'Kayıt kapalı · Yedekle';
  clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (db) persist(); }, 180);
  updateSummary(); if (redraw) draw();
}
function getImage(src) { if (!src) return null; if (!imageCache.has(src)) { const img = new Image(); img.onload = draw; img.src = src; imageCache.set(src, img); } const img = imageCache.get(src); return img.complete && img.naturalWidth ? img : null; }

/* ---------- Tema ---------- */
function applyTheme() {
  const t = THEMES.find(t => t.id === state.theme) || THEMES[0];
  document.body.dataset.theme = t.id;
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = t.bg;
  const s = getComputedStyle(document.body), g = k => s.getPropertyValue(k).trim();
  TV = { rim1: g('--rim1'), rim2: g('--rim2'), rim3: g('--rim3'), bulb: g('--bulb'), bulbOff: g('--bulb-off'), hub1: g('--hub1'), hub2: g('--hub2'), accent: g('--accent') };
}

/* ---------- Liste kütüphanesi ---------- */
const cleanEntry = e => ({ name: e.name, color: e.color, image: e.image || '', weight: e.weight || 1, imageSize: e.imageSize || 100, imageShape: e.imageShape || 'circle' });
const fromClean = e => Object.assign({ id: uid() }, structuredClone(e));
function listSource(w) {
  const list = w.listId && state.lists.find(l => l.id === w.listId);
  if (list) return { kind: 'list', list, entries: list.entries, label: list.name };
  if (Array.isArray(w.base) && w.base.length) return { kind: 'base', entries: w.base, label: 'Turun başı' };
  return null;
}
function listDiff(w, src) {
  const counts = new Map();
  src.entries.forEach(e => counts.set(e.name, (counts.get(e.name) || 0) + 1));
  let extra = 0;
  w.entries.forEach(e => { const c = counts.get(e.name) || 0; if (c > 0) counts.set(e.name, c - 1); else extra++; });
  let missing = 0; counts.forEach(c => missing += c);
  return { missing, extra };
}
// Sonuçtan silinmeden hemen önce turun başlangıcını sakla (bağlı liste yoksa).
function snapshotBase(w) { if (!w.listId && !(Array.isArray(w.base) && w.base.length)) w.base = w.entries.map(cleanEntry); }
function resetToList() {
  const w = current(), src = listSource(w);
  if (!src || spinning || pendingResult || chainRun) return;
  w.entries = src.entries.map(fromClean);
  w.base = null; rotation = 0; undo = null;
  changed(); renderAll();
  notify(src.kind === 'list' ? '“' + src.label + '” listesi geri geldi.' : 'Çark turun başındaki hâline döndü.');
}
function renderListBanner() {
  const w = current(), src = listSource(w), pill = $('resetPill'), banner = $('listBanner');
  if (!src) { pill.classList.add('hidden'); banner.classList.add('hidden'); return; }
  const d = listDiff(w, src);
  const info = d.missing && d.extra ? d.missing + ' seçenek çıktı, ' + d.extra + ' yeni eklendi'
    : d.missing ? d.missing + ' seçenek çıktı' : d.extra ? d.extra + ' yeni seçenek eklendi' : 'Liste tam, eksik yok';
  banner.classList.toggle('hidden', src.kind !== 'list');
  if (src.kind === 'list') { $('listBannerName').textContent = src.label; $('listBannerInfo').textContent = info; $('bannerResetBtn').disabled = !d.missing && !d.extra; }
  const show = d.missing > 0;
  pill.classList.toggle('hidden', !show);
  if (show) pill.textContent = src.kind === 'list' ? '↺ “' + src.label + '” listesini geri getir · ' + d.missing + ' çıktı' : '↺ Baştan başlat · ' + d.missing + ' çıktı';
  pill.disabled = spinning || !!pendingResult || !!chainRun || !!drag;
}
function renderLists() {
  const box = $('savedLists'), w = current();
  box.replaceChildren();
  $('listCount').textContent = state.lists.length + ' liste';
  if (!state.lists.length) {
    const empty = document.createElement('div'); empty.className = 'empty';
    empty.textContent = 'Henüz kayıtlı liste yok. Çarka seçeneklerini ekle ve yukarıdaki düğmeyle kaydet.';
    box.append(empty); return;
  }
  state.lists.slice().sort((a, b) => b.updated - a.updated).forEach(l => {
    const card = document.createElement('div'); card.className = 'list-card' + (w.listId === l.id ? ' linked' : '');
    const top = document.createElement('div'); top.className = 'lc-top';
    const dots = document.createElement('span'); dots.className = 'lc-dots';
    l.entries.slice(0, 5).forEach(e => { const i = document.createElement('i'); i.style.background = e.color; dots.append(i); });
    const nm = document.createElement('div'); nm.className = 'lc-name';
    const b = document.createElement('b'); b.textContent = l.name;
    if (w.listId === l.id) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'BAĞLI'; b.append(t); }
    const sm = document.createElement('small');
    sm.textContent = l.entries.length + ' seçenek · ' + new Date(l.updated).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' });
    nm.append(b, sm); top.append(dots, nm);
    const pv = document.createElement('p'); pv.className = 'lc-preview'; pv.textContent = l.entries.map(e => e.name).join(' · ');
    const acts = document.createElement('div'); acts.className = 'lc-actions';
    const mk = (txt, cls, title, fn) => { const x = document.createElement('button'); x.className = 'btn ' + cls; x.textContent = txt; x.title = title; x.onclick = fn; acts.append(x); return x; };
    mk('↺ Çarka yükle', 'primary', 'Çarktaki seçenekleri bu listeyle değiştir', () => loadList(l.id, 'replace'));
    mk('＋ Ekle', '', 'Listedekileri çarka ekle', () => loadList(l.id, 'append'));
    mk('⧉', 'ghost', 'Bu listeden yeni çark oluştur', () => loadList(l.id, 'new'));
    mk('✎', 'ghost', 'Yeniden adlandır', () => openListDialog('rename', l));
    mk('×', 'ghost danger', 'Listeyi sil', async () => {
      if (!await confirmAction('Liste silinsin mi?', '“' + l.name + '” listesi kütüphaneden silinecek. Çarklardaki seçenekler olduğu gibi kalır.')) return;
      state.lists = state.lists.filter(x => x.id !== l.id);
      state.wheels.forEach(x => { if (x.listId === l.id) x.listId = ''; });
      changed(false); renderLists(); renderListBanner(); notify('Liste silindi.');
    });
    card.append(top, pv, acts); box.append(card);
  });
}
async function loadList(id, mode) {
  const l = state.lists.find(x => x.id === id); if (!l || spinning || pendingResult || chainRun) return;
  if (mode === 'new') {
    if (state.wheels.length >= 100) { notify('En fazla 100 çark kaydedebilirsin.'); return; }
    const w = newWheel(l.name.slice(0, 60)); w.entries = l.entries.map(fromClean); w.listId = l.id;
    state.wheels.push(w); switchWheel(w.id); notify('“' + l.name + '” listesinden yeni çark oluşturuldu.'); return;
  }
  const w = current();
  if (mode === 'append') {
    const slots = MAX_ENTRIES - w.entries.length;
    if (slots <= 0) { notify('En fazla 200 seçenek ekleyebilirsin.'); return; }
    w.entries.push(...l.entries.slice(0, slots).map(fromClean));
    rotation = 0; changed(); renderAll(); notify(Math.min(slots, l.entries.length) + ' seçenek eklendi.'); return;
  }
  if (w.entries.length && w.listId !== l.id && !await confirmAction('Çarktaki seçenekler değişsin mi?', 'Bu çarktaki ' + w.entries.length + ' seçenek “' + l.name + '” listesiyle değiştirilecek. Çarkın şu anki hâlini saklamak istersen önce onu da liste olarak kaydet.')) return;
  w.entries = l.entries.map(fromClean); w.listId = l.id; w.base = null; rotation = 0; undo = null;
  changed(); renderAll(); notify('“' + l.name + '” çarka yüklendi.');
}
let listDialogMode = null, listDialogTarget = null;
function openListDialog(mode, list) {
  const w = current();
  if (mode === 'save' && !w.entries.length) { notify('Kaydetmek için çarka önce seçenek ekle.'); return; }
  listDialogMode = mode; listDialogTarget = list || null;
  const linked = w.listId && state.lists.find(l => l.id === w.listId);
  $('listDialogLabel').textContent = mode === 'rename' ? 'LİSTEYİ ADLANDIR' : 'LİSTEYİ KAYDET';
  $('listDialogTitle').textContent = mode === 'rename' ? 'Yeni isim' : 'Listeye bir isim ver';
  $('listNameInput').value = mode === 'rename' ? list.name : linked ? linked.name : w.name;
  $('listDialogText').textContent = mode === 'rename' ? '' : w.entries.length + ' seçenek kaydedilecek (renkler, görseller ve ağırlıklarla birlikte). Aynı isimde bir liste varsa güncellenir.';
  $('listOverwrite').classList.add('hidden');
  $('listDialog').showModal(); $('listNameInput').select();
}
function commitListDialog() {
  const name = $('listNameInput').value.trim().slice(0, 60);
  if (!name) { $('listNameInput').focus(); return; }
  const w = current();
  if (listDialogMode === 'rename') {
    listDialogTarget.name = name; listDialogTarget.updated = Date.now();
    $('listDialog').close(); changed(false); renderLists(); renderListBanner(); notify('Liste yeniden adlandırıldı.'); return;
  }
  let l = state.lists.find(x => x.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
  const isNew = !l;
  if (isNew) {
    if (state.lists.length >= MAX_LISTS) { notify('En fazla ' + MAX_LISTS + ' liste kaydedebilirsin.'); return; }
    l = { id: uid(), name, entries: [], updated: 0 }; state.lists.push(l);
  }
  l.entries = w.entries.map(cleanEntry); l.updated = Date.now(); l.name = name;
  w.listId = l.id; w.base = null;
  $('listDialog').close(); changed(false); renderLists(); renderListBanner();
  notify(isNew ? '“' + name + '” kaydedildi. Çıkanları silsen bile ↺ ile geri getirebilirsin.' : '“' + name + '” güncellendi.');
}

/* ---------- Kenar çubuğu ve paneller ---------- */
function renderWheels() {
  const container = $('wheelList'); container.replaceChildren();
  state.wheels.forEach(w => {
    const b = document.createElement('button');
    b.className = 'saved-item' + (w.id === state.activeId ? ' active' : ''); b.title = w.name;
    const icon = document.createElement('span'); icon.className = 'saved-icon';
    const cols = w.entries.length ? w.entries.map(e => e.color) : paletteOf(w);
    for (let i = 0; i < 4; i++) icon.style.setProperty('--c' + (i + 1), cols[i % cols.length]);
    const details = document.createElement('span'); details.className = 'details';
    const title = document.createElement('b'); title.textContent = w.name || 'İsimsiz çark';
    const sub = document.createElement('small'); sub.textContent = w.entries.length + ' seçenek · ' + w.spins + ' çevirme';
    details.append(title, sub); b.append(icon, details);
    b.onclick = () => switchWheel(w.id); container.append(b);
  });
}
function switchWheel(id, internal = false) {
  if ((spinning || pendingResult || drag || chainRun) && !internal) return;
  if (!state.wheels.some(w => w.id === id)) return;
  state.activeId = id; rotation = 0; undo = null; highlight = null;
  changed(); renderAll();
}
function updateSummary() {
  if (!state) return;
  const w = current(), survivor = w.elimination === 'auto' && w.entries.length === 1;
  $('wheelTitle').textContent = w.name || 'İsimsiz çark';
  $('wheelSubtitle').textContent = chainRun ? 'Çark zinciri · ' + (chainRun.step + 1) + ' / ' + chainRun.wheelIds.length
    : survivor ? '🏆 Son kalan kazandı: ' + w.entries[0].name
      : w.entries.length ? 'Seçeneklerini ekle, kararı çarka bırak.' : 'İlk seçeneğini ekleyerek başla.';
  $('entryCount').textContent = w.entries.length;
  $('entryLabel').textContent = w.entries.length + ' seçenek';
  $('spinCount').textContent = w.spins;
  const last = state.history.find(h => h.wheelId === w.id);
  $('lastResult').textContent = last ? last.name : '—';
  $('spinBtn').disabled = spinning || !!pendingResult || !!drag || !w.entries.length || survivor;
  if (!spinning && !drag) $('spinBtn').textContent = survivor ? '🏆 SON KALAN KAZANDI' : '↻  ÇARKI DÖNDÜR';
  $('undoBtn').classList.toggle('hidden', !undo || undo.wheelId !== w.id);
  $('chanceBadge').textContent = w.weighted ? 'Ağırlıklı olasılıklar'
    : w.entries.length ? 'Her dilim %' + (100 / w.entries.length).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) : 'Seçenek bekleniyor';
  $('stageTag').textContent = SHAPE_NAMES[w.shape];
  $('stageBg').style.backgroundImage = w.background ? 'url("' + w.background + '")' : '';
  $('stageShade').style.opacity = w.background ? w.bgDim / 100 : 0;
  $('stage').classList.toggle('empty-stage', !w.entries.length);
  $('wheelCanvas').classList.toggle('busy', spinning);
  $('liveStatus').textContent = w.entries.length + ' seçenek. Sonuç: ' + (last ? last.name : 'henüz yok');
  renderListBanner();
}
function renderEntries() {
  const list = $('entryList'), w = current(); list.replaceChildren();
  const slices = WheelCore.segments(w.entries, w.weighted);
  w.entries.forEach((e, index) => {
    const row = document.createElement('div'); row.className = 'entry';
    const main = document.createElement('div'); main.className = 'entry-main';
    const color = document.createElement('input'); color.type = 'color'; color.value = e.color;
    color.setAttribute('aria-label', e.name + ' diliminin rengi');
    color.oninput = () => { e.color = color.value; changed(); };
    const imageButton = document.createElement('button'); imageButton.className = 'entry-image';
    imageButton.title = 'Görsel, boyut ve çerçeve'; imageButton.setAttribute('aria-label', e.name + ' görselini düzenle');
    if (e.image) { const img = document.createElement('img'); img.src = e.image; img.alt = ''; imageButton.append(img); } else imageButton.textContent = '▧';
    imageButton.onclick = () => openImageEditor(e.id);
    const name = document.createElement('input'); name.type = 'text'; name.value = e.name; name.maxLength = 100;
    name.setAttribute('aria-label', 'Seçenek adı');
    name.oninput = () => { e.name = name.value; changed(); };
    name.onblur = () => { e.name = name.value.trim() || 'İsimsiz seçenek'; name.value = e.name; changed(); };
    const remove = document.createElement('button'); remove.className = 'remove'; remove.textContent = '×';
    remove.setAttribute('aria-label', e.name + ' seçeneğini sil'); remove.onclick = () => removeEntry(e.id);
    main.append(color, imageButton, name, remove); row.append(main);
    if (w.weighted) {
      const extra = document.createElement('label'); extra.className = 'entry-weight';
      const label = document.createElement('span'); label.textContent = 'Ağırlık';
      const input = document.createElement('input'); input.type = 'number'; input.min = 1; input.max = 1000; input.step = 1; input.value = e.weight;
      input.setAttribute('aria-label', e.name + ' olasılık ağırlığı');
      const chance = document.createElement('span'); chance.className = 'chance'; chance.dataset.entryId = e.id;
      chance.textContent = '%' + (slices[index].chance * 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
      input.oninput = () => { e.weight = WheelCore.weight({ weight: input.value }, true); changed(); updateChances(); };
      input.onblur = () => { input.value = e.weight; };
      extra.append(label, input, chance); row.append(extra);
    }
    list.append(row);
  });
  if (!w.entries.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Çarkın şu an boş. Aşağıdan bir isim ekle, toplu eklemeyi kullan ya da Listeler sekmesinden kayıtlı bir liste yükle.'; list.append(empty); }
  updateChances();
}
function updateChances() {
  const w = current();
  $('weightedInput').checked = w.weighted;
  $('weightHint').textContent = w.weighted ? '1–1000 arası ağırlık ver. Dilim genişliği ve çıkma ihtimali aynı oranda değişir.' : 'Her dilimin şansı eşittir.';
  const percentages = new Map(WheelCore.segments(w.entries, w.weighted).map(s => [s.entry.id, s.chance]));
  document.querySelectorAll('.chance').forEach(node => {
    node.textContent = '%' + ((percentages.get(node.dataset.entryId) || 0) * 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  });
}
function renderDesign() {
  const w = current();
  document.querySelectorAll('[data-shape]').forEach(button => { button.classList.toggle('active', button.dataset.shape === w.shape); button.setAttribute('aria-pressed', button.dataset.shape === w.shape); });
  document.querySelectorAll('.theme-btn').forEach(b => b.classList.toggle('active', b.dataset.theme === (state.theme || 'ametist')));
  $('animationSelect').value = w.animation; $('durationSelect').value = w.duration; $('soundSelect').value = w.sound;
  $('volumeInput').value = w.volume; $('volumeLabel').textContent = '· %' + w.volume;
  $('confettiInput').checked = w.confetti; $('bulbsInput').checked = w.bulbs;
  $('bgDimInput').value = w.bgDim; $('wheelBgInput').checked = w.wheelBg;
  $('imageScaleInput').value = w.imageScale; $('imageScaleLabel').textContent = '· %' + w.imageScale;
  $('backgroundPreview').classList.toggle('hidden', !w.background); $('clearBackgroundBtn').classList.toggle('hidden', !w.background);
  if (w.background) $('backgroundPreview').src = w.background; else $('backgroundPreview').removeAttribute('src');
  $('shapeHint').textContent = w.shape === 'polygon' && w.entries.length < 3 ? 'Çokgen için en az 3 seçenek gerekir. Şu an dairesel görünür.' : 'Çokgenin kenar sayısı seçenek sayısına bağlıdır. Ağırlık açıksa dilim genişlikleri değişir.';
}
function filteredHistory() { return $('historyFilter').value === 'all' ? state.history : state.history.filter(h => h.wheelId === current().id); }
function renderHistory() {
  const list = $('historyList'); list.replaceChildren();
  const items = filteredHistory();
  $('historyCount').textContent = items.length + ' sonuç';
  items.forEach((h, i) => {
    const row = document.createElement('div'); row.className = 'history-item';
    const num = document.createElement('span'); num.className = 'history-num'; num.textContent = String(items.length - i).padStart(2, '0'); row.append(num);
    if (h.image) { const img = document.createElement('img'); img.src = h.image; img.alt = ''; row.append(img); }
    const text = document.createElement('div'); text.className = 'history-text';
    const title = document.createElement('b'); title.textContent = h.name;
    const info = document.createElement('small');
    info.textContent = h.wheelName + (h.chainStep ? ' · Zincir ' + h.chainStep : '') + ' · ' + new Date(h.time).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const action = document.createElement('div'); action.className = 'history-action';
    action.textContent = h.action === 'removed' ? 'Çarktan silindi' : h.action === 'kept' ? 'Çarkta tutuldu' : 'Sonuç kaydedildi';
    text.append(title, info, action); row.append(text); list.append(row);
  });
  if (!items.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Henüz sonuç yok. Çarkını döndürdüğünde seçimler burada görünecek.'; list.append(empty); }
}
function renderAll() {
  $('nameInput').value = current().name;
  renderWheels(); renderEntries(); renderDesign(); renderGame(); renderHistory(); renderLists(); updateSummary(); draw();
}

/* ---------- Çizim ---------- */
function mod(v, n) { return ((v % n) + n) % n; }
function outline(ctx, radius, count, shape) { WheelCore.outline(ctx, radius, count, shape); }
function fittedText(ctx, text, maxWidth) { if (ctx.measureText(text).width <= maxWidth) return text; while (text.length > 1 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1); return text + '…'; }
function luminance(hex) { const n = hex.slice(1).match(/.{2}/g).map(x => parseInt(x, 16)); return n[0] * .299 + n[1] * .587 + n[2] * .114; }
function readableColor(hex) { return luminance(hex) > 150 ? '#24192f' : '#ffffff'; }
const FONT = '"Outfit","Segoe UI",sans-serif';

function draw() {
  if (!state) return;
  const canvas = $('wheelCanvas'), w = current(), size = canvas.clientWidth;
  if (!size) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(size * dpr)) { canvas.width = Math.round(size * dpr); canvas.height = Math.round(size * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size, size); ctx.translate(size / 2, size / 2);
  const radius = size * R_FRAC, rimW = size * RIM_FRAC, n = w.entries.length || 8;
  const displayed = w.entries.length ? w.entries : Array.from({ length: 8 }, (_, i) => ({ name: '', color: paletteOf(w)[i % 8] }));
  const slices = WheelCore.segments(displayed, w.weighted), shape = w.shape;
  const hole = shape === 'ring' ? radius * 0.34 : 0;
  const now = performance.now();
  const hl = highlight && w.entries.length ? slices.find(s => s.entry.id === highlight.id) : null;
  const pulse = hl ? 0.5 + 0.5 * Math.sin((now - highlight.start) / 140) : 0;

  ctx.save(); ctx.rotate(rotation);
  // Metal çerçeve
  const R = radius + rimW;
  const metal = ctx.createLinearGradient(-R, -R, R, R);
  metal.addColorStop(0, TV.rim1); metal.addColorStop(.35, TV.rim2); metal.addColorStop(.55, TV.rim1); metal.addColorStop(.8, TV.rim2); metal.addColorStop(1, TV.rim3);
  wheelOutline(ctx, R, n, shape, hole ? hole - rimW * .45 : 0); ctx.fillStyle = metal; ctx.fill('evenodd');
  wheelOutline(ctx, radius + 2.5, n, shape, hole ? hole - 2.5 : 0); ctx.fillStyle = TV.rim3; ctx.fill('evenodd');
  // Dilimler
  ctx.save(); wheelOutline(ctx, radius, n, shape, hole); ctx.clip('evenodd');
  slices.forEach(slice => {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, radius * 1.2, slice.start, slice.end); ctx.closePath();
    ctx.fillStyle = slice.entry.color; ctx.fill();
  });
  if (w.wheelBg && w.background) {
    const image = getImage(w.background);
    if (image) { ctx.save(); ctx.globalAlpha = 0.25; const scale = Math.max(2 * radius / image.width, 2 * radius / image.height); ctx.drawImage(image, -image.width * scale / 2, -image.height * scale / 2, image.width * scale, image.height * scale); ctx.restore(); }
  }
  // Derinlik: ortası hafif koyu, kenara doğru parlak, en dışta gölge
  const shade = ctx.createRadialGradient(0, 0, hole, 0, 0, radius);
  shade.addColorStop(0, 'rgba(0,0,0,.28)'); shade.addColorStop(.32, 'rgba(0,0,0,0)'); shade.addColorStop(.78, 'rgba(255,255,255,.07)'); shade.addColorStop(.93, 'rgba(255,255,255,0)'); shade.addColorStop(1, 'rgba(0,0,0,.32)');
  ctx.fillStyle = shade; ctx.fillRect(-radius * 1.2, -radius * 1.2, radius * 2.4, radius * 2.4);
  // Kazanan dilim vurgusu
  if (hl) {
    ctx.save(); ctx.beginPath(); ctx.rect(-radius * 1.3, -radius * 1.3, radius * 2.6, radius * 2.6);
    ctx.moveTo(0, 0); ctx.arc(0, 0, radius * 1.2, hl.end, hl.start, true); ctx.closePath();
    ctx.fillStyle = 'rgba(0,0,0,' + (.5 * Math.min(1, (now - highlight.start) / 250)) + ')'; ctx.fill('evenodd'); ctx.restore();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, radius * 1.2, hl.start, hl.end); ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,' + (.08 + .18 * pulse) + ')'; ctx.fill();
  }
  // Dilim ayırıcıları
  if (w.entries.length > 1) {
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = Math.max(1.2, size * .0035);
    slices.forEach(s => { ctx.beginPath(); ctx.moveTo(Math.cos(s.start) * hole, Math.sin(s.start) * hole); ctx.lineTo(Math.cos(s.start) * radius * 1.2, Math.sin(s.start) * radius * 1.2); ctx.stroke(); });
  }
  // Görseller ve yazılar
  slices.forEach(slice => {
    if (!w.entries.length) return;
    const e = slice.entry, angle = slice.center;
    const localRadius = WheelCore.radiusAt(shape, n, angle, radius);
    const img = getImage(e.image);
    const chord = 2 * localRadius * 0.66 * Math.sin(Math.min(slice.span, Math.PI) / 2);
    const base = size * 0.105, labelSpace = Math.max(hole + size * 0.075, size * 0.14);
    const radialLimit = Math.max(5, (localRadius * 0.68 - labelSpace) / (e.imageShape === 'circle' ? 0.5 : Math.SQRT1_2));
    const imageSize = Math.min(base * e.imageSize / 100 * w.imageScale / 100, size * 0.27, chord * 0.77, radialLimit);
    const hasImage = img && imageSize >= 5;
    if (hasImage) {
      const x = Math.cos(angle) * localRadius * 0.68, y = Math.sin(angle) * localRadius * 0.68;
      ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, radius, slice.start, slice.end); ctx.closePath(); ctx.clip();
      ctx.translate(x, y); ctx.rotate(-rotation); imageFrame(ctx, imageSize, e.imageShape); ctx.clip();
      const scale = Math.max(imageSize / img.width, imageSize / img.height);
      ctx.drawImage(img, -img.width * scale / 2, -img.height * scale / 2, img.width * scale, img.height * scale);
      ctx.restore();
      ctx.save(); ctx.translate(x, y); ctx.rotate(-rotation); imageFrame(ctx, imageSize, e.imageShape); ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = 2.5; ctx.stroke(); ctx.restore();
    }
    if (slice.span * localRadius * 0.7 < 6) return;
    ctx.save(); ctx.rotate(angle);
    const fontSize = Math.max(7, Math.min(size * 0.036, 28, localRadius * slice.span * 0.34));
    ctx.font = '700 ' + fontSize + 'px ' + FONT;
    const tc = readableColor(e.color); ctx.fillStyle = tc;
    if (tc === '#ffffff') { ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1; }
    if (slice.span > 0.45) {
      const position = hasImage ? Math.max(hole + fontSize, localRadius * 0.34) : localRadius * 0.61;
      ctx.translate(position, 0); ctx.rotate(Math.PI / 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(fittedText(ctx, e.name, Math.min(localRadius * 0.90, position * slice.span * 0.85)), 0, 0);
    } else {
      ctx.translate(localRadius * 0.9, 0); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(fittedText(ctx, e.name, localRadius * 0.58 - hole * .5), 0, 0);
    }
    ctx.restore();
  });
  ctx.restore();
  // İnce parlak kenar
  outline(ctx, radius, n, shape); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  if (hole) {
    ctx.beginPath(); ctx.arc(0, 0, hole, 0, TAU); ctx.strokeStyle = TV.rim1; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.restore();

  // Işıklar (sabit çerçeve üzerinde, dönerken kayan ışık)
  if (w.bulbs && (shape === 'circle' || shape === 'ring')) {
    const count = 24, br = Math.max(2.2, size * .0085), rr = radius + rimW * .55;
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + i * TAU / count;
      let on;
      if (hl) on = Math.floor((now - highlight.start) / 180) % 2 === 0;
      else if (spinning) on = (i + Math.floor(now / 90)) % 3 !== 0;
      else on = i % 2 === 0 || true;
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      if (on) { ctx.shadowColor = TV.bulb; ctx.shadowBlur = br * 3; }
      ctx.beginPath(); ctx.arc(x, y, br, 0, TAU); ctx.fillStyle = on ? TV.bulb : TV.bulbOff; ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  // İşaretçinin yeri
  const boundary = WheelCore.radiusAt(shape, n, -Math.PI / 2 - rotation, radius);
  const ptr = document.querySelector('.pointer'), ph = ptr.offsetHeight || 40;
  ptr.style.top = ((size / 2 - boundary - rimW - ph * 0.42) / size * 100) + '%';

  // Göbek
  const hubR = size * HUB_FRAC;
  const hg = ctx.createRadialGradient(-hubR * .35, -hubR * .35, hubR * .1, 0, 0, hubR);
  hg.addColorStop(0, TV.hub1); hg.addColorStop(.7, TV.hub2); hg.addColorStop(1, TV.rim3);
  ctx.beginPath(); ctx.arc(0, 0, hubR, 0, TAU); ctx.shadowBlur = 18; ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.fillStyle = hg; ctx.fill(); ctx.shadowBlur = 0;
  ctx.lineWidth = Math.max(2, size * .006); ctx.strokeStyle = TV.rim1; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, hubR * .62, 0, TAU); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = TV.rim3; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '800 ' + Math.max(8, size * 0.026) + 'px ' + FONT;
  ctx.fillText(spinning ? '★' : 'ÇEVİR', 0, 1);
  if (!w.entries.length) { ctx.fillStyle = '#fff'; ctx.font = '600 ' + size * 0.04 + 'px ' + FONT; ctx.fillText('İsim ekle, başlayalım', 0, radius * 0.6); }
}
function wheelOutline(ctx, radius, count, shape, hole) { outline(ctx, radius, count, shape); if (hole > 0) { ctx.moveTo(hole, 0); ctx.arc(0, 0, hole, 0, TAU, true); } }
function imageFrame(ctx, size, shape) {
  ctx.beginPath();
  if (shape === 'square') ctx.rect(-size / 2, -size / 2, size, size);
  else if (shape === 'rounded') ctx.roundRect(-size / 2, -size / 2, size, size, size * 0.17);
  else ctx.arc(0, 0, size / 2, 0, TAU);
}
function animate(until) {
  cancelAnimationFrame(animRaf);
  const step = () => { draw(); if (highlight && performance.now() < until) animRaf = requestAnimationFrame(step); else draw(); };
  animRaf = requestAnimationFrame(step);
}
function kickPointer() { const p = document.querySelector('.pointer'); p.classList.remove('kick'); void p.offsetWidth; p.classList.add('kick'); }
function randomInt(max) { return WheelCore.randomInt(max); }

/* ---------- Ses ---------- */
async function startAudio() {
  try {
    if (!audio) { audio = new (window.AudioContext || window.webkitAudioContext)(); audioMaster = audio.createGain(); audioMaster.connect(audio.destination); }
    if (audio.state === 'suspended') await audio.resume();
    audioMaster.gain.value = current().volume / 100 * .42;
  } catch (e) { audio = null; }
}
function tone(freq, length, type = 'sine', strength = .5, delay = 0, endFreq = null) {
  if (!audio || current().volume === 0) return;
  const t = audio.currentTime + delay, osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + length);
  gain.gain.setValueAtTime(.0001, t); gain.gain.exponentialRampToValueAtTime(Math.max(.001, strength), t + .005); gain.gain.exponentialRampToValueAtTime(.0001, t + length);
  osc.connect(gain); gain.connect(audioMaster); osc.start(t); osc.stop(t + length + .02);
  osc.onended = () => { osc.disconnect(); gain.disconnect(); };
}
function soundTick() {
  switch (current().sound) {
    case 'wood': tone(560, .042, 'triangle', .7, 0, 170); break;
    case 'arcade': tone(1150, .035, 'square', .16); break;
    case 'bell': tone(1780, .12, 'sine', .33); tone(2680, .09, 'sine', .1); break;
    case 'drum': tone(135, .065, 'sine', .9, 0, 43); break;
    case 'space': tone(640, .065, 'sawtooth', .14, 0, 1350); break;
  }
}
function soundWin() {
  const s = current().sound;
  if (s === 'wood') [440, 554, 659, 880].forEach((f, i) => tone(f, .24, 'triangle', .3, i * .1));
  else if (s === 'arcade') [523, 659, 784, 1047].forEach((f, i) => tone(f, .16, 'square', .12, i * .09));
  else if (s === 'bell') [880, 1108, 1318, 1760].forEach((f, i) => tone(f, .8, 'sine', .2, i * .12));
  else if (s === 'drum') [100, 150, 190, 240].forEach((f, i) => tone(f, .16, 'sine', .7, i * .11, 45));
  else { tone(240, .55, 'sawtooth', .1, 0, 1100); tone(880, .6, 'sine', .2, .18); }
}

/* ---------- Döndürme ---------- */
function locked(value) {
  for (const selector of ['.sidebar', '.settings']) { const node = document.querySelector(selector); node.classList.toggle('blocked', value); node.inert = value; }
  ['backupBtn', 'importBtn', 'newBtn', 'duplicateBtn', 'deleteWheelBtn'].forEach(id => $(id).disabled = value);
}
async function spin(options = {}) {
  const w = current();
  if (spinning || pendingResult || drag || !w.entries.length || (w.elimination === 'auto' && w.entries.length === 1)) return;
  spinning = true; highlight = null; locked(true); updateSummary(); $('spinBtn').textContent = 'ÇARK DÖNÜYOR…';
  const slices = WheelCore.segments(w.entries, w.weighted);
  const winner = WheelCore.choose(w.entries, w.weighted);
  const target = WheelCore.targetRotation(slices[winner], (Math.random() - 0.5) * 0.22);
  const start = rotation, direction = options.fromDrag ? (options.direction || 1) : 1;
  const turns = options.fromDrag ? WheelCore.clamp(3 + Math.abs(options.speed || 0) * 0.40, 3, 16) : w.animation === 'turbo' ? 10 : 6;
  const distance = direction > 0 ? mod(target - mod(start, TAU), TAU) : mod(mod(start, TAU) - target, TAU);
  const delta = direction * (distance + Math.floor(turns) * TAU);
  const duration = w.duration * 1000 * (w.animation === 'turbo' ? 0.64 : 1);
  await startAudio();
  const began = performance.now(); let lastTick = -1, lastTickTime = -100;
  function frame(now) {
    const p = Math.min(1, (now - began) / duration);
    let ease;
    if (w.animation === 'turbo') ease = 1 - Math.pow(1 - p, 4);
    else if (w.animation === 'swing') ease = p < 0.13 ? -0.018 * Math.sin(p / 0.13 * Math.PI / 2) : -0.018 + 1.018 * (1 - Math.pow(1 - (p - 0.13) / 0.87, 3));
    else ease = 1 - Math.pow(1 - p, 3);
    rotation = start + delta * ease;
    const tick = WheelCore.entryAtRotation(w.entries, w.weighted, rotation);
    if (tick !== lastTick && now - lastTickTime > 35) { soundTick(); kickPointer(); lastTick = tick; lastTickTime = now; }
    draw();
    if (p < 1) requestAnimationFrame(frame);
    else {
      rotation = target;
      // Kazanan dilim kısa bir an parlar, sonra sonuç penceresi açılır
      highlight = { id: w.entries[winner].id, start: performance.now() };
      animate(performance.now() + 4000);
      setTimeout(() => finishSpin(w, winner), 800);
    }
  }
  requestAnimationFrame(frame);
}
function finishSpin(w, index) {
  const e = w.entries[index]; w.spins++;
  const result = { id: uid(), wheelId: w.id, wheelName: w.name, name: e.name, image: e.image, time: Date.now(), entryId: e.id, action: 'pending', chance: WheelCore.segments(w.entries, w.weighted)[index].chance };
  if (chainRun) { result.chainId = chainRun.id; result.chainStep = chainRun.step + 1; }
  state.history.unshift(result); state.history = state.history.slice(0, MAX_HISTORY);
  pendingResult = result; spinning = false;
  const auto = w.elimination === 'auto';
  if (auto) { result.action = 'removed'; snapshotBase(w); removeEntry(e.id, false, true); }
  const dlg = $('resultDialog');
  dlg.style.setProperty('--win', luminance(e.color) < 60 ? TV.accent : e.color);
  $('resultLabel').textContent = auto ? 'ELENEN SEÇENEK' : 'ÇARKIN SEÇİMİ';
  $('winnerName').textContent = e.name; $('winnerImage').classList.toggle('hidden', !e.image);
  if (e.image) $('winnerImage').src = e.image; else $('winnerImage').removeAttribute('src');
  $('resultMessage').textContent = auto ? 'Bu seçenek otomatik elendi. Son kalan kazanır.' : 'Bu seçeneği çarktan silmek ister misin? Devam edersen seçenek çarkta kalır.';
  const survivor = auto && w.entries.length === 1;
  $('resultSurvivor').classList.toggle('hidden', !survivor);
  if (survivor) $('resultSurvivor').textContent = '🏆 SON KALAN KAZANDI: ' + w.entries[0].name;
  $('removeWinnerBtn').classList.toggle('hidden', auto);
  const hasNext = chainRun && chainRun.step < chainRun.wheelIds.length - 1;
  $('removeWinnerBtn').textContent = hasNext ? 'Sil ve sonraki çarka geç' : 'Çarktan sil';
  $('keepWinnerBtn').textContent = hasNext ? (auto ? 'Sonraki çarka geç' : 'Tut ve sonraki çarka geç') : chainRun ? 'Zincir sonucunu göster' : 'Kapat ve devam et';
  $('endChainBtn').classList.toggle('hidden', !chainRun || !hasNext);
  const src = listSource(w);
  $('resultFoot').textContent = src ? 'Sonuç kaydedildi. Silsen bile “' + src.label + '” hâline ↺ ile dönebilirsin.' : 'Sonuç, Sonuçlar bölümüne kaydedildi.';
  dlg.showModal(); soundWin(); if (w.confetti) confetti(e.color);
  changed(); renderWheels(); renderHistory(); updateSummary(); draw(); $('keepWinnerBtn').focus();
}
function finishResult(remove, stopChain = false) {
  if (!pendingResult) return;
  const result = pendingResult, alreadyRemoved = result.action === 'removed';
  if (!alreadyRemoved) { result.action = remove ? 'removed' : 'kept'; if (remove) { snapshotBase(current()); removeEntry(result.entryId, false, true); } }
  pendingResult = null; highlight = null; $('resultDialog').close();
  if (chainRun) {
    chainRun.results.push(structuredClone(result));
    if (!stopChain && chainRun.step < chainRun.wheelIds.length - 1) {
      chainRun.step++;
      const next = state.wheels.find(w => w.id === chainRun.wheelIds[chainRun.step]);
      if (next && next.entries.length && !(next.elimination === 'auto' && next.entries.length === 1)) {
        switchWheel(next.id, true); locked(true); changed();
        setTimeout(() => spin(), 260); return;
      }
      notify('Sıradaki çark uygun değil; zincir özeti gösteriliyor.');
    }
    state.lastChain = { time: Date.now(), results: chainRun.results, complete: !stopChain && chainRun.results.length === chainRun.wheelIds.length };
    chainRun = null; locked(false); changed(); renderAll(); showChainSummary(); return;
  }
  locked(false); changed(); renderAll(); $('spinBtn').focus();
}
function removeEntry(id, doRender = true, fromResult = false) {
  const w = current(), index = w.entries.findIndex(e => e.id === id);
  if (index < 0) return;
  undo = { wheelId: w.id, index, entry: structuredClone(w.entries[index]) };
  w.entries.splice(index, 1); rotation = 0; changed();
  if (doRender) { renderEntries(); renderWheels(); renderDesign(); }
  if (!fromResult) notify('Seçenek silindi. İstersen geri alabilirsin.');
}
function addNames(names) {
  const w = current(), valid = names.map(s => s.trim()).filter(Boolean);
  if (!valid.length) { notify('Önce bir isim yaz.'); return false; }
  const slots = MAX_ENTRIES - w.entries.length;
  if (slots <= 0) { notify('En fazla 200 seçenek ekleyebilirsin.'); return false; }
  const cols = paletteOf(w);
  valid.slice(0, slots).forEach(name => w.entries.push(entry(name.slice(0, 100), w.entries.length, cols)));
  rotation = 0; changed(); renderAll();
  if (valid.length > slots) notify('200 seçenek sınırı nedeniyle ilk ' + slots + ' isim eklendi.');
  return true;
}
function confirmAction(title, message) {
  return new Promise(resolve => {
    const d = $('confirmDialog'); $('confirmTitle').textContent = title; $('confirmText').textContent = message;
    let resolved = false;
    const finish = v => { if (resolved) return; resolved = true; d.close(); resolve(v); };
    $('confirmOkay').onclick = () => finish(true); $('confirmCancel').onclick = () => finish(false);
    d.oncancel = e => { e.preventDefault(); finish(false); };
    d.showModal();
  });
}
async function compressImage(file, limit) {
  if (!file) return '';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw Error('JPG, PNG veya WebP dosyası seç.');
  if (file.size > 20 * 1024 * 1024) throw Error('Görsel en fazla 20 MB olabilir.');
  const bitmap = await createImageBitmap(file);
  if (bitmap.width * bitmap.height > 80000000) { bitmap.close(); throw Error('Görselin boyutları çok büyük. Daha küçük bir görsel seç.'); }
  const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bitmap.width * scale)); c.height = Math.max(1, Math.round(bitmap.height * scale));
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height); bitmap.close();
  return c.toDataURL('image/webp', .86);
}
function openImageEditor(id) { imageEntryId = id; updateImageEditor(); $('imageDialog').showModal(); }
function updateImageEditor() {
  const e = current().entries.find(e => e.id === imageEntryId); if (!e) return;
  $('editImagePreview').classList.toggle('hidden', !e.image); $('removeEntryImageBtn').disabled = !e.image;
  if (e.image) $('editImagePreview').src = e.image; else $('editImagePreview').removeAttribute('src');
  $('entryImageSizeInput').value = e.imageSize; $('entryImageSizeLabel').textContent = '· %' + e.imageSize;
  $('entryImageShapeSelect').value = e.imageShape;
  const previewSize = Math.min(240, Math.round(145 * e.imageSize / 100));
  $('editImagePreview').style.width = previewSize + 'px'; $('editImagePreview').style.height = previewSize + 'px';
  $('editImagePreview').style.borderRadius = e.imageShape === 'circle' ? '50%' : e.imageShape === 'square' ? '0' : '18px';
}
async function download(name, content, type) {
  const blob = new Blob([content], { type });
  // Telefonda paylaş menüsü (Dosyalara kaydet, Drive, WhatsApp…)
  try {
    const file = new File([blob], name, { type });
    if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return true; }
  } catch (e) { if (e && e.name === 'AbortError') return false; }
  const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}
function backupName() { const d = new Date(), p = n => String(n).padStart(2, '0'); return 'Cark-Atolyesi-Yedek-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + '-' + p(d.getMinutes()) + '.json'; }
function backupJSON() { return JSON.stringify({ format: 'cark-atolyesi', version: 1, theme: state.theme, wheels: state.wheels, lists: state.lists, history: state.history, chain: state.chain, lastChain: state.lastChain }, null, 2); }

/* ---------- Yedek / içe aktarma ---------- */
function validImage(v) { return typeof v === 'string' && v.length < 4000000 && (!v || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v)); }
function cleanImportedEntry(e, i) {
  if (!e || !validImage(e.image || '')) throw Error('Geçersiz seçenek görseli.');
  return { name: String(e.name || 'İsimsiz seçenek').slice(0, 100), color: /^#[a-fA-F0-9]{6}$/.test(e.color) ? e.color : palettes[0].colors[i % 8], image: e.image || '',
    weight: WheelCore.weight(e, true), imageSize: WheelCore.clamp(Number(e.imageSize) || 100, 40, 220),
    imageShape: ['circle', 'square', 'rounded'].includes(e.imageShape) ? e.imageShape : 'circle' };
}
function sanitizeImport(data) {
  if (!data || data.format !== 'cark-atolyesi' || data.version !== 1 || !Array.isArray(data.wheels) || data.wheels.length > 100) throw Error('Bu dosya geçerli bir Çark Atölyesi yedeği değil.');
  const lists = Array.isArray(data.lists) ? data.lists.slice(0, MAX_LISTS).map(l => {
    if (!l || !Array.isArray(l.entries) || l.entries.length > 200) throw Error('Geçersiz liste.');
    return { id: uid(), oldId: l.id, name: String(l.name || 'İsimsiz liste').slice(0, 60), entries: l.entries.map(cleanImportedEntry), updated: Number.isFinite(l.updated) ? l.updated : Date.now() };
  }) : [];
  const listMap = new Map(lists.map(l => [l.oldId, l.id])); lists.forEach(l => delete l.oldId);
  if (!data.wheels.length && !lists.length) throw Error('Yedekte çark ya da liste yok.');
  const wheels = data.wheels.map(raw => {
    if (!raw || !Array.isArray(raw.entries) || raw.entries.length > 200) throw Error('Geçersiz çark.');
    const w = newWheel(String(raw.name || 'İsimsiz çark').slice(0, 60));
    w.entries = raw.entries.map((e, i) => Object.assign({ id: uid() }, cleanImportedEntry(e, i)));
    w.shape = WheelCore.SHAPES.includes(raw.shape) ? raw.shape : 'circle';
    w.animation = ['classic', 'turbo', 'swing'].includes(raw.animation) ? raw.animation : 'classic';
    w.duration = [3, 5, 8].includes(raw.duration) ? raw.duration : 5;
    w.sound = ['wood', 'arcade', 'bell', 'drum', 'space'].includes(raw.sound) ? raw.sound : 'wood';
    w.volume = Number.isFinite(raw.volume) ? WheelCore.clamp(raw.volume, 0, 100) : 55;
    w.confetti = raw.confetti !== false; w.bulbs = raw.bulbs !== false;
    if (!validImage(raw.background || '')) throw Error('Geçersiz arka plan.');
    w.background = raw.background || ''; w.bgDim = Number.isFinite(raw.bgDim) ? WheelCore.clamp(raw.bgDim, 0, 80) : 25;
    w.wheelBg = !!raw.wheelBg; w.weighted = !!raw.weighted; w.elimination = raw.elimination === 'auto' ? 'auto' : 'manual';
    w.imageScale = WheelCore.clamp(Number(raw.imageScale) || 100, 40, 220);
    w.spins = Number.isSafeInteger(raw.spins) && raw.spins >= 0 ? raw.spins : 0;
    w.palette = Number.isInteger(raw.palette) && palettes[raw.palette] ? raw.palette : 0;
    w.listId = listMap.get(raw.listId) || '';
    w.base = Array.isArray(raw.base) && raw.base.length <= 200 ? raw.base.map(cleanImportedEntry) : null;
    return w;
  });
  const idMap = new Map(data.wheels.map((w, i) => [w.id, wheels[i].id]));
  const chainIds = new Map();
  function cleanResult(h) {
    if (!h || !validImage(h.image || '')) throw Error('Geçersiz sonuç geçmişi.');
    if (typeof h.chainId === 'string' && !chainIds.has(h.chainId)) chainIds.set(h.chainId, uid());
    return { id: uid(), wheelId: idMap.get(h.wheelId) || 'imported', wheelName: String(h.wheelName || 'İçe aktarılan çark').slice(0, 60),
      name: String(h.name || 'İsimsiz seçenek').slice(0, 100), image: h.image || '',
      time: Number.isFinite(h.time) && h.time > 0 && h.time < 8640000000000000 ? h.time : Date.now(),
      entryId: '', action: h.action === 'removed' ? 'removed' : 'kept', chance: Number.isFinite(h.chance) ? WheelCore.clamp(h.chance, 0, 1) : null,
      chainId: chainIds.get(h.chainId) || '', chainStep: Number.isInteger(h.chainStep) ? WheelCore.clamp(h.chainStep, 1, 10) : null };
  }
  const history = Array.isArray(data.history) ? data.history.slice(0, 200).map(cleanResult) : [];
  const chain = Array.isArray(data.chain) ? Array.from(new Set(data.chain.slice(0, 10).map(id => idMap.get(id)).filter(Boolean))) : [];
  const lastChain = data.lastChain && Array.isArray(data.lastChain.results) ? { time: Date.now(), complete: !!data.lastChain.complete, results: data.lastChain.results.slice(0, 10).map(cleanResult) } : null;
  return { wheels, lists, history, chain, lastChain };
}
function confetti(winColor) {
  const canvas = $('confettiCanvas'), rect = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cols = [winColor, winColor, '#ffffff', TV.rim1, ...current().entries.map(e => e.color).slice(0, 8)];
  const particles = Array.from({ length: 150 }, (_, i) => {
    const burst = i < 90, a = Math.random() * TAU, sp = 4 + Math.random() * 9;
    return { x: burst ? rect.width / 2 : Math.random() * rect.width, y: burst ? rect.height * .45 : -20 - Math.random() * 200,
      vx: burst ? Math.cos(a) * sp : (Math.random() - .5) * 2, vy: burst ? Math.sin(a) * sp - 4 : 2 + Math.random() * 3,
      color: cols[randomInt(cols.length)], angle: Math.random() * TAU, spin: (Math.random() - .5) * .3, round: Math.random() < .3, s: 4 + Math.random() * 5 };
  });
  let last = performance.now(); const started = last;
  function frame(now) {
    const dt = Math.min(2, (now - last) / 16.67); last = now;
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.globalAlpha = Math.max(0, 1 - (now - started) / 2800);
    particles.forEach(p => {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += .18 * dt; p.vx *= .99; p.angle += p.spin * dt;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle); ctx.fillStyle = p.color;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, TAU); ctx.fill(); } else ctx.fillRect(-p.s / 2, -p.s * .7, p.s, p.s * 1.4 * Math.abs(Math.cos(p.angle * 2)) + 1);
      ctx.restore();
    });
    if (now - started < 2800) requestAnimationFrame(frame); else ctx.clearRect(0, 0, rect.width, rect.height);
  }
  requestAnimationFrame(frame);
}

/* ---------- Olaylar ---------- */
function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach(t => { t.classList.toggle('active', t === b); t.setAttribute('aria-selected', t === b); });
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('active', p.id === 'pane-' + b.dataset.tab));
    if (b.dataset.tab === 'history') renderHistory();
    if (b.dataset.tab === 'lists') renderLists();
  });
  $('nameInput').oninput = () => { current().name = $('nameInput').value; changed(false); renderWheels(); };
  $('nameInput').onblur = () => { current().name = $('nameInput').value.trim() || 'İsimsiz çark'; $('nameInput').value = current().name; changed(false); renderWheels(); };
  $('addEntryBtn').onclick = () => { if (addNames([$('entryInput').value])) $('entryInput').value = ''; $('entryInput').focus(); };
  $('entryInput').onkeydown = e => { if (e.key === 'Enter') $('addEntryBtn').click(); };
  $('bulkBtn').onclick = () => { if (addNames($('bulkInput').value.split(/\r?\n/))) $('bulkInput').value = ''; };
  $('undoBtn').onclick = () => {
    if (!undo || undo.wheelId !== current().id) return;
    if (current().entries.length >= MAX_ENTRIES) { notify('Geri almak için önce bir seçeneği sil.'); return; }
    current().entries.splice(Math.min(undo.index, current().entries.length), 0, undo.entry);
    undo = null; changed(); renderAll(); notify('Seçenek geri alındı.');
  };
  $('shuffleBtn').onclick = () => {
    const a = current().entries; if (a.length < 2) return;
    for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    rotation = 0; changed(); renderEntries(); notify('Seçeneklerin sırası karıştırıldı.');
  };
  $('clearEntriesBtn').onclick = async () => {
    const w = current(); if (!w.entries.length) return;
    if (!await confirmAction('Tüm seçenekler silinsin mi?', w.entries.length + ' seçenek çarktan kaldırılacak.' + (w.listId ? ' Bağlı liste kütüphanede durur; ↺ ile geri getirebilirsin.' : ' Saklamak istersen önce “Listeyi kaydet” de.'))) return;
    w.entries = []; rotation = 0; undo = null; changed(); renderAll();
  };
  $('quickSaveListBtn').onclick = () => openListDialog('save');
  $('saveListBtn').onclick = () => openListDialog('save');
  $('listOkay').onclick = commitListDialog;
  $('listCancel').onclick = () => $('listDialog').close();
  $('listNameInput').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commitListDialog(); } };
  $('resetPill').onclick = resetToList;
  $('bannerResetBtn').onclick = resetToList;
  $('spinBtn').onclick = () => spin();
  $('removeWinnerBtn').onclick = () => finishResult(true);
  $('keepWinnerBtn').onclick = () => finishResult(false);
  $('resultDialog').oncancel = e => { e.preventDefault(); finishResult(false); };
  $('newBtn').onclick = () => {
    if (state.wheels.length >= 100) { notify('En fazla 100 çark kaydedebilirsin.'); return; }
    const w = newWheel(); state.wheels.push(w); switchWheel(w.id); $('nameInput').focus(); $('nameInput').select();
  };
  $('duplicateBtn').onclick = () => {
    if (state.wheels.length >= 100) { notify('En fazla 100 çark kaydedebilirsin.'); return; }
    const copy = structuredClone(current()); copy.id = uid(); copy.name = (copy.name + ' · Kopya').slice(0, 60);
    copy.entries.forEach(e => e.id = uid()); copy.spins = 0; state.wheels.push(copy); switchWheel(copy.id); notify('Çarkın bir kopyası oluşturuldu.');
  };
  $('deleteWheelBtn').onclick = async () => {
    const w = current();
    if (!await confirmAction('Çark silinsin mi?', w.name + ' çarkı silinecek. Kayıtlı listelerin kütüphanede kalır.')) return;
    state.wheels = state.wheels.filter(x => x.id !== w.id); state.chain = state.chain.filter(id => id !== w.id);
    if (!state.wheels.length) state.wheels.push(newWheel());
    state.activeId = state.wheels[0].id; rotation = 0; undo = null; changed(); renderAll(); notify('Çark silindi. Sonuçları tüm sonuçlarda saklanır.');
  };
  document.querySelectorAll('[data-shape]').forEach(b => b.onclick = () => { current().shape = b.dataset.shape; changed(); renderDesign(); });
  [['animationSelect', 'animation'], ['durationSelect', 'duration'], ['soundSelect', 'sound'], ['volumeInput', 'volume'], ['bgDimInput', 'bgDim']].forEach(([id, key]) => {
    $(id).oninput = () => {
      current()[key] = ['duration', 'volume', 'bgDim'].includes(key) ? Number($(id).value) : $(id).value;
      if (key === 'volume' && audioMaster) audioMaster.gain.value = current().volume / 100 * .42;
      changed(); renderDesign();
    };
  });
  [['confettiInput', 'confetti'], ['wheelBgInput', 'wheelBg'], ['bulbsInput', 'bulbs']].forEach(([id, key]) => $(id).onchange = () => { current()[key] = $(id).checked; changed(); });
  THEMES.forEach(t => {
    const b = document.createElement('button'); b.className = 'theme-btn'; b.dataset.theme = t.id;
    const i = document.createElement('i'); i.style.background = 'linear-gradient(135deg,' + t.a + ',' + t.b + ')';
    b.append(i, document.createTextNode(t.name));
    b.onclick = () => { state.theme = t.id; applyTheme(); changed(); renderDesign(); };
    $('themeGrid').append(b);
  });
  palettes.forEach((p, i) => {
    const b = document.createElement('button'); b.title = p.name; b.setAttribute('aria-label', p.name + ' paletini uygula');
    const sw = document.createElement('span');
    p.colors.slice(0, 6).forEach(color => { const dot = document.createElement('i'); dot.style.background = color; sw.append(dot); });
    b.append(sw, document.createTextNode(p.name));
    b.onclick = () => { const w = current(); w.palette = i; w.entries.forEach((e, k) => e.color = p.colors[k % p.colors.length]); changed(); renderEntries(); renderWheels(); notify(p.name + ' paleti uygulandı.'); };
    $('palette').append(b);
  });
  $('previewSoundBtn').onclick = async () => { await startAudio(); soundTick(); setTimeout(soundWin, 200); };
  $('backgroundBtn').onclick = () => $('backgroundFile').click();
  $('backgroundFile').onchange = async () => {
    const file = $('backgroundFile').files[0], w = current();
    try { const src = await compressImage(file, 1600); if (src) { w.background = src; changed(); renderDesign(); notify('Arka plan kaydedildi.'); } } catch (e) { notify(e.message); }
    $('backgroundFile').value = '';
  };
  $('clearBackgroundBtn').onclick = () => { current().background = ''; changed(); renderDesign(); };
  $('chooseEntryImageBtn').onclick = () => $('imageFile').click();
  $('imageFile').onchange = async () => {
    const id = imageEntryId, w = current();
    try { const src = await compressImage($('imageFile').files[0], 320), e = w.entries.find(e => e.id === id); if (e && src) { e.image = src; changed(); renderEntries(); updateImageEditor(); notify('Seçenek görseli kaydedildi.'); } } catch (e) { notify(e.message); }
    $('imageFile').value = '';
  };
  $('removeEntryImageBtn').onclick = () => { const e = current().entries.find(e => e.id === imageEntryId); if (e) { e.image = ''; changed(); renderEntries(); updateImageEditor(); } };
  $('closeImageBtn').onclick = () => $('imageDialog').close();
  $('saveWheelBtn').onclick = async () => {
    clearTimeout(saveTimer); if (db) await persist();
    if (db && $('saveStatus').textContent === 'Tüm değişiklikler kaydedildi') notify('Çarkın kaydedildi. Kapatıp açtığında burada olacak.');
  };
  $('historyFilter').onchange = renderHistory;
  $('clearHistoryBtn').onclick = async () => {
    if (!filteredHistory().length) { notify('Temizlenecek sonuç yok.'); return; }
    if (!await confirmAction('Sonuç geçmişi temizlensin mi?', $('historyFilter').value === 'all' ? 'Tüm sonuç geçmişi silinecek.' : 'Yalnızca bu çarkın sonuçları silinecek.')) return;
    state.history = $('historyFilter').value === 'all' ? [] : state.history.filter(h => h.wheelId !== current().id);
    changed(false); renderHistory();
  };
  $('exportHistoryBtn').onclick = () => {
    const quote = v => '"' + String(v).replace(/"/g, '""') + '"';
    const safe = v => /^[=+@\-\t\r]/.test(v) ? "'" + v : v;
    const rows = [['Tarih', 'Çark', 'Sonuç', 'İşlem'], ...filteredHistory().map(h => [new Date(h.time).toLocaleString('tr-TR'), safe(h.wheelName), safe(h.name), h.action === 'removed' ? 'Çarktan silindi' : 'Çarkta tutuldu'])];
    download('Cark-Sonuclari.csv', '﻿' + rows.map(r => r.map(quote).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  };
  $('backupBtn').onclick = () => {
    download(backupName(), backupJSON(), 'application/json');
    notify('Çarklar, listeler, görseller ve sonuçlar yedeğe eklendi.');
  };
  $('importBtn').onclick = () => $('importFile').click();
  $('importFile').onchange = async () => {
    const file = $('importFile').files[0]; if (!file) return;
    let data;
    try {
      if (file.size > 150 * 1024 * 1024) throw Error('Yedek en fazla 150 MB olabilir.');
      data = sanitizeImport(JSON.parse(await file.text()));
    } catch (e) { notify('İçe aktarılamadı: ' + e.message); $('importFile').value = ''; return; }
    $('importFile').value = '';
    openImportDialog(data);
  };
  // İçe aktarma penceresi: Ekle (mevcutlar kalır) / Değiştir (mevcutlar silinir, önce yedek)
  function openImportDialog(data) {
    const d = $('importDialog'), addOk = state.wheels.length + data.wheels.length <= 100;
    const realWheels = state.wheels.filter(w => w.entries.length).length;
    $('importFileInfo').textContent = 'Dosyada ' + data.wheels.length + ' çark, ' + data.lists.length + ' liste ve ' + data.history.length + ' sonuç var.';
    $('importReplaceInfo').textContent = 'Silinecek: ' + state.wheels.length + ' çark (' + realWheels + ' tanesi dolu), ' + state.lists.length + ' kayıtlı liste ve ' + state.history.length + ' sonuç. Yalnızca dosyadakiler kalacak.';
    $('importAddNote').textContent = addOk ? 'Mevcut çarkların ve listelerin durur, dosyadakiler yanına eklenir. Aynı isimli listeler güncellenir.' : 'Eklersen çark sayısı 100 sınırını aşıyor. "Değiştir"i seçebilirsin.';
    $('importModeAdd').disabled = !addOk;
    $('importModeAdd').checked = addOk; $('importModeReplace').checked = !addOk;
    $('importBackupChk').checked = true;
    const sync = () => {
      const rep = $('importModeReplace').checked;
      $('importReplaceBox').hidden = !rep;
      $('importOkBtn').textContent = rep ? 'Hepsini sil ve yükle' : 'Ekle';
      $('importOkBtn').className = 'btn ' + (rep ? 'danger' : 'primary');
    };
    $('importModeAdd').onchange = sync; $('importModeReplace').onchange = sync; sync();
    $('importCancelBtn').onclick = () => d.close();
    $('importOkBtn').onclick = async () => {
      if ($('importModeReplace').checked) {
        if ($('importBackupChk').checked) {
          const ok = await download(backupName(), backupJSON(), 'application/json');
          if (!ok) { notify('Yedek kaydedilmedi, hiçbir şey silinmedi.'); return; }
        }
        d.close();
        if (!await confirmAction('Emin misin?', 'Mevcut ' + state.wheels.length + ' çark, ' + state.lists.length + ' liste ve ' + state.history.length + ' sonuç silinecek; yerine dosyadakiler gelecek.')) { notify('Vazgeçildi, hiçbir şey silinmedi.'); return; }
        replaceWith(data);
      } else {
        if (!addOk) return;
        d.close(); addFrom(data);
      }
    };
    d.showModal();
  }
  function replaceWith(data) {
    state.wheels = data.wheels.length ? data.wheels : [newWheel()];
    state.lists = data.lists; state.history = data.history.sort((a, b) => b.time - a.time).slice(0, 200);
    state.chain = data.chain; state.lastChain = data.lastChain;
    state.activeId = state.wheels[0].id; rotation = 0; undo = null;
    switchWheel(state.wheels[0].id); renderAll();
    notify('Eski kayıtlar silindi; ' + data.wheels.length + ' çark ve ' + data.lists.length + ' liste yüklendi.');
  }
  function addFrom(data) {
    try {
      // Aynı isimli listeler güncellenir, yeniler eklenir
      let addedLists = 0;
      data.lists.forEach(l => {
        const same = state.lists.find(x => x.name.toLocaleLowerCase('tr') === l.name.toLocaleLowerCase('tr'));
        if (same) { same.entries = l.entries; same.updated = Math.max(same.updated, l.updated); data.wheels.forEach(w => { if (w.listId === l.id) w.listId = same.id; }); }
        else if (state.lists.length < MAX_LISTS) { state.lists.push(l); addedLists++; }
      });
      state.wheels.push(...data.wheels);
      if (data.chain.length) state.chain = data.chain;
      if (data.lastChain) state.lastChain = data.lastChain;
      state.history = [...state.history, ...data.history].sort((a, b) => b.time - a.time).slice(0, 200);
      if (data.wheels.length) switchWheel(data.wheels[0].id); else { changed(false); renderAll(); }
      notify(data.wheels.length + ' çark ve ' + data.lists.length + ' liste içe aktarıldı. Mevcutların da saklandı.');
    } catch (e) { notify('İçe aktarılamadı: ' + e.message); }
  }
  $('fullscreenBtn').onclick = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { notify('Tam ekran bu cihazda desteklenmiyor. Bilgisayarda F11 tuşunu kullanabilirsin.'); }
  };
  document.addEventListener('keydown', e => {
    if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); spin(); }
  });
  new ResizeObserver(draw).observe($('wheelCanvas'));
  window.addEventListener('pagehide', () => { if (db) { clearTimeout(saveTimer); persist(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && db) { clearTimeout(saveTimer); persist(); } });
}
async function init() {
  try { db = await openDatabase(); state = await readState(); }
  catch (e) {
    $('saveStatus').textContent = 'Kayıt kapalı · Yedekle'; $('saveStatus').style.color = 'var(--danger)';
    notify('Yerel kayıt açılamadı. Çarklarını kaybetmemek için Yedekle düğmesini kullan.');
  }
  if (!state || !Array.isArray(state.wheels) || !state.wheels.length) {
    const first = newWheel('İsim çarkım', true), second = newWheel('Bu akşam ne yapalım?');
    second.entries = ['Film izle', 'Oyun oyna', 'Kitap oku', 'Yürüyüş yap', 'Müzik dinle', 'Bir şeyler çiz'].map((n, i) => entry(n, i, palettes[4].colors)); second.palette = 4;
    const list = { id: uid(), name: 'Arkadaşlar', entries: first.entries.map(cleanEntry), updated: Date.now() };
    first.listId = list.id;
    state = { version: 1, theme: 'ametist', activeId: first.id, wheels: [first, second], lists: [list], history: [] };
  }
  state.history = state.history || [];
  state.history.forEach(h => { if (h.action === 'pending') h.action = 'kept'; });
  state.lists = Array.isArray(state.lists) ? state.lists : [];
  state.theme = THEMES.some(t => t.id === state.theme) ? state.theme : 'ametist';
  state.wheels.forEach(w => {
    WheelCore.normalizeWheel(w);
    w.palette = Number.isInteger(w.palette) && palettes[w.palette] ? w.palette : 0;
    w.bulbs = w.bulbs !== false;
    w.listId = typeof w.listId === 'string' && state.lists.some(l => l.id === w.listId) ? w.listId : '';
    w.base = Array.isArray(w.base) && w.base.length ? w.base : null;
  });
  state.chain = Array.isArray(state.chain) ? Array.from(new Set(state.chain.filter(id => state.wheels.some(w => w.id === id)))).slice(0, 10) : [];
  state.lastChain = state.lastChain || null;
  applyTheme();
  bindEvents(); bindExtraEvents(); renderAll();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  if (db) await persist();
}

/* ---------- Oyun paneli ve zincir ---------- */
function renderGame() {
  const w = current(); $('eliminationSelect').value = w.elimination;
  const survivor = w.elimination === 'auto' && w.entries.length === 1;
  $('survivorNote').classList.toggle('hidden', !survivor);
  if (survivor) $('survivorNote').textContent = '🏆 Son kalan: ' + w.entries[0].name;
  const selector = $('chainAddSelect'); selector.replaceChildren();
  state.wheels.forEach(wheel => { const option = document.createElement('option'); option.value = wheel.id; option.textContent = wheel.name + ' (' + wheel.entries.length + ')'; selector.append(option); });
  selector.value = current().id;
  const list = $('chainList'); list.replaceChildren();
  state.chain.forEach((id, index) => {
    const wheel = state.wheels.find(item => item.id === id); if (!wheel) return;
    const row = document.createElement('div'); row.className = 'chain-row';
    const num = document.createElement('span'); num.className = 'chain-index'; num.textContent = index + 1;
    const text = document.createElement('span'); text.className = 'chain-name'; text.textContent = wheel.name;
    const up = document.createElement('button'); up.className = 'btn'; up.textContent = '↑'; up.disabled = index === 0; up.setAttribute('aria-label', 'Çarkı yukarı taşı');
    up.onclick = () => { [state.chain[index - 1], state.chain[index]] = [state.chain[index], state.chain[index - 1]]; changed(false); renderGame(); };
    const down = document.createElement('button'); down.className = 'btn'; down.textContent = '↓'; down.disabled = index === state.chain.length - 1; down.setAttribute('aria-label', 'Çarkı aşağı taşı');
    down.onclick = () => { [state.chain[index + 1], state.chain[index]] = [state.chain[index], state.chain[index + 1]]; changed(false); renderGame(); };
    const remove = document.createElement('button'); remove.className = 'btn danger'; remove.textContent = '×'; remove.setAttribute('aria-label', 'Çarkı zincirden çıkar');
    remove.onclick = () => { state.chain.splice(index, 1); changed(false); renderGame(); };
    row.append(num, text, up, down, remove); list.append(row);
  });
  if (!state.chain.length) { const empty = document.createElement('div'); empty.className = 'empty'; empty.textContent = 'Üstten bir çark seç ve ＋ düğmesine bas. En az iki çark ekle.'; list.append(empty); }
  $('startChainBtn').disabled = state.chain.length < 2;
  $('lastChainBtn').disabled = !state.lastChain;
}
async function startChain() {
  if (spinning || pendingResult || drag || chainRun) return;
  if (state.chain.length < 2) { notify('Zincire en az iki çark ekle.'); return; }
  for (const id of state.chain) {
    const w = state.wheels.find(w => w.id === id);
    if (!w || !w.entries.length) { notify('Zincirdeki her çarka en az bir seçenek eklemelisin.'); return; }
    if (w.elimination === 'auto' && w.entries.length === 1) { notify(w.name + ' elemesi bitmiş. ↺ ile listeyi geri getir ya da eleme modunu kapat.'); return; }
  }
  chainRun = { id: uid(), wheelIds: state.chain.slice(), step: 0, results: [] };
  switchWheel(chainRun.wheelIds[0], true); locked(true); await spin();
}
function showChainSummary() {
  const summary = state.lastChain; if (!summary) return;
  $('chainSummaryTitle').textContent = summary.complete ? 'Çark zincirinin sonucu' : 'Tamamlanan adımlar';
  $('chainSummaryText').textContent = summary.complete ? 'Çarkların seçimleri bir arada. Her seçim sonuç geçmişine de kaydedildi.' : 'Zincir erken bitirildi. Tamamlanan seçimler sonuç geçmişine kaydedildi.';
  const list = $('chainSummaryList'); list.replaceChildren();
  summary.results.forEach((result, index) => {
    const row = document.createElement('div'); row.className = 'chain-row';
    const num = document.createElement('span'); num.className = 'chain-index'; num.textContent = index + 1; row.append(num);
    if (result.image) { const image = document.createElement('img'); image.src = result.image; image.alt = ''; row.append(image); }
    const text = document.createElement('div'); text.className = 'chain-name';
    const name = document.createElement('small'); name.textContent = result.wheelName;
    const winner = document.createElement('span'); winner.className = 'chain-result'; winner.textContent = result.name + (result.action === 'removed' ? ' · silindi' : '');
    text.append(name, winner); row.append(text); list.append(row);
  });
  $('chainDialog').showModal();
}

// Çarkı fare/dokunmatik işaretçiyle döndürür. Göbeğe dokunmak da döndürür.
function bindDrag() {
  const canvas = $('wheelCanvas');
  const angleFor = event => { const rect = canvas.getBoundingClientRect(); return Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2); };
  canvas.addEventListener('pointerdown', event => {
    const w = current();
    if (event.button !== 0 || !event.isPrimary || spinning || pendingResult || chainRun || !w.entries.length || (w.elimination === 'auto' && w.entries.length === 1)) return;
    const rect = canvas.getBoundingClientRect(), x = event.clientX - rect.left - rect.width / 2, y = event.clientY - rect.top - rect.height / 2, distance = Math.hypot(x, y);
    if (distance < rect.width * HUB_FRAC) { event.preventDefault(); spin(); return; }
    const outer = WheelCore.radiusAt(w.shape, w.entries.length, Math.atan2(y, x) - rotation, rect.width * R_FRAC) + rect.width * RIM_FRAC;
    if ((w.shape === 'ring' && distance < rect.width * R_FRAC * 0.34) || distance > outer + 10) return;
    event.preventDefault(); canvas.setPointerCapture(event.pointerId);
    const now = performance.now(); drag = { id: event.pointerId, angle: angleFor(event), travel: 0, lastDelta: 0, samples: [{ time: now, rotation }] };
    canvas.classList.add('dragging'); locked(true); startAudio(); updateSummary(); $('spinBtn').textContent = 'TUT, ÇEVİR VE BIRAK';
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return; event.preventDefault();
    const next = angleFor(event), delta = WheelCore.angularDelta(next, drag.angle); drag.angle = next; drag.lastDelta = delta; drag.travel += Math.abs(delta); rotation += delta;
    const now = performance.now(); drag.samples.push({ time: now, rotation }); drag.samples = drag.samples.filter(sample => now - sample.time <= 160);
    if (drag.samples.length > 16) drag.samples.shift(); draw();
  });
  const release = (event, cancelled = false) => {
    if (!drag || event.pointerId !== drag.id) return;
    const gesture = drag; drag = null; canvas.classList.remove('dragging');
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    locked(false); updateSummary();
    if (cancelled || gesture.travel < 0.08) { draw(); return; }
    const first = gesture.samples[0], last = gesture.samples[gesture.samples.length - 1];
    const speed = last.time > first.time ? (last.rotation - first.rotation) / ((last.time - first.time) / 1000) : gesture.lastDelta * 10;
    spin({ fromDrag: true, direction: Math.sign(speed || gesture.lastDelta) || 1, speed: Math.abs(speed) });
  };
  canvas.addEventListener('pointerup', event => release(event));
  canvas.addEventListener('pointercancel', event => release(event, true));
  canvas.addEventListener('lostpointercapture', event => release(event, true));
}
async function togglePresentation(value) {
  if (value === undefined) value = !presentation;
  presentation = value; document.body.classList.toggle('present', value);
  if (value && !document.fullscreenElement) { try { presentationOwnsFullscreen = true; await document.documentElement.requestFullscreen(); } catch { presentationOwnsFullscreen = false; } }
  else if (!value && presentationOwnsFullscreen) { presentationOwnsFullscreen = false; if (document.fullscreenElement) try { await document.exitFullscreen(); } catch { } }
  draw();
}
function bindExtraEvents() {
  $('weightedInput').onchange = () => { current().weighted = $('weightedInput').checked; changed(); renderEntries(); };
  $('eliminationSelect').onchange = () => { current().elimination = $('eliminationSelect').value; changed(); renderGame(); };
  $('imageScaleInput').oninput = () => { current().imageScale = Number($('imageScaleInput').value); changed(); $('imageScaleLabel').textContent = '· %' + current().imageScale; };
  $('entryImageSizeInput').oninput = () => { const e = current().entries.find(e => e.id === imageEntryId); if (e) { e.imageSize = Number($('entryImageSizeInput').value); changed(); updateImageEditor(); } };
  $('entryImageShapeSelect').onchange = () => { const e = current().entries.find(e => e.id === imageEntryId); if (e) { e.imageShape = $('entryImageShapeSelect').value; changed(); updateImageEditor(); } };
  $('chainAddBtn').onclick = () => {
    const id = $('chainAddSelect').value; if (!id) return;
    if (state.chain.length >= 10) { notify('Zincire en fazla 10 çark ekleyebilirsin.'); return; }
    if (state.chain.includes(id)) { notify('Bu çark zaten zincirde. Tekrar için çarkı çoğaltıp kopyasını ekle.'); return; }
    state.chain.push(id); changed(false); renderGame();
  };
  $('startChainBtn').onclick = startChain;
  $('lastChainBtn').onclick = showChainSummary;
  $('endChainBtn').onclick = () => finishResult(false, true);
  $('closeChainSummaryBtn').onclick = () => $('chainDialog').close();
  $('presentationBtn').onclick = () => togglePresentation();
  $('exitPresentationBtn').onclick = () => togglePresentation(false);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && presentation && !document.querySelector('dialog[open]')) togglePresentation(false); });
  document.addEventListener('fullscreenchange', () => { if (presentationOwnsFullscreen && !document.fullscreenElement) { presentationOwnsFullscreen = false; presentation = false; document.body.classList.remove('present'); draw(); } });
  bindDrag();
}

init();
