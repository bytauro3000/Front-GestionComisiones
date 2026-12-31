const API_URL = (process.env.API_URL || 'https://api-vendelote.5.222.59.48.sslip.io').replace(/\/+$/, '');
const OG_IMAGE = 'https://res.cloudinary.com/kqee6exq/image/upload/f_jpg,q_auto:good,w_1200,h_630,c_fill/v1798695968/icoprofoma.png';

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
    .slice(0, 80);

const safeDecode = (value) => {
  try {
    return decodeURIComponent(String(value || ''));
  } catch {
    return String(value || '');
  }
};

const buildPage = ({ token, numero, canonical }) => {
  const pdfUrl = token
    ? `${API_URL}/api/proformas/pdf-publico/${encodeURIComponent(token)}`
    : '';
  const titulo = numero ? `Proforma ${numero}` : 'Proforma';
  const accion = token
    ? `<div class="acciones">
        <a class="btn primario" href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener">Ver PDF</a>
        <a class="btn" href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener" download>Descargar PDF</a>
      </div>`
    : `<p class="error">El enlace de la proforma no es válido.</p>`;

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Closure | ${escapeHtml(titulo)}</title>
  <meta name="description" content="Cotización de lotes emitida por Closure. Toca para ver el PDF.">
  <meta name="theme-color" content="#0b1220">
  <meta name="robots" content="noindex, nofollow">
  <meta property="og:title" content="Closure | ${escapeHtml(titulo)}">
  <meta property="og:description" content="Cotización de lotes emitida por Closure. Toca para ver el PDF.">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Closure">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta property="og:image" content="${escapeHtml(OG_IMAGE)}">
  <meta property="og:image:secure_url" content="${escapeHtml(OG_IMAGE)}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Proforma Closure">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${escapeHtml(OG_IMAGE)}">
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #f3f5f9;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    .tarjeta {
      width: min(720px, 100%);
      overflow: hidden;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      background: #fff;
      box-shadow: 0 18px 45px rgba(15, 23, 42, 0.12);
    }
    .hero { display: block; width: 100%; height: auto; }
    .contenido { padding: 28px 28px 26px; }
    .marca {
      margin: 0 0 8px;
      color: #4338ca;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.16em;
    }
    h1 { margin: 0 0 10px; font-size: clamp(26px, 5vw, 36px); line-height: 1.1; }
    .texto { margin: 0 0 24px; color: #475569; font-size: 16px; line-height: 1.5; }
    .acciones { display: flex; flex-wrap: wrap; gap: 12px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 48px;
      padding: 0 22px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      color: #0f172a;
      font-size: 15px;
      font-weight: 700;
      text-decoration: none;
    }
    .btn.primario { border-color: #4338ca; background: #4338ca; color: #fff; }
    .nota { margin: 20px 0 0; color: #64748b; font-size: 13px; }
    .error { margin: 0; color: #b91c1c; font-weight: 600; }
  </style>
</head>
<body>
  <main class="tarjeta">
    <img class="hero" src="${escapeHtml(OG_IMAGE)}" alt="Proforma Closure">
    <div class="contenido">
      <p class="marca">CLOSURE</p>
      <h1>${escapeHtml(titulo)}</h1>
      <p class="texto">La proforma está lista. Puedes revisarla o descargarla en PDF.</p>
      ${accion}
      <p class="nota">Documento emitido por Closure.</p>
    </div>
  </main>
</body>
</html>`;
};

module.exports = async (req, res) => {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'inmo-ventas.vercel.app';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const parsed = new URL(req.url || '/', `${proto}://${host}`);
  const segments = parsed.pathname.split('/').filter(Boolean);
  const rawToken = req.query?.token
    || (segments[0] !== 'api' ? segments[segments.length - 1] : '');
  const token = cleanText(safeDecode(rawToken));
  const numero = cleanText(safeDecode(
    req.query?.n || parsed.searchParams.get('n') || ''
  ));
  const canonical = token
    ? `${proto}://${host}/p/${encodeURIComponent(token)}${numero ? `?n=${encodeURIComponent(numero)}` : ''}`
    : `${proto}://${host}/p`;

  const html = buildPage({ token, numero, canonical });
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.end(html);
};
