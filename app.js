// MSK Reader: the HOST opens a file, everyone in the room reads it together.
// The host's browser keeps the file and sends it to the others in small pieces over the Free4Talk room.
import * as pdfjs from './vendor/pdf.min.js';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', import.meta.url).href;

const $ = s => document.querySelector(s);
const EMBEDDED = window.parent !== window;          // otherwise: solo test mode, you are the host
const f4t = EMBEDDED ? window.Free4Talk() : null;

const CHUNK = 16000;                                // bytes per message
const TICK = 40;                                    // ms between pieces for each viewer (about 400 KB/s)
const MAX_UPLOAD = 25 * 1024 * 1024;
const MAX_LINK = 100 * 1024 * 1024;
const KINDS = { pdf: 'pdf', docx: 'docx', txt: 'text', png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image' };
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const ext = name => (/\.([a-z0-9]+)$/i.exec(name)?.[1] || '').toLowerCase();

let me = EMBEDDED ? { id: '', role: '' } : { id: 'me', role: 'OWNER' };
let people = [];
let doc = null;            // {id, name, url?} or {id, name, size, total}
let bytes = null;          // Uint8Array: the whole file (host: from upload, viewer: once received)
let pos = { page: 0, frac: 0 };                     // where the host is
let follow = true;
let incoming = null;       // {id, parts, got, last}
const outbox = new Map();  // host: viewer id -> Set of piece numbers still to send

const isHost = () => me.role === 'OWNER';
const hostId = () => (people.find(p => p.role === 'OWNER') || (isHost() ? me : {})).id;
const others = () => people.map(p => p.id).filter(id => id !== me.id);

// ---- words -------------------------------------------------------------------
const W = {   // en, ur, hi, bn, ar
  upload: ['Upload file', 'فائل اپلوڈ کریں', 'फ़ाइल अपलोड करें', 'ফাইল আপলোড', 'رفع ملف'],
  link: ['Open link', 'لنک کھولیں', 'लिंक खोलें', 'লিংক খুলুন', 'فتح رابط'],
  close: ['Close file', 'فائل بند کریں', 'फ़ाइल बंद करें', 'ফাইল বন্ধ', 'إغلاق الملف'],
  open: ['Open', 'کھولیں', 'खोलें', 'খুলুন', 'فتح'],
  people: ['Host & viewers', 'ہوسٹ اور ناظرین', 'होस्ट और दर्शक', 'হোস্ট ও দর্শক', 'المضيف والمشاهدون'],
  host: ['Host', 'ہوسٹ', 'होस्ट', 'হোস্ট', 'المضيف'],
  you: ['You', 'آپ', 'आप', 'আপনি', 'أنت'],
  emptyHost: ['Upload a book, PDF or document. Everyone in the room will see it.', 'کتاب، PDF یا دستاویز اپلوڈ کریں۔ روم میں سب کو نظر آئے گی۔', 'किताब, PDF या दस्तावेज़ अपलोड करें। रूम में सबको दिखेगा।', 'বই, PDF বা নথি আপলোড করুন। রুমের সবাই দেখবে।', 'ارفع كتابًا أو PDF أو مستندًا ليراه الجميع.'],
  emptyViewer: ['Waiting for the host to open a file…', 'ہوسٹ کے فائل کھولنے کا انتظار ہے…', 'होस्ट के फ़ाइल खोलने का इंतज़ार है…', 'হোস্টের ফাইল খোলার অপেক্ষা…', 'بانتظار أن يفتح المضيف ملفًا…'],
  loading: ['Loading…', 'لوڈ ہو رہا ہے…', 'लोड हो रहा है…', 'লোড হচ্ছে…', 'جارٍ التحميل…'],
  following: ['✓ Following host', '✓ ہوسٹ کے ساتھ', '✓ होस्ट के साथ', '✓ হোস্টের সাথে', '✓ تتابع المضيف'],
  follow: ['Follow host', 'ہوسٹ کے ساتھ چلیں', 'होस्ट के साथ चलें', 'হোস্টের সাথে চলুন', 'تابع المضيف'],
  badType: ['Use a PDF, DOCX, TXT or picture. For a presentation, save it as PDF first.', 'PDF، DOCX، TXT یا تصویر دیں۔ پریزنٹیشن کو پہلے PDF میں Save کریں۔', 'PDF, DOCX, TXT या तस्वीर दें। प्रेज़ेंटेशन को पहले PDF में सेव करें।', 'PDF, DOCX, TXT বা ছবি দিন। প্রেজেন্টেশন আগে PDF করুন।', 'استخدم PDF أو DOCX أو TXT أو صورة. احفظ العرض التقديمي بصيغة PDF.'],
  tooBig: ['File is over 25 MB. Use “Open link” instead.', 'فائل 25 MB سے بڑی ہے۔ “لنک کھولیں” استعمال کریں۔', 'फ़ाइल 25 MB से बड़ी है। “लिंक खोलें” इस्तेमाल करें।', 'ফাইল ২৫ MB-র বেশি। “লিংক খুলুন” ব্যবহার করুন।', 'الملف أكبر من 25 ميغابايت. استخدم "فتح رابط".'],
  badLink: ['This link could not be opened. It must be a direct file link that allows other sites (Google Drive share links do not work).', 'یہ لنک نہیں کھلا۔ فائل کا سیدھا لنک چاہیے (Google Drive کا share لنک نہیں چلتا)۔', 'यह लिंक नहीं खुला। फ़ाइल का सीधा लिंक चाहिए (Google Drive का share लिंक नहीं चलता)।', 'লিংকটি খোলেনি। সরাসরি ফাইল লিংক দিন (Google Drive share লিংক চলে না)।', 'تعذر فتح الرابط. يلزم رابط مباشر للملف (روابط مشاركة Google Drive لا تعمل).'],
  badFile: ['This file could not be read (damaged or password protected).', 'فائل نہیں پڑھی جا سکی (خراب یا پاس ورڈ والی)۔', 'फ़ाइल नहीं पढ़ी जा सकी (खराब या पासवर्ड वाली)।', 'ফাইলটি পড়া যায়নি (নষ্ট বা পাসওয়ার্ডযুক্ত)।', 'تعذرت قراءة الملف (تالف أو محمي بكلمة مرور).'],
};
const LANGS = ['en', 'ur', 'hi', 'bn', 'ar'];
const store = {
  get(k, d) { try { return localStorage.getItem('mskreader.' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mskreader.' + k, v); } catch { /* blocked */ } },
};
let lang = store.get('lang', 'en');
const t = key => W[key][Math.max(0, LANGS.indexOf(lang))];
function setLang(l) {
  lang = LANGS.includes(l) ? l : 'en'; store.set('lang', lang);
  $('#lang').value = document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ur' || lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
  peopleSig = ''; ui();
}

let toastTimer;
function toast(text) { const e = $('#toast'); e.textContent = text; e.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { e.hidden = true; }, 5000); }

// ---- interface ---------------------------------------------------------------
let peopleSig = '';
function ui() {
  $('#hostbar').hidden = !isHost();
  $('#closeBtn').hidden = !doc;
  if (!isHost()) $('#linkForm').hidden = true;
  $('#tools').hidden = !doc;
  $('#viewer').hidden = !doc || !view.ready;
  $('#empty').hidden = !!doc && view.ready;
  $('#empty').textContent = doc ? t('loading') + (incoming ? ` ${Math.floor(incoming.got / incoming.parts.length * 100)}%` : '') : t(isHost() ? 'emptyHost' : 'emptyViewer');
  $('#progress').hidden = !incoming;
  if (incoming) $('#progress').value = incoming.got / incoming.parts.length;
  $('#docName').textContent = doc?.name || '';
  $('#pageGroup').hidden = view.pages.length < 2;
  $('#followBtn').hidden = isHost() || !doc;
  $('#followBtn').textContent = t(follow ? 'following' : 'follow') + (!follow && view.pages.length > 1 ? ` (${pos.page + 1})` : '');
  $('#followBtn').classList.toggle('on', follow);
  renderPeople();
}
function renderPeople() {
  const next = JSON.stringify([people, me, lang, document.documentElement.dataset.theme]);
  if (next === peopleSig) return;
  peopleSig = next;
  const box = $('#people'); box.textContent = '';
  const add = (nameNode, role) => {
    const d = document.createElement('div'); d.className = 'person'; d.append(nameNode);
    if (role) { const s = document.createElement('span'); s.className = 'sub'; s.textContent = role; d.append(s); }
    box.append(d);
  };
  if (!EMBEDDED) { const s = document.createElement('span'); s.className = 'who'; s.textContent = t('you'); add(s, t('host')); return; }
  const color = document.documentElement.dataset.theme === 'light' ? '#0f0f0f' : '#f1f1f1';
  for (const p of people) add(f4t.createClientIframe('name', p.id, { color, fontSize: '14px', height: '22px' }), p.role === 'OWNER' ? t('host') : '');
}

// ---- viewer ------------------------------------------------------------------
const viewer = $('#viewer');
const view = { ready: false, pages: [], pdf: null, zoom: 1, job: 0, url: '', observer: null };

function clearView() {
  view.job++; view.ready = false;
  view.observer?.disconnect();
  view.pdf?.destroy(); view.pdf = null;
  if (view.url) URL.revokeObjectURL(view.url);
  view.url = ''; view.pages = []; viewer.textContent = '';
}
const baseWidth = () => Math.max(200, Math.min(viewer.clientWidth - 24, 900));
function sizePage(p) {
  const w = baseWidth() * view.zoom;
  p.el.style.width = w + 'px'; p.el.style.height = w * p.ratio + 'px';
}

async function showFile(name, data) {
  clearView();
  const job = view.job, kind = KINDS[ext(name)];
  try {
    if (kind === 'pdf') {
      // pdf.js takes ownership of the buffer, so give it a copy (the host still needs to send the original)
      const pdf = await pdfjs.getDocument({ data: data.slice(), isEvalSupported: false, standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href }).promise;
      if (job !== view.job) return pdf.destroy();
      view.pdf = pdf;
      const pages = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const vp = (await pdf.getPage(n)).getViewport({ scale: 1 });
        if (job !== view.job) return;
        const el = document.createElement('div'); el.className = 'page'; el.dataset.i = n - 1;
        pages.push({ el, ratio: vp.height / vp.width, drawn: 0 });
      }
      view.pages = pages;
      viewer.append(...pages.map(p => p.el));
    } else if (kind === 'image') {
      view.url = URL.createObjectURL(new Blob([data], { type: MIME[ext(name)] }));
      const img = new Image(); img.src = view.url; img.alt = name;
      await img.decode();
      if (job !== view.job) return;
      const el = document.createElement('div'); el.className = 'page'; el.append(img);
      view.pages = [{ el, ratio: img.naturalHeight / img.naturalWidth }];
      viewer.append(el);
    } else {
      const el = document.createElement('div'); el.className = 'doc'; el.dir = 'auto';
      if (kind === 'text') { el.classList.add('plain'); el.textContent = new TextDecoder().decode(data); }
      else {
        const { value } = await window.mammoth.convertToHtml({ arrayBuffer: data.slice().buffer });
        if (job !== view.job) return;
        // the file comes from another person: keep only ordinary web links and embedded pictures
        const parsed = new DOMParser().parseFromString(value, 'text/html');
        parsed.querySelectorAll('a[href]').forEach(a => {
          if (/^https?:\/\//i.test(a.getAttribute('href'))) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.removeAttribute('href');
        });
        parsed.querySelectorAll('img').forEach(i => { if (!/^data:image\//i.test(i.getAttribute('src') || '')) i.remove(); });
        parsed.querySelectorAll('p,li,h1,h2,h3,h4,td').forEach(e => { e.dir = 'auto'; });
        el.append(...parsed.body.childNodes);
      }
      view.pages = [{ el }];
      viewer.append(el);
    }
  } catch (e) {
    console.error(e);
    if (job !== view.job) return;
    toast(t('badFile'));
    if (isHost()) closeDoc();
    return;
  }
  view.ready = true;
  viewer.hidden = false;
  ui();
  layout();
  viewer.scrollTo(0, 0);
  watchPages();
  $('#pageCount').textContent = '/ ' + view.pages.length;
  $('#pageNum').max = view.pages.length;
  showPageNumber();
  if (!isHost() && follow) goTo(pos);
}

function layout() {
  for (const p of view.pages) {
    if (p.ratio) sizePage(p);
    else { p.el.style.width = baseWidth() * view.zoom + 'px'; p.el.style.fontSize = 16 * view.zoom + 'px'; }
  }
}
// draw only the PDF pages near the screen, so a big book does not fill the memory
function watchPages() {
  view.observer?.disconnect();
  if (!view.pdf) return;
  view.observer = new IntersectionObserver(list => list.forEach(e => {
    const p = view.pages[e.target.dataset.i];
    if (!p) return;
    if (e.isIntersecting) draw(p, +e.target.dataset.i);
    else { p.drawn = 0; p.task?.cancel(); p.el.textContent = ''; }
  }), { root: viewer, rootMargin: '800px 0px' });
  view.pages.forEach(p => view.observer.observe(p.el));
}
async function draw(p, i) {
  const width = baseWidth() * view.zoom;
  if (p.drawn === width) return;
  p.drawn = width;
  const job = view.job;
  try {
    const page = await view.pdf.getPage(i + 1);
    if (job !== view.job || p.drawn !== width) return;
    const one = page.getViewport({ scale: 1 });
    let scale = width / one.width * Math.min(window.devicePixelRatio || 1, 2);
    scale = Math.min(scale, Math.sqrt(8e6 / (one.width * one.height)));      // canvas size limit on phones
    const vp = page.getViewport({ scale }), canvas = document.createElement('canvas');
    canvas.width = vp.width; canvas.height = vp.height;
    p.task?.cancel();
    p.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
    await p.task.promise;
    if (p.drawn === width) p.el.replaceChildren(canvas);
  } catch (e) { if (e?.name !== 'RenderingCancelledException') console.error(e); }
}

// position = page number + how far down that page (the same on every screen size)
function where() {
  const top = viewer.scrollTop;
  let i = view.pages.findIndex(p => p.el.offsetTop + p.el.offsetHeight > top + 1);
  if (i < 0) i = view.pages.length - 1;
  const el = view.pages[i]?.el;
  return el ? { page: i, frac: Math.max(0, Math.min(1, (top - el.offsetTop) / el.offsetHeight)) } : { page: 0, frac: 0 };
}
function goTo(p) {
  const el = view.pages[Math.min(p.page, view.pages.length - 1)]?.el;
  if (el && view.ready) { viewer.scrollTop = el.offsetTop + p.frac * el.offsetHeight; auto = viewer.scrollTop; }
}
function showPageNumber() { if (document.activeElement !== $('#pageNum')) $('#pageNum').value = where().page + 1; }

// A scroll right after touching the viewer is the reader's own: stop following the host.
let touched = 0, holding = false, sendTimer = 0, auto = -1;   // auto: where the app itself last scrolled to
const mine = () => { touched = Date.now(); };
['wheel', 'touchmove', 'keydown'].forEach(n => viewer.addEventListener(n, mine, { passive: true }));
viewer.addEventListener('pointerdown', () => { holding = true; mine(); });
addEventListener('pointerup', () => { if (holding) mine(); holding = false; });
function ownMove() { if (!isHost() && follow) { follow = false; ui(); } }
viewer.addEventListener('scroll', () => {
  showPageNumber();
  if (Math.abs(viewer.scrollTop - auto) > 2 && (holding || Date.now() - touched < 400)) { ownMove(); mine(); }
  if (isHost() && !sendTimer) sendTimer = setTimeout(() => { sendTimer = 0; if (view.ready) { pos = where(); broadcast(); } }, 150);
}, { passive: true });

function jump(page) {
  ownMove();
  goTo({ page: Math.max(0, Math.min(view.pages.length - 1, page)), frac: 0 });
}
function zoom(by) {
  if (!view.ready) return;
  const at = where();
  view.zoom = Math.max(0.5, Math.min(3, view.zoom * by));
  layout(); goTo(at); watchPages();
}
let resizeTimer;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!view.ready || !viewer.clientWidth) return;
    const at = !isHost() && follow ? pos : where();
    layout(); goTo(at); watchPages();
  }, 150);
}).observe(viewer);

// ---- sharing -----------------------------------------------------------------
function send(to, data) { if (f4t && to && (!Array.isArray(to) || to.length)) f4t.sendMessage(to, data); }
const state = () => ({ type: 'STATE', doc, pos });
function broadcast(to = others()) { send(to, state()); }

function openDoc(next, data) {          // host
  doc = next; bytes = data; pos = { page: 0, frac: 0 };
  outbox.clear(); broadcast(); ui();
  showFile(doc.name, bytes);
}
function closeDoc() { doc = null; bytes = null; outbox.clear(); clearView(); broadcast(); ui(); }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function upload(file) {
  if (!KINDS[ext(file.name)]) return toast(t('badType'));
  if (file.size > MAX_UPLOAD) return toast(t('tooBig'));
  const data = new Uint8Array(await file.arrayBuffer());
  if (!data.length) return toast(t('badFile'));
  openDoc({ id: newId(), name: file.name.slice(0, 200), size: data.length, total: Math.ceil(data.length / CHUNK) }, data);
}

async function download(url) {
  const res = await fetch(url, { referrerPolicy: 'no-referrer', credentials: 'omit' });
  if (!res.ok || Number(res.headers.get('content-length')) > MAX_LINK) throw new Error('bad response');
  const data = new Uint8Array(await res.arrayBuffer());
  if (data.length > MAX_LINK) throw new Error('too big');
  return data;
}
function linkName(url) {
  let name = new URL(url).pathname.split('/').pop() || 'file';
  try { name = decodeURIComponent(name); } catch { /* keep */ }
  return (KINDS[ext(name)] ? name : name + '.pdf').slice(-200);
}
async function openLink(url) {          // host
  try {
    if (!/^https?:\/\//i.test(url)) throw new Error('not a web link');
    toast(t('loading'));
    const data = await download(url);
    $('#toast').hidden = true; $('#linkForm').hidden = true;
    openDoc({ id: newId(), name: linkName(url), url }, data);
  } catch (e) { console.error(e); toast(t('badLink')); }
}

// Messages come from another browser: accept only well-formed ones.
function cleanDoc(d) {
  if (!d || typeof d.id !== 'string' || typeof d.name !== 'string' || !KINDS[ext(d.name)]) return null;
  const base = { id: d.id.slice(0, 40), name: d.name.slice(-200) };
  if (typeof d.url === 'string') return /^https?:\/\//i.test(d.url) && d.url.length < 2000 ? { ...base, url: d.url } : null;
  if (!Number.isInteger(d.size) || d.size < 1 || d.size > MAX_UPLOAD || d.total !== Math.ceil(d.size / CHUNK)) return null;
  return { ...base, size: d.size, total: d.total };
}
function onState(data) {                // viewer
  const next = cleanDoc(data.doc);
  pos = { page: Math.max(0, data.pos?.page | 0), frac: Math.max(0, Math.min(1, Number(data.pos?.frac) || 0)) };
  if (next?.id !== doc?.id) {
    doc = next; bytes = null; incoming = null; follow = true; clearView();
    if (doc?.url) {
      const id = doc.id;
      download(doc.url).then(d => { if (doc?.id === id) { bytes = d; showFile(doc.name, d); } }).catch(e => { console.error(e); toast(t('badLink')); });
    } else if (doc) {
      incoming = { id: doc.id, parts: new Array(doc.total), got: 0, last: Date.now() };
      send(hostId(), { type: 'NEED', id: doc.id, list: null });
    }
  } else if (follow) goTo(pos);
  ui();
}
function onChunk(data) {                // viewer
  if (!incoming || data.id !== incoming.id || !Number.isInteger(data.i) || data.i < 0 || data.i >= incoming.parts.length || incoming.parts[data.i]) return;
  if (typeof data.b !== 'string' || data.b.length > CHUNK * 2) return;
  let part;
  try { part = Uint8Array.from(atob(data.b), c => c.charCodeAt(0)); } catch { return; }
  const want = data.i === incoming.parts.length - 1 ? doc.size - CHUNK * data.i : CHUNK;
  if (part.length !== want) return;
  incoming.parts[data.i] = part; incoming.got++; incoming.last = Date.now();
  if (incoming.got < incoming.parts.length) return ui();
  bytes = new Uint8Array(doc.size);
  incoming.parts.forEach((p, i) => bytes.set(p, i * CHUNK));
  incoming = null; ui();
  showFile(doc.name, bytes);
}
// viewer: if pieces stop arriving (lost on the way), ask again for the missing ones
setInterval(() => {
  if (!incoming || Date.now() - incoming.last < 3000) return;
  const list = [];
  for (let i = 0; i < incoming.parts.length && list.length < 400; i++) if (!incoming.parts[i]) list.push(i);
  incoming.last = Date.now();
  send(hostId(), { type: 'NEED', id: incoming.id, list });
}, 1000);

function onNeed(from, data) {           // host
  if (!doc || doc.url || data.id !== doc.id) return;
  const list = Array.isArray(data.list) ? data.list.filter(i => Number.isInteger(i) && i >= 0 && i < doc.total) : [...Array(doc.total).keys()];
  outbox.set(from, new Set(list));
}
function base64(part) { let s = ''; for (const c of part) s += String.fromCharCode(c); return btoa(s); }
setInterval(() => {
  for (const [to, set] of outbox) {
    const i = set.values().next().value;
    if (i === undefined) { outbox.delete(to); continue; }
    set.delete(i);
    send(to, { type: 'CHUNK', id: doc.id, i, b: base64(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)) });
  }
}, TICK);
// repeat the position now and then, for anyone who missed a message
setInterval(() => { if (isHost() && doc) broadcast(); }, 4000);

if (EMBEDDED) {
  let hostWas;
  const sync = () => { if (isHost()) broadcast(); else if (hostId()) send(hostId(), { type: 'SYNC' }); };
  addEventListener('free4talk:me', e => { me = e.detail.data || me; ui(); sync(); });
  addEventListener('free4talk:participant-list', e => {
    const known = new Set(others());
    people = e.detail.data || [];
    for (const id of outbox.keys()) if (!people.some(p => p.id === id)) outbox.delete(id);
    if (isHost()) broadcast(others().filter(id => !known.has(id)));
    else if (hostId() !== hostWas) { hostWas = hostId(); sync(); }
    ui();
  });
  addEventListener('free4talk:ready', sync);
  addEventListener('free4talk:message', e => {
    const { from, data } = e.detail;
    if (!data || typeof data !== 'object') return;
    if (isHost()) {
      if (data.type === 'SYNC') send(from, state());
      else if (data.type === 'NEED') onNeed(from, data);
    } else if (from === hostId()) {
      if (data.type === 'STATE') onState(data);
      else if (data.type === 'CHUNK') onChunk(data);
    }
  });
}

// ---- start -------------------------------------------------------------------
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); };
$('#linkBtn').onclick = () => { $('#linkForm').hidden = !$('#linkForm').hidden; };
$('#linkForm').onsubmit = e => { e.preventDefault(); openLink($('#linkInput').value.trim()); };
$('#closeBtn').onclick = closeDoc;
$('#prevBtn').onclick = () => jump(where().page - 1);
$('#nextBtn').onclick = () => jump(where().page + 1);
$('#pageNum').onchange = e => { jump((e.target.value | 0) - 1); e.target.blur(); };
$('#zoomIn').onclick = () => zoom(1.2);
$('#zoomOut').onclick = () => zoom(1 / 1.2);
$('#followBtn').onclick = () => { follow = !follow; touched = 0; if (follow) goTo(pos); ui(); };
const setTheme = th => { document.documentElement.dataset.theme = th; store.set('theme', th); $('#themeBtn').textContent = th === 'light' ? '🌙' : '☀️'; renderPeople(); };
$('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
$('#lang').onchange = () => setLang($('#lang').value);
setTheme(store.get('theme', 'dark'));
setLang(lang);
f4t?.sendReady();
