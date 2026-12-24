'use strict';
const { readJSON, writeJSON } = require('./data-store');
const auth = require('./auth');
const { slugify } = require('./slug');
const { createUploader, publicPathFor, deleteUploadedFile } = require('./upload');
const sd = require('./site-data');
const siteLock = require('./site-lock');

// Admin screens for the sections redesigned in the new site layout:
// projects, jobs, leadership team, contact messages, recruitment texts,
// network, homepage texts, footer and core values.
module.exports = function registerAdminExtra(adminRouter) {
  const projectsUpload = createUploader('projects');
  const teamUpload = createUploader('team');
  const csrf = (req) => auth.ensureCsrfToken(req);
  const expired = (res) => res.status(403).send('Phiên làm việc đã hết hạn, vui lòng tải lại trang và thử lại.');
  const clean = (v) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim();
  const one = (v) => String(v == null ? '' : v).trim();
  const arr = (v) => [].concat(v == null ? [] : v);
  const fileOf = (req, field) => (req.files && req.files[field] && req.files[field][0]) || null;
  const filesOf = (req, field) => (req.files && req.files[field]) || [];

  function moveItem(list, id, direction) {
    const idx = list.findIndex((i) => i.id === id);
    const swap = idx + (direction === 'up' ? -1 : 1);
    if (idx !== -1 && swap >= 0 && swap < list.length) {
      const tmp = list[idx]; list[idx] = list[swap]; list[swap] = tmp;
      return true;
    }
    return false;
  }

  // ---------- Đối tác ----------
  const partnersUpload = createUploader('partners');
  const partnerFields = [{ name: 'logo', maxCount: 1 }, { name: 'images', maxCount: 12 }];
  const renderPartnerForm = (res, req, item, error, status) =>
    res.status(status || 200).render('admin/partners-form', { item, error, csrfToken: csrf(req), cats: partnerCats() });
  // Nhóm đối tác = danh sách ở "Chữ trang Đối tác" (mỗi dòng 1 nhóm) -> ô Nhóm là danh sách chọn.
  const partnerCats = () => sd.getPartnersPage().categories.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const partnerPayload = (req) => ({
    name: one(req.body.name),
    category: one(req.body.category),
    summary: one(req.body.summary),
    modalTitle: one(req.body.modalTitle),
    imageCaption: one(req.body.imageCaption),
    intro: clean(req.body.intro),
    bullets: clean(req.body.bullets),
    quote: one(req.body.quote),
    quoteBy: one(req.body.quoteBy),
    website: one(req.body.website),
    fanpage: one(req.body.fanpage),
    logoZoom: Math.min(300, Math.max(40, parseInt(req.body.logoZoom, 10) || 100)),
    featured: req.body.featured === '1',
    published: req.body.published === '1'
  });
  adminRouter.get('/doi-tac-khach-hang', (req, res) => {
    res.render('admin/partners-list', { items: sd.getPartners().items, csrfToken: csrf(req) });
  });
  adminRouter.get('/doi-tac-khach-hang/new', (req, res) => renderPartnerForm(res, req, null, null));
  adminRouter.post('/doi-tac-khach-hang/new', (req, res) => {
    partnersUpload.fields(partnerFields)(req, res, (err) => {
      if (err) return renderPartnerForm(res, req, null, err.message, 400);
      if (!auth.csrfOk(req)) return expired(res);
      const p = partnerPayload(req);
      if (!p.name) return renderPartnerForm(res, req, null, 'Vui lòng nhập tên đối tác.', 400);
      const data = sd.getPartners();
      if (p.featured) data.items.forEach((i) => { i.featured = false; });
      const logo = fileOf(req, 'logo');
      data.items.push(Object.assign({ id: Date.now().toString(), logo: logo ? publicPathFor('partners', logo.filename) : null, images: filesOf(req, 'images').map((f) => publicPathFor('partners', f.filename)) }, p));
      writeJSON('partners', data);
      res.redirect('/admin/doi-tac-khach-hang');
    });
  });
  adminRouter.get('/doi-tac-khach-hang/:id/edit', (req, res) => {
    const item = sd.getPartners().items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/doi-tac-khach-hang');
    renderPartnerForm(res, req, item, null);
  });
  adminRouter.post('/doi-tac-khach-hang/:id/edit', (req, res) => {
    const data = sd.getPartners();
    const item = data.items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/doi-tac-khach-hang');
    partnersUpload.fields(partnerFields)(req, res, (err) => {
      if (err) return renderPartnerForm(res, req, item, err.message, 400);
      if (!auth.csrfOk(req)) return expired(res);
      const p = partnerPayload(req);
      if (!p.name) return renderPartnerForm(res, req, item, 'Vui lòng nhập tên đối tác.', 400);
      if (p.featured) data.items.forEach((i) => { i.featured = false; });
      Object.assign(item, p);
      const logo = fileOf(req, 'logo');
      if (logo) { deleteUploadedFile(item.logo); item.logo = publicPathFor('partners', logo.filename); }
      const remove = new Set(arr(req.body.removeImages));
      item.images = (item.images || []).filter((x) => { if (remove.has(x)) { deleteUploadedFile(x); return false; } return true; });
      filesOf(req, 'images').forEach((f) => item.images.push(publicPathFor('partners', f.filename)));
      writeJSON('partners', data);
      res.redirect('/admin/doi-tac-khach-hang');
    });
  });
  adminRouter.post('/doi-tac-khach-hang/:id/delete', auth.verifyCsrf, (req, res) => {
    const data = sd.getPartners();
    const item = data.items.find((i) => i.id === req.params.id);
    if (item) {
      deleteUploadedFile(item.logo);
      (item.images || []).forEach(deleteUploadedFile);
      data.items = data.items.filter((i) => i.id !== req.params.id);
      writeJSON('partners', data);
    }
    res.redirect('/admin/doi-tac-khach-hang');
  });
  adminRouter.post('/doi-tac-khach-hang/:id/move', auth.verifyCsrf, (req, res) => {
    const data = sd.getPartners();
    if (moveItem(data.items, req.params.id, req.body.direction)) writeJSON('partners', data);
    res.redirect('/admin/doi-tac-khach-hang');
  });

  // ---------- Chữ trang Đối tác ----------
  adminRouter.get('/trang-doi-tac', (req, res) => {
    res.render('admin/partners-page-form', { p: sd.getPartnersPage(), csrfToken: csrf(req), saved: req.query.saved === '1' });
  });
  adminRouter.post('/trang-doi-tac', auth.verifyCsrf, (req, res) => {
    const vals = arr(req.body.statValue), txts = arr(req.body.statText);
    writeJSON('partners-page', {
      title: one(req.body.title), sub: one(req.body.sub), headline: one(req.body.headline), listTitle: one(req.body.listTitle),
      categories: clean(req.body.categories),
      stats: vals.map((v, i) => ({ value: one(v), text: one(txts[i]) })).filter((s) => s.value)
    });
    res.redirect('/admin/trang-doi-tac?saved=1');
  });

  // ---------- Dự án ----------
  const projectFields = [{ name: 'image', maxCount: 1 }, { name: 'images', maxCount: 12 }];
  const renderProjectForm = (res, req, item, error, status) =>
    res.status(status || 200).render('admin/projects-form', { item, error, csrfToken: csrf(req) });

  adminRouter.get('/du-an', (req, res) => {
    res.render('admin/projects-list', { items: sd.getProjects().items, csrfToken: csrf(req) });
  });
  adminRouter.get('/du-an/new', (req, res) => renderProjectForm(res, req, null, null));
  adminRouter.post('/du-an/new', (req, res) => {
    projectsUpload.fields(projectFields)(req, res, (err) => {
      if (err) return renderProjectForm(res, req, null, err.message, 400);
      if (!auth.csrfOk(req)) return expired(res);
      const title = one(req.body.title);
      if (!title) return renderProjectForm(res, req, null, 'Vui lòng nhập tên dự án.', 400);
      const data = sd.getProjects();
      const cover = fileOf(req, 'image');
      data.items.push({
        id: Date.now().toString(),
        slug: slugify(title),
        title,
        type: one(req.body.type),
        location: one(req.body.location),
        status: one(req.body.status),
        excerpt: one(req.body.excerpt),
        body: clean(req.body.body),
        image: cover ? publicPathFor('projects', cover.filename) : null,
        images: filesOf(req, 'images').map((f) => publicPathFor('projects', f.filename)),
        featured: req.body.featured === '1',
        published: req.body.published === '1'
      });
      writeJSON('projects', data);
      res.redirect('/admin/du-an');
    });
  });
  adminRouter.get('/du-an/:id/edit', (req, res) => {
    const item = sd.getProjects().items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/du-an');
    renderProjectForm(res, req, item, null);
  });
  adminRouter.post('/du-an/:id/edit', (req, res) => {
    const data = sd.getProjects();
    const item = data.items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/du-an');
    projectsUpload.fields(projectFields)(req, res, (err) => {
      if (err) return renderProjectForm(res, req, item, err.message, 400);
      if (!auth.csrfOk(req)) return expired(res);
      const title = one(req.body.title);
      if (!title) return renderProjectForm(res, req, item, 'Vui lòng nhập tên dự án.', 400);
      item.title = title;
      item.type = one(req.body.type);
      item.location = one(req.body.location);
      item.status = one(req.body.status);
      item.excerpt = one(req.body.excerpt);
      item.body = clean(req.body.body);
      item.featured = req.body.featured === '1';
      item.published = req.body.published === '1';
      const cover = fileOf(req, 'image');
      if (cover) { deleteUploadedFile(item.image); item.image = publicPathFor('projects', cover.filename); }
      const remove = new Set(arr(req.body.removeImages));
      item.images = (item.images || []).filter((p) => { if (remove.has(p)) { deleteUploadedFile(p); return false; } return true; });
      filesOf(req, 'images').forEach((f) => item.images.push(publicPathFor('projects', f.filename)));
      writeJSON('projects', data);
      res.redirect('/admin/du-an');
    });
  });
  adminRouter.post('/du-an/:id/delete', auth.verifyCsrf, (req, res) => {
    const data = sd.getProjects();
    const item = data.items.find((i) => i.id === req.params.id);
    if (item) {
      deleteUploadedFile(item.image);
      (item.images || []).forEach(deleteUploadedFile);
      data.items = data.items.filter((i) => i.id !== req.params.id);
      writeJSON('projects', data);
    }
    res.redirect('/admin/du-an');
  });
  adminRouter.post('/du-an/:id/move', auth.verifyCsrf, (req, res) => {
    const data = sd.getProjects();
    if (moveItem(data.items, req.params.id, req.body.direction)) writeJSON('projects', data);
    res.redirect('/admin/du-an');
  });

  // ---------- Tuyển dụng ----------
  const renderJobForm = (res, req, item, error, status) =>
    res.status(status || 200).render('admin/jobs-form', { item, error, today: new Date().toISOString().slice(0, 10), csrfToken: csrf(req) });

  adminRouter.get('/tuyen-dung', (req, res) => {
    res.render('admin/jobs-list', { items: sd.getJobs().items, csrfToken: csrf(req) });
  });
  adminRouter.get('/tuyen-dung/new', (req, res) => renderJobForm(res, req, null, null));
  adminRouter.post('/tuyen-dung/new', auth.verifyCsrf, (req, res) => {
    const title = one(req.body.title);
    if (!title) return renderJobForm(res, req, null, 'Vui lòng nhập vị trí tuyển dụng.', 400);
    const data = sd.getJobs();
    data.items.push({
      id: Date.now().toString(),
      slug: slugify(title),
      title,
      department: one(req.body.department),
      location: one(req.body.location),
      area: one(req.body.area),
      postedAt: one(req.body.postedAt) || new Date().toISOString().slice(0, 10),
      body: clean(req.body.body),
      published: req.body.published === '1'
    });
    writeJSON('jobs', data);
    res.redirect('/admin/tuyen-dung');
  });
  adminRouter.get('/tuyen-dung/:id/edit', (req, res) => {
    const item = sd.getJobs().items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/tuyen-dung');
    renderJobForm(res, req, item, null);
  });
  adminRouter.post('/tuyen-dung/:id/edit', auth.verifyCsrf, (req, res) => {
    const data = sd.getJobs();
    const item = data.items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/tuyen-dung');
    const title = one(req.body.title);
    if (!title) return renderJobForm(res, req, item, 'Vui lòng nhập vị trí tuyển dụng.', 400);
    item.title = title;
    item.department = one(req.body.department);
    item.location = one(req.body.location);
    item.area = one(req.body.area);
    item.postedAt = one(req.body.postedAt) || item.postedAt;
    item.body = clean(req.body.body);
    item.published = req.body.published === '1';
    writeJSON('jobs', data);
    res.redirect('/admin/tuyen-dung');
  });
  adminRouter.post('/tuyen-dung/:id/delete', auth.verifyCsrf, (req, res) => {
    const data = sd.getJobs();
    data.items = data.items.filter((i) => i.id !== req.params.id);
    writeJSON('jobs', data);
    res.redirect('/admin/tuyen-dung');
  });

  // ---------- Đội ngũ lãnh đạo ----------
  const renderTeamForm = (res, req, item, error, status) =>
    res.status(status || 200).render('admin/team-form', { item, error, csrfToken: csrf(req) });
  const teamPayload = (req) => ({
    name: one(req.body.name),
    title: one(req.body.title),
    subtitle: one(req.body.subtitle),
    year: one(req.body.year),
    bio: one(req.body.bio),
    phone: one(req.body.phone),
    email: one(req.body.email)
  });

  adminRouter.get('/doi-ngu-lanh-dao', (req, res) => {
    res.render('admin/team-list', { items: readJSON('team').items, csrfToken: csrf(req) });
  });
  adminRouter.get('/doi-ngu-lanh-dao/new', (req, res) => renderTeamForm(res, req, null, null));
  adminRouter.post('/doi-ngu-lanh-dao/new', (req, res) => {
    teamUpload.single('photo')(req, res, (err) => {
      if (err) return renderTeamForm(res, req, null, err.message, 400);
      if (!auth.csrfOk(req)) return expired(res);
      const p = teamPayload(req);
      if (!p.name) return renderTeamForm(res, req, null, 'Vui lòng nhập họ tên.', 400);
      const team = readJSON('team');
      team.items.push(Object.assign({ id: Date.now().toString(), photo: req.file ? publicPathFor('team', req.file.filename) : null }, p));
      writeJSON('team', team);
      res.redirect('/admin/doi-ngu-lanh-dao');
    });
  });
  adminRouter.get('/doi-ngu-lanh-dao/:id/edit', (req, res) => {
    const item = readJSON('team').items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/doi-ngu-lanh-dao');
    renderTeamForm(res, req, item, null);
  });
  adminRouter.post('/doi-ngu-lanh-dao/:id/edit', (req, res) => {
    const team = readJSON('team');
    const item = team.items.find((i) => i.id === req.params.id);
    if (!item) return res.redirect('/admin/doi-ngu-lanh-dao');
    teamUpload.single('photo')(req, res, (err) => {
      if (err) return renderTeamForm(res, req, item, err.message, 400);
      if (!auth.csrfOk(req)) return expired(res);
      const p = teamPayload(req);
      if (!p.name) return renderTeamForm(res, req, item, 'Vui lòng nhập họ tên.', 400);
      Object.assign(item, p);
      if (req.file) { deleteUploadedFile(item.photo); item.photo = publicPathFor('team', req.file.filename); }
      writeJSON('team', team);
      res.redirect('/admin/doi-ngu-lanh-dao');
    });
  });
  adminRouter.post('/doi-ngu-lanh-dao/:id/delete', auth.verifyCsrf, (req, res) => {
    const team = readJSON('team');
    const item = team.items.find((i) => i.id === req.params.id);
    if (item) {
      deleteUploadedFile(item.photo);
      team.items = team.items.filter((i) => i.id !== req.params.id);
      writeJSON('team', team);
    }
    res.redirect('/admin/doi-ngu-lanh-dao');
  });
  adminRouter.post('/doi-ngu-lanh-dao/:id/move', auth.verifyCsrf, (req, res) => {
    const team = readJSON('team');
    if (moveItem(team.items, req.params.id, req.body.direction)) writeJSON('team', team);
    res.redirect('/admin/doi-ngu-lanh-dao');
  });

  // ---------- Chỉnh chữ trực tiếp trên trang ----------
  adminRouter.get('/chinh-chu', (req, res) => {
    const fm = require('./fonts');
    const s = fm.getSettings();
    res.render('admin/text-styles', { rules: fm.readStyles(), families: s.byKey, csrfToken: csrf(req) });
  });
  adminRouter.post('/chinh-chu/save', (req, res) => {
    if (!auth.csrfOk(req)) return res.status(403).json({ ok: false, error: 'Phiên làm việc đã hết hạn, hãy tải lại trang.' });
    const fm = require('./fonts');
    const rule = fm.cleanRule(req.body);
    const rules = fm.readStyles().filter((r) => r.selector !== one(req.body.selector));
    if (!rule) {
      writeJSON('text-styles', { items: rules });
      return res.json({ ok: true, rules });
    }
    rules.push(rule);
    writeJSON('text-styles', { items: rules });
    res.json({ ok: true, rules });
  });
  adminRouter.post('/chinh-chu/delete', (req, res) => {
    if (!auth.csrfOk(req)) return res.status(403).json({ ok: false, error: 'Phiên làm việc đã hết hạn, hãy tải lại trang.' });
    const fm = require('./fonts');
    const sel = one(req.body.selector);
    const rules = fm.readStyles().filter((r) => r.selector !== sel);
    writeJSON('text-styles', { items: rules });
    if (req.accepts(['json', 'html']) === 'html' && req.body.back) return res.redirect('/admin/chinh-chu');
    res.json({ ok: true, rules });
  });
  adminRouter.post('/chinh-chu/delete-all', auth.verifyCsrf, (req, res) => {
    writeJSON('text-styles', { items: [] });
    res.redirect('/admin/chinh-chu');
  });

  // ---------- Yêu cầu đăng nhập khi vào website (khóa bảo trì) ----------
  adminRouter.get('/khoa-website', (req, res) => {
    res.render('admin/site-lock', { on: siteLock.isEnabled(), hasPassword: siteLock.hasPassword(), csrfToken: csrf(req), saved: req.query.saved === '1' });
  });
  adminRouter.post('/khoa-website', auth.verifyCsrf, (req, res) => {
    siteLock.setEnabled(req.body.enabled === '1');
    res.redirect('/admin/khoa-website?saved=1');
  });

  // ---------- Google Analytics ----------
  adminRouter.get('/analytics', (req, res) => {
    let id = '';
    try { id = String(readJSON('analytics').measurementId || ''); } catch (e) { id = ''; }
    res.render('admin/analytics', { id, csrfToken: csrf(req), saved: req.query.saved === '1', error: null });
  });
  adminRouter.post('/analytics', auth.verifyCsrf, (req, res) => {
    const id = one(req.body.measurementId).toUpperCase().replace(/\s+/g, '');
    if (id && !/^G-[A-Z0-9]{6,14}$/.test(id)) {
      return res.status(400).render('admin/analytics', { id, csrfToken: csrf(req), saved: false, error: 'Mã không đúng dạng. Mã đo lường của Google Analytics 4 bắt đầu bằng "G-", ví dụ G-AB12CD34EF.' });
    }
    writeJSON('analytics', { measurementId: id });
    res.redirect('/admin/analytics?saved=1');
  });

  // ---------- Phông chữ ----------
  const fontsMod = require('./fonts');
  const multer = require('multer');
  const path = require('path');
  const fs = require('fs');
  const crypto = require('crypto');
  const FONT_DIR = path.join(__dirname, '..', 'assets', 'uploads', 'fonts');
  const fontUpload = multer({
    storage: multer.diskStorage({
      destination(req, file, cb) { fs.mkdirSync(FONT_DIR, { recursive: true }); cb(null, FONT_DIR); },
      filename(req, file, cb) { cb(null, Date.now() + '-' + crypto.randomBytes(5).toString('hex') + path.extname(file.originalname).toLowerCase()); }
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter(req, file, cb) {
      if (!/\.(ttf|otf|woff2?)$/i.test(file.originalname)) return cb(new Error('Chỉ nhận file phông .ttf, .otf, .woff hoặc .woff2.'));
      cb(null, true);
    }
  });
  const renderFonts = (res, req, error, status) => {
    const s = fontsMod.getSettings();
    res.status(status || 200).render('admin/fonts-form', {
      roles: fontsMod.ROLES, families: s.families, current: s.roles, fontCss: fontsMod.buildCss(),
      csrfToken: csrf(req), saved: req.query.saved === '1', error: error || null
    });
  };
  adminRouter.get('/phong-chu', (req, res) => renderFonts(res, req, null));
  adminRouter.post('/phong-chu', auth.verifyCsrf, (req, res) => {
    const valid = new Set(fontsMod.families().map((f) => f.key));
    const roles = {};
    fontsMod.ROLES.forEach((r) => { const v = one(req.body['role_' + r.key]); if (valid.has(v)) roles[r.key] = v; });
    const cur = fontsMod.read();
    writeJSON('typography', { v: 2, roles, custom: cur.custom });
    res.redirect('/admin/phong-chu?saved=1');
  });
  adminRouter.post('/phong-chu/upload', (req, res) => {
    fontUpload.single('font')(req, res, (err) => {
      if (err) return renderFonts(res, req, err.message, 400);
      if (!auth.csrfOk(req)) return expired(res);
      const name = fontsMod.safeName(req.body.name);
      if (!req.file || !name) return renderFonts(res, req, 'Vui lòng nhập tên và chọn file phông.', 400);
      const cur = fontsMod.read();
      const w = parseInt(req.body.weight, 10);
      cur.custom.push({
        id: Date.now().toString(36),
        name,
        file: 'assets/uploads/fonts/' + req.file.filename,
        weight: [300, 400, 500, 700, 800, 900].includes(w) ? w : 400,
        style: req.body.style === 'italic' ? 'italic' : 'normal'
      });
      writeJSON('typography', { v: 2, roles: cur.roles, custom: cur.custom });
      res.redirect('/admin/phong-chu?saved=1');
    });
  });
  adminRouter.post('/phong-chu/:id/delete', auth.verifyCsrf, (req, res) => {
    const cur = fontsMod.read();
    const item = cur.custom.find((c) => c.id === req.params.id);
    if (item) {
      deleteUploadedFile(item.file);
      cur.custom = cur.custom.filter((c) => c.id !== req.params.id);
      Object.keys(cur.roles).forEach((k) => { if (cur.roles[k] === 'c-' + item.id) delete cur.roles[k]; });
      writeJSON('typography', { v: 2, roles: cur.roles, custom: cur.custom });
    }
    res.redirect('/admin/phong-chu');
  });

  // ---------- Hiệu ứng xuất hiện ----------
  adminRouter.get('/hieu-ung', (req, res) => {
    const fxm = require('./effects');
    res.render('admin/effects-form', { cfg: fxm.getEffects(), sections: fxm.SECTIONS, effects: fxm.EFFECTS, csrfToken: csrf(req), saved: req.query.saved === '1' });
  });
  adminRouter.post('/hieu-ung', auth.verifyCsrf, (req, res) => {
    const fxm = require('./effects');
    const items = {};
    const delays = {};
    fxm.SECTIONS.forEach((s) => {
      const v = one(req.body['fx_' + s.key]);
      if (fxm.EFFECTS.some((e) => e.key === v)) items[s.key] = v;
      const d = one(req.body['delay_' + s.key]).replace(',', '.');
      if (d !== '' && !isNaN(parseFloat(d))) delays[s.key] = fxm.num(d, 0, 5, 0);
    });
    writeJSON('effects', {
      duration: fxm.num(req.body.duration, 0.1, 5, 0.8),
      gap: fxm.num(req.body.gap, 0, 2, 0.12),
      delay: fxm.num(req.body.delay, 0, 5, 0.2),
      stagger: req.body.stagger === '1',
      delays,
      items
    });
    res.redirect('/admin/hieu-ung?saved=1');
  });

  // ---------- Nhập nội dung mẫu theo thiết kế ----------
  adminRouter.get('/nhap-mau', (req, res) => {
    res.render('admin/demo-import', { csrfToken: csrf(req), done: req.query.done === '1', counts: { news: req.query.news || 0, projects: req.query.projects || 0, jobs: req.query.jobs || 0, hero: req.query.hero || 0, partners: req.query.partners || 0 } });
  });
  adminRouter.post('/nhap-mau', auth.verifyCsrf, (req, res) => {
    const c = require('./demo-content').importDemo();
    res.redirect('/admin/nhap-mau?done=1&news=' + c.news + '&projects=' + c.projects + '&jobs=' + c.jobs + '&hero=' + c.hero + '&partners=' + c.partners);
  });

  // ---------- Tin nhắn liên hệ (form chân trang) ----------
  // ---------- Gửi thông tin khách về email ----------
  const mailer = require('./mailer');
  function renderMail(res, req, extra) {
    const cfg = mailer.getMail();
    res.render('admin/mail-form', Object.assign({
      cfg: Object.assign({}, cfg, { pass: '' }), hasPass: !!cfg.pass, defaultTo: sd.getFooter().email,
      csrfToken: csrf(req), notice: null, error: null
    }, extra || {}));
  }
  adminRouter.get('/gui-email', (req, res) => renderMail(res, req, req.query.saved === '1' ? { notice: { ok: true, message: 'Đã lưu cài đặt email.' } } : {}));
  adminRouter.post('/gui-email', auth.verifyCsrf, async (req, res) => {
    const old = mailer.getMail();
    const port = parseInt(one(req.body.port), 10);
    const cfg = {
      enabled: req.body.enabled === '1',
      host: mailer.clean(req.body.host),
      port: port > 0 && port < 65536 ? port : 465,
      user: mailer.clean(req.body.user),
      pass: req.body.pass ? String(req.body.pass) : old.pass,
      fromName: mailer.clean(req.body.fromName, 80) || 'Website Synetic',
      to: mailer.clean(req.body.to, 300) || sd.getFooter().email,
      cvTo: mailer.clean(req.body.cvTo, 300)
    };
    mailer.saveMail(cfg);
    if (req.body.action !== 'test') return res.redirect('/admin/gui-email?saved=1');
    const r = await mailer.sendTest(cfg);
    renderMail(res, req, { notice: r });
  });

  adminRouter.get('/tin-nhan', (req, res) => {
    const data = readJSON('contacts');
    res.render('admin/contacts-list', { items: data.items, csrfToken: csrf(req) });
  });
  adminRouter.post('/tin-nhan/:id/read', auth.verifyCsrf, (req, res) => {
    const data = readJSON('contacts');
    const item = data.items.find((i) => i.id === req.params.id);
    if (item) { item.read = !item.read; writeJSON('contacts', data); }
    res.redirect('/admin/tin-nhan');
  });
  adminRouter.post('/tin-nhan/:id/delete', auth.verifyCsrf, (req, res) => {
    const data = readJSON('contacts');
    data.items = data.items.filter((i) => i.id !== req.params.id);
    writeJSON('contacts', data);
    res.redirect('/admin/tin-nhan');
  });

  // ---------- Hồ sơ ứng viên (CV) ----------
  const applications = require('./applications');
  adminRouter.get('/ung-vien', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.render('admin/applications-list', { items: applications.list(), csrfToken: csrf(req) });
  });
  adminRouter.get('/ung-vien/:id/cv', (req, res) => {
    const item = applications.get(req.params.id);
    const file = applications.cvPath(item);
    if (!file || !require('fs').existsSync(file)) return res.status(404).type('text/plain; charset=utf-8').send('Không tìm thấy file CV.');
    applications.setRead(item.id, true);
    res.set('Cache-Control', 'no-store');
    res.download(file, applications.downloadName(item));
  });
  adminRouter.post('/ung-vien/:id/read', auth.verifyCsrf, (req, res) => {
    const item = applications.get(req.params.id);
    if (item) applications.setRead(item.id, !item.read);
    res.redirect('/admin/ung-vien');
  });
  adminRouter.post('/ung-vien/:id/delete', auth.verifyCsrf, (req, res) => {
    applications.remove(req.params.id);
    res.redirect('/admin/ung-vien');
  });

  // ---------- Chân trang ----------
  const footerKeys = ['companyName', 'address', 'phone', 'email', 'website', 'facebook', 'tiktok', 'messenger', 'zalo', 'copyright'];
  adminRouter.get('/lien-he', (req, res) => {
    res.render('admin/footer-form', { footer: sd.getFooter(), csrfToken: csrf(req), error: null, saved: req.query.saved === '1' });
  });
  adminRouter.post('/lien-he', auth.verifyCsrf, (req, res) => {
    const footer = readJSON('footer');
    footerKeys.forEach((k) => { footer[k] = one(req.body[k]); });
    writeJSON('footer', footer);
    res.redirect('/admin/lien-he?saved=1');
  });

  // ---------- Giá trị cốt lõi ----------
  adminRouter.get('/gia-tri', (req, res) => {
    const cv = sd.getCoreValues();
    res.render('admin/core-values-form', { items: cv.items, note: cv.note, csrfToken: csrf(req), error: null, saved: req.query.saved === '1' });
  });
  adminRouter.post('/gia-tri', auth.verifyCsrf, (req, res) => {
    const titles = arr(req.body.title);
    const descriptions = arr(req.body.description);
    const items = titles.map((t, i) => ({ title: one(t), description: one(descriptions[i]) })).filter((v) => v.title);
    writeJSON('core-values', { items, note: one(req.body.note), longV1: true });
    res.redirect('/admin/gia-tri?saved=1');
  });

  // ---------- Chữ cố định trên website ----------
  const uiTexts = require('./ui-texts');
  adminRouter.get('/chu-co-dinh', (req, res) => {
    res.render('admin/ui-texts', { groups: uiTexts.groups(), csrfToken: csrf(req), saved: req.query.saved === '1' });
  });
  adminRouter.post('/chu-co-dinh', auth.verifyCsrf, (req, res) => {
    const values = {};
    uiTexts.REGISTRY.forEach((r) => { if (req.body['v_' + r[1]] !== undefined) values[r[1]] = req.body['v_' + r[1]]; });
    uiTexts.save(values);
    res.redirect('/admin/chu-co-dinh?saved=1');
  });

  // ---------- Tầm nhìn – Sứ mệnh ----------
  adminRouter.get('/tam-nhin-su-menh', (req, res) => {
    res.render('admin/vision-form', { v: sd.getVision(), csrfToken: csrf(req), saved: req.query.saved === '1' });
  });
  adminRouter.post('/tam-nhin-su-menh', auth.verifyCsrf, (req, res) => {
    const b = req.body;
    writeJSON('vision', {
      visionTitle: one(b.visionTitle),
      visionText: clean(b.visionText),
      goals: [1, 2, 3, 4, 5].map((i) => one(b['goal' + i])),
      missionTitle: one(b.missionTitle),
      missionText: clean(b.missionText),
      missionCards: [1, 2, 3, 4, 5].map((i) => ({ title: one(b['mTitle' + i]), text: clean(b['mText' + i]) }))
    });
    res.redirect('/admin/tam-nhin-su-menh?saved=1');
  });

  // ---------- Nội dung trang chủ ----------
  const homeKeys = Object.keys(sd.HOMEPAGE_DEFAULTS).filter((k) => k !== 'partnerItems');
  adminRouter.get('/noi-dung-trang-chu', (req, res) => {
    res.render('admin/homepage-form', { homepage: sd.getHomepage(), csrfToken: csrf(req), error: null, saved: req.query.saved === '1' });
  });
  adminRouter.post('/noi-dung-trang-chu', auth.verifyCsrf, (req, res) => {
    const homepage = readJSON('homepage');
    homepage.mapQuery = one(req.body.mapQuery);
    homeKeys.forEach((k) => { homepage[k] = clean(req.body[k]); });
    const num = (v, min, max, def) => { const n = parseFloat(String(v).replace(',', '.')); return String(n >= min && n <= max ? n : def); };
    homepage.heroAnimEvery = req.body.heroAnimEvery === '1' ? '1' : '0';
    homepage.heroWordDuration = num(homepage.heroWordDuration, 0.2, 5, sd.HOMEPAGE_DEFAULTS.heroWordDuration);
    homepage.heroWordGap = num(homepage.heroWordGap, 0, 2, sd.HOMEPAGE_DEFAULTS.heroWordGap);
    homepage.heroStartDelay = num(homepage.heroStartDelay, 0, 5, sd.HOMEPAGE_DEFAULTS.heroStartDelay);
    homepage.heroSlideSeconds = num(homepage.heroSlideSeconds, 3, 60, sd.HOMEPAGE_DEFAULTS.heroSlideSeconds);
    const titles = arr(req.body.partnerTitle);
    const texts = arr(req.body.partnerText);
    homepage.partnerItems = titles.map((t, i) => ({ title: one(t), text: one(texts[i]) })).filter((p) => p.title);
    writeJSON('homepage', homepage);
    res.redirect('/admin/noi-dung-trang-chu?saved=1');
  });

  // ---------- Trang tuyển dụng (chữ) ----------
  adminRouter.get('/trang-tuyen-dung', (req, res) => {
    res.render('admin/recruit-form', { r: sd.getRecruit(), csrfToken: csrf(req), saved: req.query.saved === '1' });
  });
  adminRouter.post('/trang-tuyen-dung', auth.verifyCsrf, (req, res) => {
    const pairs = (a, b, ka, kb) => arr(req.body[a]).map((x, i) => ({ [ka]: one(x), [kb]: one(arr(req.body[b])[i]) })).filter((p) => p[ka]);
    const data = {
      heroTitle: one(req.body.heroTitle),
      heroSub: one(req.body.heroSub),
      heroText: clean(req.body.heroText),
      heroText2: clean(req.body.heroText2),
      videoUrl: one(req.body.videoUrl),
      whyTitle: one(req.body.whyTitle),
      whyHighlight: one(req.body.whyHighlight),
      stats: pairs('statValue', 'statText', 'value', 'text'),
      whyItems: pairs('whyItemTitle', 'whyItemText', 'title', 'text')
    };
    writeJSON('recruit', data);
    res.redirect('/admin/trang-tuyen-dung?saved=1');
  });

  // ---------- Mạng lưới hoạt động ----------
  adminRouter.get('/mang-luoi', (req, res) => {
    res.render('admin/network-form', { n: sd.getNetwork(), csrfToken: csrf(req), saved: req.query.saved === '1' });
  });
  adminRouter.post('/mang-luoi', auth.verifyCsrf, (req, res) => {
    const titles = arr(req.body.itemTitle);
    const descs = arr(req.body.itemText);
    writeJSON('network', {
      title: one(req.body.title),
      centerText: clean(req.body.centerText),
      items: titles.map((t, i) => ({ title: one(t), description: one(descs[i]) })).filter((p) => p.title)
    });
    res.redirect('/admin/mang-luoi?saved=1');
  });
};
