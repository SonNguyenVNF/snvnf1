'use strict';
// Job applications ("Nộp CV" on a job page). Each application is two files in data/cv/:
// <id>.json (the candidate's details) and <id>.pdf|doc|docx (the CV). data/ is never served
// by the website; a CV can only be downloaded through /admin after signing in.
// One file per application, so two app processes saving at once cannot overwrite each other.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const CV_DIR = path.join(__dirname, '..', 'data', 'cv');
const MAX_BYTES = 5 * 1024 * 1024;

// the first bytes must match the extension, so a renamed file is refused
const TYPES = {
  '.pdf': Buffer.from('%PDF'),
  '.docx': Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  '.doc': Buffer.from([0xd0, 0xcf, 0x11, 0xe0])
};

const parseForm = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 10, fieldSize: 10000 }
}).single('cv');

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 10) { hits.set(ip, recent); return true; }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

// browsers send the file name as UTF-8 but the upload library reads it byte by byte
function fileNameOf(raw) {
  const name = String(raw || '');
  if (Array.from(name).some((c) => c.charCodeAt(0) > 255)) return name;
  return Buffer.from(name, 'latin1').toString('utf8');
}

const validId = (id) => /^[a-z0-9]+$/.test(String(id || ''));
const jsonPath = (id) => path.join(CV_DIR, id + '.json');

function get(id) {
  if (!validId(id)) return null;
  try { return JSON.parse(fs.readFileSync(jsonPath(id), 'utf8')); } catch (e) { return null; }
}

// newest first
function list() {
  let names = [];
  try { names = fs.readdirSync(CV_DIR); } catch (e) { return []; }
  return names.filter((n) => n.endsWith('.json'))
    .map((n) => get(n.slice(0, -5)))
    .filter(Boolean)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

const unreadCount = () => list().filter((a) => !a.read).length;

function cvPath(item) {
  if (!item || !validId(item.id) || !TYPES[item.ext]) return null;
  return path.join(CV_DIR, item.id + item.ext);
}

// "CV - Nguyễn Văn A - Kế toán.pdf", so HR can tell the downloaded files apart
function downloadName(item) {
  const part = (v) => String(v || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return ['CV', part(item.name), part(item.jobTitle)].filter(Boolean).join(' - ') + item.ext;
}

// changes some fields of a stored application; does nothing if it was deleted meanwhile
function update(id, changes) {
  const item = get(id);
  if (!item) return;
  fs.writeFileSync(jsonPath(id), JSON.stringify(Object.assign(item, changes), null, 2), 'utf8');
}

const setRead = (id, read) => update(id, { read });

function remove(id) {
  const item = get(id);
  if (!item) return;
  const file = cvPath(item);
  if (file) fs.rmSync(file, { force: true });
  fs.rmSync(jsonPath(id), { force: true });
}

function save(fields, file, ext) {
  const id = Date.now().toString(36) + crypto.randomBytes(6).toString('hex');
  fs.mkdirSync(CV_DIR, { recursive: true });
  fs.writeFileSync(path.join(CV_DIR, id + ext), file.buffer);
  const item = Object.assign({ id }, fields, {
    ext, fileName: fileNameOf(file.originalname).slice(0, 160), size: file.size,
    createdAt: new Date().toISOString(), read: false
  });
  fs.writeFileSync(jsonPath(id), JSON.stringify(item, null, 2), 'utf8');
  return item;
}

// POST /ung-tuyen/:slug — the form on a job page
function register(app, getJob) {
  app.post('/ung-tuyen/:slug', (req, res) => {
    const job = getJob(req.params.slug);
    if (!job) return res.status(404).type('text/plain; charset=utf-8').send('404 Not Found');
    const to = (status) => res.redirect(303, '/tuyen-dung/' + encodeURIComponent(job.slug) + '.html?cv=' + status + '#ung-tuyen');
    if (limited(req.ip)) return to('limit');

    parseForm(req, res, (err) => {
      if (err) return to(err.code === 'LIMIT_FILE_SIZE' ? 'size' : 'fail');
      const body = req.body || {};
      if (body.company_site) return to('ok');   // hidden field only robots fill in
      const text = (v, max) => String(v || '').trim().slice(0, max);
      const fields = {
        name: text(body.name, 120),
        phone: text(body.phone, 40),
        email: text(body.email, 120),
        message: text(body.message, 2000)
      };
      if (!fields.name || !fields.phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email) || body.consent !== '1' || !req.file) return to('err');
      const ext = path.extname(fileNameOf(req.file.originalname)).toLowerCase();
      const magic = TYPES[ext];
      if (!magic || !req.file.buffer.subarray(0, magic.length).equals(magic)) return to('type');
      let item;
      try {
        item = save(Object.assign(fields, { jobSlug: job.slug, jobTitle: job.title }), req.file, ext);
      } catch (e) {
        console.error('[cv] save failed:', e && e.message);
        return to('fail');
      }
      // email it to HR without making the candidate wait; the CV is already saved either way
      require('./mailer').notifyApplication(item, cvPath(item), downloadName(item))
        .then((r) => { if (r.status) update(item.id, { mail: r.status }); })
        .catch((e) => console.error('[cv] mail failed:', e && e.message));
      to('ok');
    });
  });
}

module.exports = { register, list, get, unreadCount, cvPath, downloadName, setRead, remove };
