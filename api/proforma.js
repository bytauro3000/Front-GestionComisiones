const API_URL = (process.env.API_URL || 'https://api-vendelote.5.222.59.48.sslip.io').replace(/\/+$/, '');
const OG_IMAGE = 'https://res.cloudinary.com/kqee6exq/image/upload/f_jpg,q_auto:good,w_1200,h_630,c_fill/v1798695968/icoprofoma.png';
const PREVIEW_BOT = /whatsapp|facebookexternalhit|facebookcatalog|twitterbot|telegrambot|linkedinbot|slackbot|discordbot|skypeuripreview|pinterestbot|googlebot|bingbot|bingpreview|applebot|vkshare|redditbot|embedly|iframely/i;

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

const buildPreviewPage = ({ token, numero, canonical, pdfUrl }) => {
  const titulo = numero ? `Proforma ${numero}` : 'Proforma';
  const fallback = pdfUrl
    ? `<p><a href="${escapeHtml(pdfUrl)}">Ver proforma</a></p>`
    : '<p>El enlace de la proforma no es válido.</p>';

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Closure | ${escapeHtml(titulo)}</title>
  <meta name="description" content="Cotización de lotes emitida por Closure. Toca para ver el PDF.">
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
</head>
<body>${fallback}</body>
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
  const pdfUrl = token
    ? `${API_URL}/api/proformas/pdf-publico/${encodeURIComponent(token)}`
    : '';
  const userAgent = String(req.headers['user-agent'] || '');
  const esPreview = PREVIEW_BOT.test(userAgent);

  if (!esPreview && pdfUrl) {
    res.statusCode = 302;
    res.setHeader('Location', pdfUrl);
    res.setHeader('Cache-Control', 'no-store');
    res.end();
    return;
  }

  const html = buildPreviewPage({ token, numero, canonical, pdfUrl });
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.end(html);
};
