const fs = require('fs');
const path = require('path');

const API_URL = process.env.API_URL || 'https://getioncomisiones.onrender.com';
const OG_IMAGE =
  'https://res.cloudinary.com/kqee6exq/image/upload/w_1200,c_limit,q_auto:good,f_jpg/v1797204401/file_00000000d010820ea9751c028eb0755f.png';

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const cleanText = (value) =>
  String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001f\u007f<>"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

const safeDecode = (value) => {
  try {
    return decodeURIComponent(String(value || ''));
  } catch {
    return String(value || '');
  }
};

const formatearProyecto = (value) =>
  cleanText(value)
    .toUpperCase()
    .replace(/\bPROGRAMA\s+DE\s+VIVIENDA\b/g, ' ')
    .replace(/\bPROGRAMA\s+RESIDENCIAL\b/g, ' ')
    .replace(/\bRESIDENCIAL\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const setTitle = (html, title) =>
  html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);

const setMeta = (html, attribute, key, content) => {
  const re = new RegExp(
    `<meta\\s+[^>]*${escapeRegExp(attribute)}=["']${escapeRegExp(key)}["'][^>]*>`,
    'i'
  );
  const tag = `<meta ${attribute}="${key}" content="${escapeHtml(content)}">`;
  if (re.test(html)) return html.replace(re, tag);
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`);
};

const fetchProyecto = async (token) => {
  if (!token) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `${API_URL}/api/public/planos/${encodeURIComponent(token)}`,
      { signal: controller.signal, headers: { accept: 'application/json' } }
    );
    if (!response.ok) return '';
    const data = await response.json();
    return cleanText(data?.proyecto);
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
};

const esIndexDeLaApp = (html) =>
  typeof html === 'string' && html.includes('<app-root') && html.includes('<base href="/">');

const fetchIndexHtml = async (req) => {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const candidates = [];
  if (host) candidates.push(`${proto}://${host}/index.html`);
  if (process.env.VERCEL_URL) candidates.push(`https://${process.env.VERCEL_URL}/index.html`);

  for (const url of candidates) {
    try {
      const response = await fetch(url, { headers: { accept: 'text/html' } });
      if (response.ok) {
        const html = await response.text();
        if (esIndexDeLaApp(html)) return html;
      }
    } catch {
      // Intentar con el siguiente origen.
    }
  }

  const localCandidates = [
    path.join(process.cwd(), 'dist', 'Front-Vende-Lote', 'browser', 'index.html'),
    path.join(process.cwd(), 'index.html')
  ];
  for (const file of localCandidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const html = fs.readFileSync(file, 'utf8');
      if (esIndexDeLaApp(html)) return html;
    } catch {
      // Sin archivo local.
    }
  }
  return '';
};

module.exports = async (req, res) => {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'inmo-ventas.vercel.app';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const parsed = new URL(req.url || '/', `${proto}://${host}`);

  const rawToken =
    req.query?.token ||
    safeDecode(parsed.pathname.split('/').filter(Boolean).pop() || '');
  const token = cleanText(rawToken);

  let proyecto = formatearProyecto(safeDecode(req.query?.p || parsed.searchParams.get('p') || ''));
  if (!proyecto) {
    proyecto = formatearProyecto(await fetchProyecto(token));
  }

  const html = await fetchIndexHtml(req);
  if (!html) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end('No se pudo cargar el plano.');
    return;
  }

  const title = proyecto
    ? `Closure | Plano Actualizado de ${proyecto}`
    : 'Closure | Plano Actualizado';
  const description = 'Sistema para la gestión de stock de lotes disponibles.';
  const canonical = `https://${host}/plano/${encodeURIComponent(token)}`;

  let out = setTitle(html, title);
  out = setMeta(out, 'name', 'description', description);
  out = setMeta(out, 'property', 'og:title', title);
  out = setMeta(out, 'property', 'og:description', description);
  out = setMeta(out, 'property', 'og:url', canonical);
  out = setMeta(out, 'property', 'og:image', OG_IMAGE);
  out = setMeta(out, 'property', 'og:image:secure_url', OG_IMAGE);
  out = setMeta(out, 'property', 'og:image:type', 'image/jpeg');
  out = setMeta(out, 'property', 'og:image:width', '1200');
  out = setMeta(out, 'property', 'og:image:height', '401');
  out = setMeta(out, 'name', 'twitter:card', 'summary_large_image');
  out = setMeta(out, 'name', 'twitter:image', OG_IMAGE);

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.end(out);
};
