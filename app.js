// M.S.K Reader: the HOST opens a file, everyone in the room reads it together.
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
  find: ['Find', 'تلاش', 'खोजें', 'খুঁজুন', 'بحث'],
  searchIn: ['Search in this file', 'اس فائل میں تلاش کریں', 'इस फ़ाइल में खोजें', 'এই ফাইলে খুঁজুন', 'ابحث في هذا الملف'],
  noResult: ['Not found', 'نہیں ملا', 'नहीं मिला', 'পাওয়া যায়নি', 'غير موجود'],
  noMarks: ['No bookmarks yet', 'ابھی کوئی بک مارک نہیں', 'अभी कोई बुकमार्क नहीं', 'এখনও বুকমার্ক নেই', 'لا توجد إشارات بعد'],
  addMark: ['+ Bookmark this page', '+ یہ صفحہ محفوظ کریں', '+ यह पेज सेव करें', '+ এই পাতা রাখুন', '+ احفظ هذه الصفحة'],
  fit: ['Fit to width', 'چوڑائی کے برابر', 'चौड़ाई में फ़िट', 'প্রস্থে মানান', 'ملاءمة العرض'],
  search: ['Search', 'تلاش', 'खोज', 'অনুসন্ধান', 'بحث'],
  bookmark: ['Bookmarks', 'بک مارکس', 'बुकमार्क', 'বুকমার্ক', 'الإشارات'],
  night: ['Night pages', 'رات کا صفحہ', 'रात वाला पेज', 'রাতের পাতা', 'صفحات ليلية'],
  full: ['Full screen', 'فل سکرین', 'फ़ुल स्क्रीन', 'পূর্ণ পর্দা', 'ملء الشاشة'],
  read: ['Scroll / read', 'پڑھیں', 'पढ़ें', 'পড়ুন', 'قراءة'],
  highlight: ['Highlight', 'ہائی لائٹ', 'हाइलाइट', 'হাইলাইট', 'تظليل'],
  pen: ['Pen', 'قلم', 'पेन', 'কলম', 'قلم'],
  laser: ['Pointer', 'پوائنٹر', 'पॉइंटर', 'পয়েন্টার', 'مؤشر'],
  erase: ['Eraser', 'ربڑ', 'रबड़', 'ইরেজার', 'ممحاة'],
  undo: ['Undo', 'واپس', 'पूर्ववत', 'আগের অবস্থা', 'تراجع'],
  clear: ['Clear this page', 'یہ صفحہ صاف کریں', 'यह पेज साफ़ करें', 'এই পাতা মুছুন', 'مسح الصفحة'],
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
  document.querySelectorAll('[data-title]').forEach(e => { e.title = t(e.dataset.title); e.setAttribute('aria-label', e.title); });
  $('#query').placeholder = t('searchIn'); $('#bookmarks').hidden = true;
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
  toolUi();
}
function renderPeople() {
  $('#peopleCount').textContent = EMBEDDED ? people.length : 1;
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
  const color = document.documentElement.dataset.theme === 'light' ? '#1a1114' : '#f7eef0';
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
  view.url = ''; view.pages = []; viewer.textContent = ''; found = []; $('#found').textContent = ''; $('#searchBar').hidden = $('#bookmarks').hidden = true;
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
        pages.push({ el, ratio: vp.height / vp.width, drawn: 0, layer: newLayer(el) });
      }
      view.pages = pages;
      viewer.append(...pages.map(p => p.el));
    } else if (kind === 'image') {
      view.url = URL.createObjectURL(new Blob([data], { type: MIME[ext(name)] }));
      const img = new Image(); img.src = view.url; img.alt = name;
      await img.decode();
      if (job !== view.job) return;
      const el = document.createElement('div'); el.className = 'page'; el.append(img);
      view.pages = [{ el, ratio: img.naturalHeight / img.naturalWidth, layer: newLayer(el) }];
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
      view.pages = [{ el, layer: newLayer(el), flow: true }];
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
  paintAll();
  if (!isHost() && follow) goTo(pos);
}

function layout() {
  for (const p of view.pages) {
    if (p.ratio) sizePage(p);
    else { p.el.style.width = baseWidth() * view.zoom + 'px'; p.el.style.fontSize = 16 * view.zoom + 'px'; }
  }
  paintAll();
}
// draw only the PDF pages near the screen, so a big book does not fill the memory
function watchPages() {
  view.observer?.disconnect();
  if (!view.pdf) return;
  view.observer = new IntersectionObserver(list => list.forEach(e => {
    const p = view.pages[e.target.dataset.i];
    if (!p) return;
    if (e.isIntersecting) draw(p, +e.target.dataset.i);
    else { p.drawn = 0; p.task?.cancel(); p.el.replaceChildren(p.layer); }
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
    if (p.drawn === width) p.el.replaceChildren(canvas, p.layer);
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
const state = () => ({ type: 'STATE', doc, pos, mv });
function broadcast(to = others()) { send(to, state()); }

function openDoc(next, data) {          // host
  doc = next; bytes = data; pos = { page: 0, frac: 0 }; resetMarks();
  outbox.clear(); broadcast(); ui();
  showFile(doc.name, bytes);
}
function closeDoc() { doc = null; bytes = null; resetMarks(); outbox.clear(); clearView(); broadcast(); ui(); }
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
    doc = next; bytes = null; incoming = null; follow = true; resetMarks(); clearView();
    if (doc?.url) {
      const id = doc.id;
      download(doc.url).then(d => { if (doc?.id === id) { bytes = d; showFile(doc.name, d); } }).catch(e => { console.error(e); toast(t('badLink')); });
    } else if (doc) {
      incoming = { id: doc.id, parts: new Array(doc.total), got: 0, last: Date.now() };
      send(hostId(), { type: 'NEED', id: doc.id, list: null });
    }
  } else if (follow) goTo(pos);
  if (doc && (data.mv | 0) !== mv && Date.now() - asked > 1500) { asked = Date.now(); send(hostId(), { type: 'MARKS?' }); }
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
      else if (data.type === 'MARKS?') sendMarks(from);
    } else if (from === hostId()) {
      if (data.type === 'STATE') onState(data);
      else if (data.type === 'CHUNK') onChunk(data);
      else onMarkMessage(data);
    }
  });
}

// ---- marks: the host highlights and draws, everyone sees it ------------------
// Positions are fractions of the page (PDF, pictures) or letter positions (Word, text), so they fit every screen.
const COLORS = ['#ffd60a', '#34c759', '#ff2d55', '#0a84ff'];
let marks = [], mv = 0, asked = 0, tool = 'read', color = 0, building = null;
const SVG = 'http://www.w3.org/2000/svg';
const num = v => Math.round(Math.max(0, Math.min(1, v)) * 1e4) / 1e4;

function newLayer(parent) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('class', 'marks'); s.setAttribute('viewBox', '0 0 1 1'); s.setAttribute('preserveAspectRatio', 'none');
  parent.append(s);
  return s;
}
function shape(tag, attrs, cls) {
  const e = document.createElementNS(SVG, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (cls) e.setAttribute('class', cls);
  return e;
}
const rectShape = (r, fill, cls) => shape('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill }, cls);
const penShape = (pts, c) => shape('polyline', { points: pts.map(p => p.join(',')).join(' '), stroke: c }, 'ink');

// letter positions <-> screen rectangles for Word and text files
function textNodes(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), list = [];
  for (let n; (n = w.nextNode());) list.push(n);
  return list;
}
function rangeAt(root, s, e) {
  const range = document.createRange();
  let at = 0, started = false;
  for (const n of textNodes(root)) {
    const end = at + n.length;
    if (!started && s < end) { range.setStart(n, s - at); started = true; }
    if (started && e <= end) { range.setEnd(n, e - at); return range; }
    at = end;
  }
  return null;
}
function rangeRects(page, s, e) {
  const range = rangeAt(page.el, s, e), box = page.el.getBoundingClientRect();
  if (!range || !box.width) return [];
  return [...range.getClientRects()].filter(r => r.width > 1).map(r => [(r.left - box.left) / box.width, (r.top - box.top) / box.height, r.width / box.width, r.height / box.height]);
}

function paint(i) {
  const p = view.pages[i];
  if (!p) return;
  p.layer.replaceChildren();
  for (const m of marks) {
    if (m.page !== i) continue;
    if (m.t === 'pen') p.layer.append(penShape(m.pts, COLORS[m.c]));
    else for (const r of m.t === 'text' ? rangeRects(p, m.s, m.e) : [m.r]) p.layer.append(rectShape(r, COLORS[m.c], 'hl'));
  }
  for (const f of found) if (f.page === i) for (const r of f.s === undefined ? [f.r] : rangeRects(p, f.s, f.e)) p.layer.append(rectShape(r, '#ff7a00', 'hit'));
}
function paintAll() { view.pages.forEach((_, i) => paint(i)); }
function resetMarks() { marks = []; mv = 0; building = null; }

function cleanMark(m) {
  if (!m || typeof m.id !== 'string' || !Number.isInteger(m.page) || m.page < 0 || m.page > 5000 || !COLORS[m.c]) return null;
  const base = { id: m.id.slice(0, 40), page: m.page, c: m.c, t: m.t };
  const ok = v => typeof v === 'number' && v >= 0 && v <= 1;
  if (m.t === 'hl' && Array.isArray(m.r) && m.r.length === 4 && m.r.every(ok)) return { ...base, r: m.r.slice() };
  if (m.t === 'pen' && Array.isArray(m.pts) && m.pts.length > 1 && m.pts.length <= 300 && m.pts.every(p => Array.isArray(p) && p.length === 2 && p.every(ok))) return { ...base, pts: m.pts };
  if (m.t === 'text' && Number.isInteger(m.s) && Number.isInteger(m.e) && m.s >= 0 && m.e > m.s && m.e < 1e7) return { ...base, s: m.s, e: m.e };
  return null;
}
// host side
function addMark(m) {
  if (marks.length >= 800) return;
  const mark = { id: newId(), c: color, ...m };
  marks.push(mark); mv++; paint(mark.page);
  send(others(), { type: 'MARK', mv, mark });
}
function removeMarks(ids) {
  if (!ids.length) return;
  marks = marks.filter(m => !ids.includes(m.id)); mv++; paintAll();
  if (ids.length > 50) others().forEach(sendMarks); else send(others(), { type: 'UNMARK', mv, ids });
}
function sendMarks(to) {          // whole list, cut into messages of about 20 KB
  const parts = [[]];
  let size = 0;
  for (const m of marks) {
    const n = JSON.stringify(m).length;
    if (size + n > 20000 && size) { parts.push([]); size = 0; }
    parts.at(-1).push(m); size += n;
  }
  parts.forEach((list, part) => send(to, { type: 'MARKS', mv, part, parts: parts.length, list }));
}
// viewer side
function onMarkMessage(d) {
  if (d.type === 'LASER') { if (Number.isInteger(d.page)) laser(d.page, num(+d.x || 0), num(+d.y || 0)); return; }
  const again = () => { if (Date.now() - asked > 1500) { asked = Date.now(); send(hostId(), { type: 'MARKS?' }); } };
  if (d.type === 'MARKS' && Array.isArray(d.list)) {
    if (d.part === 0) building = { mv: d.mv, next: 0, list: [] };
    if (!building || building.mv !== d.mv || building.next !== d.part) return;
    building.list.push(...d.list.map(cleanMark).filter(Boolean)); building.next++;
    if (building.next === d.parts) { marks = building.list; mv = d.mv | 0; building = null; paintAll(); }
  } else if (d.type === 'MARK') {
    const m = cleanMark(d.mark);
    if (d.mv !== mv + 1 || !m) return again();
    marks.push(m); mv = d.mv; paint(m.page);
  } else if (d.type === 'UNMARK' && Array.isArray(d.ids)) {
    if (d.mv !== mv + 1) return again();
    marks = marks.filter(m => !d.ids.includes(m.id)); mv = d.mv; paintAll();
  }
}

let dot = null, dotTimer;
function laser(page, x, y) {
  const p = view.pages[page];
  if (!p) return;
  dot ||= Object.assign(document.createElement('div'), { className: 'laser' });
  dot.style.left = x * 100 + '%'; dot.style.top = y * 100 + '%';
  if (dot.parentNode !== p.el) p.el.append(dot);
  clearTimeout(dotTimer); dotTimer = setTimeout(() => dot.remove(), 1500);
}

// the words of a PDF page and where they sit, so a highlight snaps to the line
async function words(i) {
  const p = view.pages[i];
  if (p.words) return p.words;
  const page = await view.pdf.getPage(i + 1), vp = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return (p.words = items.filter(it => it.str).map(it => {
    const m = pdfjs.Util.transform(vp.transform, it.transform), h = Math.hypot(m[2], m[3]);
    return { str: it.str, x: m[4] / vp.width, y: (m[5] - h * 0.85) / vp.height, w: it.width / vp.width, h: h * 1.1 / vp.height };
  }));
}
function lines(list) {
  const out = [];
  for (const w of [...list].sort((a, b) => a.y - b.y)) {
    const l = out.find(l => Math.abs((l.y0 + l.y1) / 2 - (w.y + w.h / 2)) < w.h / 2);
    if (l) { l.x0 = Math.min(l.x0, w.x); l.x1 = Math.max(l.x1, w.x + w.w); l.y0 = Math.min(l.y0, w.y); l.y1 = Math.max(l.y1, w.y + w.h); }
    else out.push({ x0: w.x, x1: w.x + w.w, y0: w.y, y1: w.y + w.h });
  }
  return out;
}
async function highlight(i, a, b) {
  const job = view.job;
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const tap = x1 - x0 < 0.015;
  let found = [];
  if (view.pdf) {
    const all = lines(await words(i));
    if (job !== view.job) return;
    if (tap) {                                    // a finger is not exact: take the nearest line
      const far = l => Math.abs((l.y0 + l.y1) / 2 - y0);
      const near = all.filter(l => x0 >= l.x0 - 0.02 && x0 <= l.x1 + 0.02 && far(l) < 0.015).sort((m, n) => far(m) - far(n))[0];
      if (near) found = [near];
    } else found = all.filter(l => l.y1 > y0 + 0.002 && l.y0 < y1 + 0.002 && l.x1 > x0 && l.x0 < x1);
  }
  for (const l of found) {
    const one = found.length === 1 && !tap;        // part of a single line, otherwise whole lines
    const from = one ? Math.max(l.x0, x0) : l.x0, to = one ? Math.min(l.x1, x1) : l.x1;
    if (to > from) addMark({ page: i, t: 'hl', r: [num(from), num(l.y0), num(to - from), num(l.y1 - l.y0)] });
  }
  // scanned pages and pictures have no text: keep the box that was dragged
  if (!found.length && !tap) addMark({ page: i, t: 'hl', r: [num(x0), num(y0), num(x1 - x0), num(Math.max(0.018, y1 - y0))] });
}
function highlightText(e) {       // Word / text: selected words, or the tapped paragraph
  const p = view.pages[0], sel = getSelection();
  let range = sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
  if (!range) {
    const block = e.target.closest?.('p,li,h1,h2,h3,h4,h5,h6,td');
    if (!block || !p.el.contains(block)) return;
    range = document.createRange(); range.selectNodeContents(block);
  }
  if (!p.el.contains(range.startContainer) || !p.el.contains(range.endContainer)) return;
  const before = document.createRange(); before.selectNodeContents(p.el); before.setEnd(range.startContainer, range.startOffset);
  const s = before.toString().length, length = range.toString().length;
  sel.removeAllRanges();
  if (length) addMark({ page: 0, t: 'text', s, e: s + length });
}
function eraseAt(i, [x, y]) {
  const p = view.pages[i];
  const inRect = r => x >= r[0] - 0.005 && x <= r[0] + r[2] + 0.005 && y >= r[1] - 0.005 && y <= r[1] + r[3] + 0.005;
  removeMarks(marks.filter(m => m.page === i && (m.t === 'hl' ? inRect(m.r) : m.t === 'text' ? rangeRects(p, m.s, m.e).some(inRect)
    : m.pts.some(q => Math.hypot(q[0] - x, (q[1] - y) * (p.ratio || 1)) < 0.02))).map(m => m.id));
}

let drag = null, lastLaser = 0;
function spot(e) {
  const i = view.pages.findIndex(p => p.el.contains(e.target));
  if (i < 0) return null;
  const b = view.pages[i].el.getBoundingClientRect();
  return { i, at: [num((e.clientX - b.left) / b.width), num((e.clientY - b.top) / b.height)] };
}
function sendLaser(s) {
  if (!s || Date.now() - lastLaser < 60) return;
  lastLaser = Date.now();
  laser(s.i, s.at[0], s.at[1]);
  send(others(), { type: 'LASER', page: s.i, x: s.at[0], y: s.at[1] });
}
function pointerDown(e) {
  if (!isHost() || tool === 'read' || !view.ready || e.button > 0) return;
  const s = spot(e);
  if (!s) return;
  if (tool === 'laser') sendLaser(s);
  if (view.pages[s.i].flow) return;            // text selection does the highlighting there
  e.preventDefault();
  drag = { ...s, pts: [s.at], temp: null };
}
function pointerMove(e) {
  if (!isHost() || !view.ready) return;
  if (tool === 'laser') return sendLaser(spot(e));
  if (tool === 'erase' && e.buttons) { const s = spot(e); if (s) eraseAt(s.i, s.at); return; }
  if (!drag) return;
  const p = view.pages[drag.i], b = p.el.getBoundingClientRect();
  const at = [num((e.clientX - b.left) / b.width), num((e.clientY - b.top) / b.height)];
  if (tool === 'pen') { if (drag.pts.length < 300) drag.pts.push(at); } else drag.pts[1] = at;
  drag.temp?.remove();
  if (tool === 'pen') drag.temp = penShape(drag.pts, COLORS[color]);
  else if (tool === 'hl') { const [a, c] = [drag.at, at]; drag.temp = rectShape([Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.abs(c[0] - a[0]), Math.max(0.006, Math.abs(c[1] - a[1]))], COLORS[color], 'hl'); }
  if (drag.temp) p.layer.append(drag.temp);
}
function pointerUp(e) {
  if (!isHost() || !view.ready) return;
  const flow = view.pages[0]?.flow && view.pages[0].el.contains(e.target);
  if (flow && tool === 'hl') return highlightText(e);
  if (flow && tool === 'erase') { const s = spot(e); if (s) eraseAt(0, s.at); return; }
  const d = drag; drag = null;
  if (!d) return;
  d.temp?.remove();
  if (tool === 'hl') highlight(d.i, d.at, d.pts[1] || d.at);
  else if (tool === 'pen' && d.pts.length > 1) addMark({ page: d.i, t: 'pen', pts: d.pts });
  else if (tool === 'erase') eraseAt(d.i, d.at);
}

function toolUi() {
  const show = isHost() && !!doc && view.ready, flow = !!view.pages[0]?.flow;
  $('#dock').hidden = !show;
  if (flow && (tool === 'pen' || tool === 'laser')) tool = 'read';
  $('#t-pen').hidden = $('#t-laser').hidden = flow;
  for (const n of ['read', 'hl', 'pen', 'laser', 'erase']) $('#t-' + n).classList.toggle('on', tool === n);
  document.querySelectorAll('.swatch').forEach(s => s.classList.toggle('on', +s.dataset.c === color));
  viewer.dataset.tool = show ? tool : 'read';
}

// ---- reading tools (each person for themselves) ------------------------------
let found = [], hit = -1, lastQuery = '';
async function search(q) {
  if (!view.ready || !q) return;
  if (q !== lastQuery || !found.length) {
    lastQuery = q; found = []; hit = -1;
    const job = view.job, needle = q.toLowerCase();
    if (view.pdf) {
      for (let i = 0; i < view.pages.length && found.length < 300; i++) {
        for (const w of await words(i)) {
          const at = w.str.toLowerCase().indexOf(needle);
          if (at >= 0) found.push({ page: i, r: [num(w.x + w.w * at / w.str.length), num(w.y), num(w.w * q.length / w.str.length), num(w.h)] });
        }
        if (job !== view.job) return;
      }
    } else if (view.pages[0].flow) {
      const text = textNodes(view.pages[0].el).map(n => n.data).join('').toLowerCase();
      for (let at = text.indexOf(needle); at >= 0 && found.length < 300; at = text.indexOf(needle, at + 1)) found.push({ page: 0, s: at, e: at + needle.length });
    }
  }
  if (!found.length) { $('#found').textContent = t('noResult'); paintAll(); return; }
  hit = (hit + 1) % found.length;
  const f = found[hit], p = view.pages[f.page], r = f.r || rangeRects(p, f.s, f.e)[0];
  $('#found').textContent = `${hit + 1} / ${found.length}`;
  ownMove(); paintAll();
  if (r) viewer.scrollTop = p.el.offsetTop + r[1] * p.el.offsetHeight - viewer.clientHeight / 3;
}

const markKey = () => 'bm.' + doc.name;
const saved = () => { try { const l = JSON.parse(store.get(markKey(), '[]')); return Array.isArray(l) ? l.filter(Number.isInteger) : []; } catch { return []; } };
function drawBookmarks() {
  const box = $('#bookmarks'), list = saved();
  const chip = (text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = text; b.onclick = fn; return b; };
  box.replaceChildren(chip(t('addMark'), () => { store.set(markKey(), JSON.stringify([...new Set([...list, where().page])].sort((a, b) => a - b))); drawBookmarks(); }));
  if (!list.length) box.append(Object.assign(document.createElement('span'), { textContent: t('noMarks') }));
  for (const n of list) box.append(chip(String(n + 1), () => jump(n)), chip('×', () => { store.set(markKey(), JSON.stringify(list.filter(x => x !== n))); drawBookmarks(); }));
}

function startTools() {
  for (const n of ['read', 'hl', 'pen', 'laser', 'erase']) $('#t-' + n).onclick = () => { tool = n; toolUi(); };
  document.querySelectorAll('.swatch').forEach(s => { s.style.background = COLORS[+s.dataset.c]; s.onclick = () => { color = +s.dataset.c; if (tool !== 'pen') tool = 'hl'; toolUi(); }; });
  $('#undoBtn').onclick = () => removeMarks(marks.slice(-1).map(m => m.id));
  $('#clearBtn').onclick = () => removeMarks(marks.filter(m => m.page === where().page).map(m => m.id));
  viewer.addEventListener('pointerdown', pointerDown);
  viewer.addEventListener('pointermove', pointerMove);
  addEventListener('pointerup', pointerUp);
  addEventListener('pointercancel', () => { drag?.temp?.remove(); drag = null; });
  $('#fitBtn').onclick = () => { if (view.zoom !== 1) zoom(1 / view.zoom); };
  $('#searchBtn').onclick = () => { $('#bookmarks').hidden = true; const off = !$('#searchBar').hidden; $('#searchBar').hidden = off; if (off) { found = []; $('#found').textContent = ''; paintAll(); } else $('#query').focus(); };
  $('#searchForm').onsubmit = e => { e.preventDefault(); search($('#query').value.trim()); };
  $('#markBtn').onclick = () => { $('#searchBar').hidden = true; $('#bookmarks').hidden = !$('#bookmarks').hidden; if (!$('#bookmarks').hidden) drawBookmarks(); };
  const night = on => { document.body.classList.toggle('night', on); $('#nightBtn').classList.toggle('on', on); store.set('night', on ? '1' : ''); };
  $('#nightBtn').onclick = () => night(!document.body.classList.contains('night'));
  night(!!store.get('night', ''));
  $('#fullBtn').hidden = !document.fullscreenEnabled;
  $('#fullBtn').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
}

// ---- start -------------------------------------------------------------------
$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); };
const showPeople = on => { $('#rail').hidden = !on; $('#peopleBtn').classList.toggle('on', on); $('#peopleBtn').setAttribute('aria-expanded', on); };
$('#peopleBtn').onclick = () => showPeople($('#rail').hidden);
$('#peopleClose').onclick = () => showPeople(false);
addEventListener('keydown', e => { if (e.key === 'Escape') showPeople(false); });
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
startTools();
setTheme(store.get('theme', 'light'));
setLang(lang);
f4t?.sendReady();
