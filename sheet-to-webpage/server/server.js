'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3088);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
const ADMIN_KEY = process.env.ADMIN_KEY || 'admin_2026_local';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update(ADMIN_KEY + ':catalog-hub').digest('hex');

const DATA_DIR = path.join(__dirname, 'data');
const SHOPS_DIR = path.join(DATA_DIR, 'shops');
const MERCHANTS_FILE = path.join(DATA_DIR, 'merchants.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Basic built-in content safety word list (can be chained to Tencent Cloud TMS/IMS in production)
const BLOCKED_KEYWORDS = ['管制刀具', '迷药', '高仿名牌', '假烟', '涉黄', '赌博机'];

// Built-in Template Registry exposed via GET /api/templates for AI Skills
const TEMPLATE_CATALOG = [
  {
    id: 'atelier-serif',
    name: '青山画报风（旗舰首选）',
    tagline: '观夏 / Kinfolk 静奢展陈 · 暖石米白 · 宋明体字标 · 错落宽幅+双列节奏',
    bestFor: ['潮玩盲盒', '文创买手', '香氛家居', '设计师服饰', '精品礼盒'],
    supportsHeroImage: true,
    defaultHero: '/assets/hero_atelier.jpg'
  },
  {
    id: 'flagship-noir',
    name: '暗夜展厅风（旗舰暗调）',
    tagline: 'Gentle Monster / 泡泡玛特 MEGA 展厅 · 哑光炭黑 · 香槟金点缀',
    bestFor: ['限定手办', '潮牌买手', '数码外设', '高客单藏品', '机能配饰'],
    supportsHeroImage: true,
    defaultHero: '/assets/hero_noir.jpg'
  },
  {
    id: 'pure-gallery',
    name: '白墙画廊风（极简无首图）',
    tagline: 'SSENSE / Aesop 纯白留白 · 打开直奔大图网格 · 零文字噪点',
    bestFor: ['极简服装', '独立首饰', '摄影画册', '无主视觉图的通用货盘'],
    supportsHeroImage: false
  },
  {
    id: 'soft-lookbook',
    name: '奶油买手风（轻盈小程序感）',
    tagline: '小红书高阶买手店 · 温润米白圆角图 · 单手极速选货',
    bestFor: ['日用好物', '美妆个护', '母婴团购', '轻量私域画册'],
    supportsHeroImage: false
  },
  {
    id: 'classic-wholesale',
    name: '经典高密度批发风（档口效率）',
    tagline: '三栗家日谷批发质感 · 首屏直出价格说明/折扣/库存/IP筛选',
    bestFor: ['千款级日谷批发', '档口大宗报价', '强筛选高频选货'],
    supportsHeroImage: false
  }
];

const VALID_TEMPLATE_IDS = new Set([
  ...TEMPLATE_CATALOG.map((t) => t.id),
  'obsidian-drop',
  'editorial-select',
  'gallery-blindbox'
]);

function ensureDirs() {
  fs.mkdirSync(SHOPS_DIR, { recursive: true });
  if (!fs.existsSync(MERCHANTS_FILE)) {
    const initialMerchants = {
      daydream: {
        shopId: 'daydream',
        shopName: '白日梦局',
        apiToken: 'sk_demo_daydream_2026',
        plan: 'pro',
        maxItems: 5000,
        status: 'active',
        expiresAt: '2027-12-31T23:59:59+08:00',
        createdAt: new Date().toISOString(),
        notes: '内置演示商家（白日梦局潮玩盲盒）'
      },
      xingmeng: {
        shopId: 'xingmeng',
        shopName: '星梦屋 · 二次元盲盒日谷选货册',
        apiToken: 'sk_demo_xingmeng_2026',
        plan: 'pro',
        maxItems: 5000,
        status: 'active',
        expiresAt: '2027-12-31T23:59:59+08:00',
        createdAt: new Date().toISOString(),
        notes: '内置演示商家（日谷高密度批发风）'
      }
    };
    fs.writeFileSync(MERCHANTS_FILE, JSON.stringify(initialMerchants, null, 2), 'utf8');
  }
}

function loadMerchants() {
  ensureDirs();
  return JSON.parse(fs.readFileSync(MERCHANTS_FILE, 'utf8'));
}

function saveMerchants(merchants) {
  fs.writeFileSync(MERCHANTS_FILE, JSON.stringify(merchants, null, 2), 'utf8');
}

function findMerchantByToken(token) {
  if (!token) return null;
  const merchants = loadMerchants();
  return Object.values(merchants).find((m) => m.apiToken === token) || null;
}

function isExpired(merchant) {
  if (!merchant || !merchant.expiresAt) return false;
  return Date.now() > new Date(merchant.expiresAt).getTime();
}

function sanitizeShopId(id) {
  return String(id || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
}

function shopDir(shopId) {
  return path.join(SHOPS_DIR, sanitizeShopId(shopId));
}

function readShopCatalog(shopId) {
  const file = path.join(shopDir(shopId), 'catalog.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function appendTrackEvent(shopId, evt) {
  const dir = shopDir(shopId);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'events.jsonl');
  fs.appendFileSync(file, JSON.stringify(evt) + '\n', 'utf8');
}

function computeAnalytics(shopId, days = 7) {
  const file = path.join(shopDir(shopId), 'events.jsonl');
  const sinceMs = Date.now() - Math.max(1, Math.min(90, days)) * 24 * 3600 * 1000;
  const summary = {
    shopId,
    windowDays: days,
    pv: 0,
    uv: 0,
    itemViews: 0,
    cartAdds: 0,
    orderCopies: 0,
    payClicks: 0,
    shareClicks: 0,
    rates: {
      itemCtr: 0,
      cartRate: 0,
      orderRate: 0
    },
    topItems: [],
    sources: {},
    daily: {}
  };
  if (!fs.existsSync(file)) return summary;

  const visitors = new Set();
  const itemCounts = new Map();
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = new Date(e.ts || 0).getTime();
    if (ts < sinceMs) continue;
    const dayKey = (e.ts || '').slice(0, 10) || 'unknown';
    if (!summary.daily[dayKey]) summary.daily[dayKey] = { pv: 0, itemViews: 0, cartAdds: 0, orderCopies: 0 };
    if (e.visitorId) visitors.add(e.visitorId);
    if (e.event === 'page_view') {
      summary.pv += 1;
      summary.daily[dayKey].pv += 1;
      const src = e.utmSource || 'direct';
      summary.sources[src] = (summary.sources[src] || 0) + 1;
    } else if (e.event === 'item_view') {
      summary.itemViews += 1;
      summary.daily[dayKey].itemViews += 1;
      if (e.itemId) {
        const prev = itemCounts.get(e.itemId) || { itemId: e.itemId, name: e.itemName || e.itemId, views: 0, adds: 0 };
        prev.views += 1;
        itemCounts.set(e.itemId, prev);
      }
    } else if (e.event === 'cart_add') {
      summary.cartAdds += 1;
      summary.daily[dayKey].cartAdds += 1;
      if (e.itemId) {
        const prev = itemCounts.get(e.itemId) || { itemId: e.itemId, name: e.itemName || e.itemId, views: 0, adds: 0 };
        prev.adds += 1;
        itemCounts.set(e.itemId, prev);
      }
    } else if (e.event === 'order_copy') {
      summary.orderCopies += 1;
      summary.daily[dayKey].orderCopies += 1;
    } else if (e.event === 'pay_click') {
      summary.payClicks += 1;
    } else if (e.event === 'share_click') {
      summary.shareClicks += 1;
    }
  }
  summary.uv = visitors.size;
  summary.rates = {
    itemCtr: summary.pv > 0 ? Number(((summary.itemViews / summary.pv) * 100).toFixed(1)) : 0,
    cartRate: summary.pv > 0 ? Number(((summary.cartAdds / summary.pv) * 100).toFixed(1)) : 0,
    orderRate: summary.uv > 0 ? Number(((summary.orderCopies / summary.uv) * 100).toFixed(1)) : 0
  };
  summary.topItems = Array.from(itemCounts.values())
    .map((it) => ({
      ...it,
      addRate: it.views > 0 ? Number(Math.min(100, (it.adds / it.views) * 100).toFixed(1)) : null
    }))
    .sort((a, b) => b.adds * 3 + b.views - (a.adds * 3 + a.views))
    .slice(0, 10);
  return summary;
}

function signCookieValue(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyCookieValue(raw) {
  if (!raw || !raw.includes('.')) return null;
  const [encoded, sig] = raw.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      result[k] = decodeURIComponent(v);
    }
  }
  return result;
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function sendText(res, statusCode, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(statusCode, { 'Content-Type': contentType });
  res.end(text);
}

function serveFile(res, filePath, cacheControl = 'public, max-age=3600') {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    sendText(res, 404, 'Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml'
  };
  res.writeHead(200, {
    'Content-Type': mimeMap[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl,
    'X-Robots-Tag': 'noindex, nofollow'
  });
  fs.createReadStream(filePath).pipe(res);
}

function readJsonBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function checkBlockedContent(site, items) {
  const haystack = [
    site?.brandName,
    site?.subtitle,
    site?.headline,
    site?.pricingNotice,
    ...(Array.isArray(items) ? items.map((i) => `${i.name || ''} ${i.ip || ''} ${i.note || ''}`) : [])
  ].join(' ');
  for (const kw of BLOCKED_KEYWORDS) {
    if (haystack.includes(kw)) return kw;
  }
  return null;
}

function getBearerToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return req.headers['x-api-token'] || '';
}

function getRequestBaseUrl(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    // 1. Robots.txt — prevent search engines indexing merchant catalogs
    if (pathname === '/robots.txt') {
      sendText(res, 200, 'User-agent: *\nDisallow: /\n');
      return;
    }

    // 2. Health check & Public Template Registry (for AI Skills)
    if (pathname === '/api/health') {
      sendJson(res, 200, { ok: true, time: new Date().toISOString() });
      return;
    }

    if (pathname === '/api/templates' && req.method === 'GET') {
      sendJson(res, 200, { templates: TEMPLATE_CATALOG });
      return;
    }

    // 3. Static public assets
    if (pathname.startsWith('/assets/')) {
      const rel = path.normalize(pathname.replace(/^\/assets\//, '')).replace(/^(\.\.[/\\])+/, '');
      serveFile(res, path.join(PUBLIC_DIR, rel), 'no-cache');
      return;
    }

    // 4. Shop uploaded images: /shops/:shopId/images/:filename
    const imgMatch = pathname.match(/^\/shops\/([a-zA-Z0-9_-]+)\/images\/([a-zA-Z0-9._-]+)$/);
    if (imgMatch && req.method === 'GET') {
      const safeShop = sanitizeShopId(imgMatch[1]);
      const safeFile = path.basename(imgMatch[2]);
      serveFile(res, path.join(shopDir(safeShop), 'images', safeFile), 'public, max-age=86400');
      return;
    }

    // 5. Storefront HTML page: /s/:shopId
    const shopPageMatch = pathname.match(/^\/s\/([a-zA-Z0-9_-]+)\/?$/);
    if (shopPageMatch && req.method === 'GET') {
      const shopId = sanitizeShopId(shopPageMatch[1]);
      const catalog = readShopCatalog(shopId);
      const requestedTpl = reqUrl.searchParams.get('template') || catalog?.site?.templateId || 'atelier-serif';
      const flagshipMap = {
        'atelier-serif': { css: 'flagship-atelier.css', id: 'atelier', hero: '/assets/hero_atelier.jpg', themeColor: '#f4f1ea' },
        'flagship-noir': { css: 'flagship-noir.css', id: 'noir', hero: '/assets/hero_noir.jpg', themeColor: '#0b0b0d' }
      };
      if (flagshipMap[requestedTpl]) {
        const cfg = flagshipMap[requestedTpl];
        const heroUrl = catalog?.site?.heroImageUrl || cfg.hero;
        const html = fs
          .readFileSync(path.join(PUBLIC_DIR, 'flagship.html'), 'utf8')
          .replace('__FLAGSHIP_CSS__', cfg.css)
          .replace('__FLAGSHIP_ID__', cfg.id)
          .replace('/assets/__HERO_IMAGE__', heroUrl)
          .replace('__THEME_COLOR__', cfg.themeColor);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Robots-Tag': 'noindex, nofollow'
        });
        res.end(html);
        return;
      }
      const minimalMap = {
        'pure-gallery': { css: 'v-gallery.css', id: 'gallery' },
        'obsidian-drop': { css: 'v-obsidian.css', id: 'obsidian' },
        'soft-lookbook': { css: 'v-lookbook.css', id: 'lookbook' }
      };
      if (minimalMap[requestedTpl]) {
        const html = fs
          .readFileSync(path.join(PUBLIC_DIR, 'minimal.html'), 'utf8')
          .replace('__VARIANT_CSS__', minimalMap[requestedTpl].css)
          .replace('__VARIANT_ID__', minimalMap[requestedTpl].id);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Robots-Tag': 'noindex, nofollow'
        });
        res.end(html);
        return;
      }
      const htmlFile = requestedTpl === 'editorial-select' ? 'editorial.html' : 'storefront.html';
      serveFile(res, path.join(PUBLIC_DIR, htmlFile), 'no-cache');
      return;
    }

    // 6. Admin console page (/admin) & Merchant self-service analytics dashboard (/dashboard)
    if ((pathname === '/admin' || pathname === '/admin/') && req.method === 'GET') {
      serveFile(res, path.join(PUBLIC_DIR, 'admin.html'), 'no-cache');
      return;
    }

    if ((pathname === '/dashboard' || pathname === '/dashboard/') && req.method === 'GET') {
      serveFile(res, path.join(PUBLIC_DIR, 'dashboard.html'), 'no-cache');
      return;
    }

    // 7. Root landing page (never exposes other merchants)
    if (pathname === '/' && req.method === 'GET') {
      serveFile(res, path.join(PUBLIC_DIR, 'index.html'), 'no-cache');
      return;
    }

    // 8. API: Frontend anonymous analytics beacon
    const trackMatch = pathname.match(/^\/api\/shops\/([a-zA-Z0-9_-]+)\/track$/);
    if (trackMatch && req.method === 'POST') {
      const shopId = sanitizeShopId(trackMatch[1]);
      const merchants = loadMerchants();
      if (!merchants[shopId]) {
        sendJson(res, 404, { error: 'SHOP_NOT_FOUND' });
        return;
      }
      const body = await readJsonBody(req, 16 * 1024);
      const allowed = new Set(['page_view', 'item_view', 'cart_add', 'order_copy', 'pay_click', 'share_click']);
      if (!allowed.has(body.event)) {
        sendJson(res, 400, { error: 'INVALID_EVENT' });
        return;
      }
      appendTrackEvent(shopId, {
        ts: new Date().toISOString(),
        event: body.event,
        visitorId: String(body.visitorId || '').slice(0, 40),
        itemId: String(body.itemId || '').slice(0, 40),
        itemName: String(body.itemName || '').slice(0, 80),
        utmSource: String(body.utmSource || '').slice(0, 40),
        ua: String(req.headers['user-agent'] || '').slice(0, 120)
      });
      sendJson(res, 200, { ok: true });
      return;
    }

    // 9. API (Skill / Merchant): Query own shop analytics & subscription overview
    if (pathname === '/api/analytics' && req.method === 'GET') {
      const token = getBearerToken(req);
      const merchant = findMerchantByToken(token);
      if (!merchant) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '无效的 API Key，请检查是否输入完整' });
        return;
      }
      const days = Number(reqUrl.searchParams.get('days') || 7);
      const stats = computeAnalytics(merchant.shopId, days);
      const cat = readShopCatalog(merchant.shopId);
      const daysLeft = merchant.expiresAt
        ? Math.max(0, Math.ceil((new Date(merchant.expiresAt).getTime() - Date.now()) / (24 * 3600 * 1000)))
        : 999;
      sendJson(res, 200, {
        ...stats,
        shopName: cat?.site?.brandName || merchant.shopName,
        storefrontUrl: `${getRequestBaseUrl(req)}/s/${merchant.shopId}`,
        templateId: cat?.site?.templateId || 'atelier-serif',
        plan: merchant.plan,
        status: merchant.status,
        expired: isExpired(merchant),
        expiresAt: merchant.expiresAt,
        daysLeft,
        itemCount: cat?.items?.length || 0,
        updatedAt: cat?.updatedAt || null
      });
      return;
    }

    // 10. API: Get shop public metadata
    const metaMatch = pathname.match(/^\/api\/shops\/([a-zA-Z0-9_-]+)\/meta$/);
    if (metaMatch && req.method === 'GET') {
      const shopId = sanitizeShopId(metaMatch[1]);
      const merchants = loadMerchants();
      const merchant = merchants[shopId];
      if (!merchant) {
        sendJson(res, 404, { error: 'SHOP_NOT_FOUND', message: '未找到该选货册' });
        return;
      }
      const catalog = readShopCatalog(shopId);
      const expired = merchant.status !== 'active' || isExpired(merchant);
      const cookies = parseCookies(req);
      const accessSession = verifyCookieValue(cookies[`ch_access_${shopId}`]);
      const vipSession = verifyCookieValue(cookies[`ch_vip_${shopId}`]);
      const site = catalog?.site || {};
      const requiresPassword = Boolean(site.accessPassword);
      const hasVipPriceLock = Boolean(site.vipPricePassword);

      sendJson(res, 200, {
        shopId,
        expired,
        hasCatalog: Boolean(catalog),
        requiresPassword,
        unlockedAccess: !requiresPassword || (accessSession && accessSession.shopId === shopId && accessSession.type === 'access'),
        hasVipPriceLock,
        unlockedVip: !hasVipPriceLock || (vipSession && vipSession.shopId === shopId && vipSession.type === 'vip'),
        templateId: site.templateId || 'atelier-serif',
        sitePreview: {
          brandName: site.brandName || merchant.shopName,
          brandBadge: site.brandBadge || (merchant.shopName || '选')[0],
          subtitle: site.subtitle || '现货选货册',
          accessHint: site.accessHint || '请联系商家获取查看口令'
        }
      });
      return;
    }

    // 11. API: Unlock shop access password or VIP price password
    const unlockMatch = pathname.match(/^\/api\/shops\/([a-zA-Z0-9_-]+)\/unlock$/);
    if (unlockMatch && req.method === 'POST') {
      const shopId = sanitizeShopId(unlockMatch[1]);
      const catalog = readShopCatalog(shopId);
      if (!catalog) {
        sendJson(res, 404, { error: 'SHOP_NOT_FOUND' });
        return;
      }
      const body = await readJsonBody(req);
      const mode = body.mode === 'vip' ? 'vip' : 'access';
      const inputPwd = String(body.password || '').trim();
      const expectedPwd = mode === 'vip' ? String(catalog.site?.vipPricePassword || '') : String(catalog.site?.accessPassword || '');
      if (!expectedPwd || inputPwd !== expectedPwd) {
        sendJson(res, 403, { error: 'WRONG_PASSWORD', message: '口令不正确，请联系商家核对' });
        return;
      }
      const cookieName = mode === 'vip' ? `ch_vip_${shopId}` : `ch_access_${shopId}`;
      const val = signCookieValue({ shopId, type: mode, exp: Date.now() + 7 * 24 * 3600 * 1000 });
      sendJson(
        res,
        200,
        { ok: true, mode },
        {
          'Set-Cookie': `${cookieName}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}`
        }
      );
      return;
    }

    // 12. API: Get full shop catalog
    const catalogMatch = pathname.match(/^\/api\/shops\/([a-zA-Z0-9_-]+)\/catalog$/);
    if (catalogMatch && req.method === 'GET') {
      const shopId = sanitizeShopId(catalogMatch[1]);
      const merchants = loadMerchants();
      const merchant = merchants[shopId];
      if (!merchant) {
        sendJson(res, 404, { error: 'SHOP_NOT_FOUND', message: '未找到该选货册' });
        return;
      }
      if (merchant.status !== 'active' || isExpired(merchant)) {
        sendJson(res, 402, { error: 'SUBSCRIPTION_EXPIRED', message: '该商家选货册托管服务已到期，请联系商家续费更新' });
        return;
      }
      const catalog = readShopCatalog(shopId);
      if (!catalog) {
        sendJson(res, 404, { error: 'CATALOG_EMPTY', message: '该商家尚未上传货盘数据' });
        return;
      }
      const cookies = parseCookies(req);
      const site = { ...(catalog.site || {}) };
      const requiresPassword = Boolean(site.accessPassword);
      if (requiresPassword) {
        const accessSession = verifyCookieValue(cookies[`ch_access_${shopId}`]);
        if (!accessSession || accessSession.shopId !== shopId || accessSession.type !== 'access') {
          sendJson(res, 403, { error: 'PASSWORD_REQUIRED', message: '需要输入查看口令' });
          return;
        }
      }
      const hasVipPriceLock = Boolean(site.vipPricePassword);
      const vipSession = verifyCookieValue(cookies[`ch_vip_${shopId}`]);
      const unlockedVip = !hasVipPriceLock || (vipSession && vipSession.shopId === shopId && vipSession.type === 'vip');

      delete site.accessPassword;
      delete site.vipPricePassword;
      site.hasVipPriceLock = hasVipPriceLock;
      site.unlockedVip = unlockedVip;
      site.watermark = merchant.plan === 'free';

      const items = (catalog.items || []).map((item) => {
        if (!unlockedVip) {
          return {
            ...item,
            wholesalePrice: null,
            discountLabel: 'VIP可见',
            priceLocked: true
          };
        }
        return item;
      });

      sendJson(res, 200, {
        shopId,
        updatedAt: catalog.updatedAt,
        site,
        items
      });
      return;
    }

    // 13. API (Skill / Merchant): Upload product/hero/QR image
    if (pathname === '/api/upload-image' && req.method === 'POST') {
      const token = getBearerToken(req);
      const merchant = findMerchantByToken(token);
      if (!merchant) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '无效的 API Token' });
        return;
      }
      if (merchant.status !== 'active' || isExpired(merchant)) {
        sendJson(res, 402, { error: 'SUBSCRIPTION_EXPIRED', message: '订阅已到期，请续费后再同步' });
        return;
      }
      const body = await readJsonBody(req, 10 * 1024 * 1024);
      const rawBase64 = String(body.contentBase64 || '').replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
      if (!rawBase64) {
        sendJson(res, 400, { error: 'MISSING_IMAGE', message: '缺少图片内容' });
        return;
      }
      const buf = Buffer.from(rawBase64, 'base64');
      const rawName = path.basename(String(body.filename || 'img.webp'));
      const ext = (path.extname(rawName).toLowerCase() || '.webp').replace(/[^.a-z0-9]/g, '');
      const allowedExts = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif']);
      const finalExt = allowedExts.has(ext) ? ext : '.webp';
      const hash = crypto.createHash('md5').update(buf).digest('hex').slice(0, 12);
      const safeStem = path.basename(rawName, path.extname(rawName)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'prod';
      const finalName = `${safeStem}_${hash}${finalExt}`;

      const imgDir = path.join(shopDir(merchant.shopId), 'images');
      fs.mkdirSync(imgDir, { recursive: true });
      fs.writeFileSync(path.join(imgDir, finalName), buf);

      const relUrl = `/shops/${merchant.shopId}/images/${finalName}`;
      sendJson(res, 200, {
        ok: true,
        url: relUrl,
        fullUrl: `${getRequestBaseUrl(req)}${relUrl}`,
        bytes: buf.length
      });
      return;
    }

    // 14. API (Skill / Merchant): Publish / update catalog JSON
    if (pathname === '/api/publish' && req.method === 'POST') {
      const token = getBearerToken(req);
      const merchant = findMerchantByToken(token);
      if (!merchant) {
        sendJson(res, 401, { error: 'UNAUTHORIZED', message: '无效的 API Token' });
        return;
      }
      if (merchant.status !== 'active' || isExpired(merchant)) {
        sendJson(res, 402, { error: 'SUBSCRIPTION_EXPIRED', message: '订阅已到期，请续费后再发布更新' });
        return;
      }
      const body = await readJsonBody(req, 12 * 1024 * 1024);
      const site = body.site || {};
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        sendJson(res, 400, { error: 'EMPTY_ITEMS', message: '商品列表不能为空' });
        return;
      }
      const maxItems = merchant.maxItems || 2000;
      if (items.length > maxItems) {
        sendJson(res, 403, {
          error: 'ITEM_LIMIT_EXCEEDED',
          message: `当前套餐最多支持 ${maxItems} 款商品，本次提交了 ${items.length} 款，请升级订阅`
        });
        return;
      }
      const blocked = checkBlockedContent(site, items);
      if (blocked) {
        sendJson(res, 422, {
          error: 'CONTENT_BLOCKED',
          message: `内容安全审核未通过，包含违规关键词：${blocked}`
        });
        return;
      }

      const normalizedSite = {
        brandName: String(site.brandName || merchant.shopName || '选货册').slice(0, 40),
        brandBadge: String(site.brandBadge || (site.brandName || merchant.shopName || '选')[0]).slice(0, 2),
        subtitle: String(site.subtitle || '现货选货册').slice(0, 40),
        eyebrow: String(site.eyebrow || '现货直供，按款选货').slice(0, 40),
        headline: String(site.headline || '冬季潮玩选物').slice(0, 40),
        heroImageUrl: String(site.heroImageUrl || '').slice(0, 300),
        ruleLine: String(site.ruleLine || '支持混批 · 现货即发').slice(0, 80),
        pricingNoticeTitle: String(site.pricingNoticeTitle || '拿货与价格说明').slice(0, 20),
        pricingNotice: String(site.pricingNotice || '页面价格为参考拿货价，勾选要货单后发送微信核对最终库存与成交价。').slice(0, 300),
        pricingNoticeFoot: String(site.pricingNoticeFoot || '以实际折扣及最终核价表为准。').slice(0, 100),
        footerNote: String(site.footerNote || '要货单用于联系核货，不锁定库存。成交数量与价格以商家最终确认表为准。').slice(0, 120),
        templateId: VALID_TEMPLATE_IDS.has(site.templateId) ? site.templateId : 'atelier-serif',
        paymentMode: ['wechat-inquiry', 'payment-qr', 'external-link'].includes(site.paymentMode) ? site.paymentMode : 'wechat-inquiry',
        wechatId: String(site.wechatId || '').slice(0, 60),
        wechatNote: String(site.wechatNote || '复制要货单后，加微信直接发给客服核价').slice(0, 100),
        paymentUrl: String(site.paymentUrl || '').slice(0, 300),
        paymentQrUrl: String(site.paymentQrUrl || '').slice(0, 300),
        accessPassword: String(site.accessPassword || '').trim().slice(0, 32),
        accessHint: String(site.accessHint || '请联系商家获取查看口令').slice(0, 80),
        vipPricePassword: String(site.vipPricePassword || '').trim().slice(0, 32)
      };

      const normalizedItems = items.map((raw, idx) => ({
        id: String(raw.id || raw.sku || `SKU-${idx + 1}`).slice(0, 40),
        order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : idx + 1,
        sku: String(raw.sku || `NO.${String(idx + 1).padStart(4, '0')}`).slice(0, 40),
        name: String(raw.name || '未命名商品').slice(0, 100),
        ip: String(raw.ip || '精选系列').slice(0, 40),
        category: String(raw.category || '默认分类').slice(0, 30),
        spec: String(raw.spec || '').slice(0, 80),
        imageUrl: String(raw.imageUrl || '').slice(0, 300),
        wholesalePrice: raw.wholesalePrice !== null && raw.wholesalePrice !== undefined && raw.wholesalePrice !== '' ? Number(raw.wholesalePrice) : null,
        marketPrice: raw.marketPrice !== null && raw.marketPrice !== undefined && raw.marketPrice !== '' ? Number(raw.marketPrice) : null,
        discountLabel: String(raw.discountLabel || '').slice(0, 20),
        stock: Math.max(0, Number.isFinite(Number(raw.stock)) ? Math.floor(Number(raw.stock)) : 0),
        minOrder: Math.max(1, Number.isFinite(Number(raw.minOrder)) ? Math.floor(Number(raw.minOrder)) : 1),
        step: Math.max(1, Number.isFinite(Number(raw.step)) ? Math.floor(Number(raw.step)) : 1),
        isTailLot: Boolean(raw.isTailLot),
        tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 5).map((t) => String(t).slice(0, 20)) : [],
        note: String(raw.note || '').slice(0, 160),
        extraAttrs: raw.extraAttrs && typeof raw.extraAttrs === 'object' ? raw.extraAttrs : {}
      }));

      const payload = {
        updatedAt: new Date().toISOString(),
        site: normalizedSite,
        items: normalizedItems
      };

      const dir = shopDir(merchant.shopId);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify(payload, null, 2), 'utf8');

      const merchants = loadMerchants();
      if (merchants[merchant.shopId]) {
        merchants[merchant.shopId].shopName = normalizedSite.brandName;
        merchants[merchant.shopId].lastPublishedAt = payload.updatedAt;
        merchants[merchant.shopId].itemCount = normalizedItems.length;
        saveMerchants(merchants);
      }

      const baseUrl = getRequestBaseUrl(req);
      sendJson(res, 200, {
        ok: true,
        shopId: merchant.shopId,
        itemCount: normalizedItems.length,
        templateId: normalizedSite.templateId,
        storefrontPath: `/s/${merchant.shopId}`,
        storefrontUrl: `${baseUrl}/s/${merchant.shopId}`,
        updatedAt: payload.updatedAt
      });
      return;
    }

    // 15. Admin APIs (protected by X-Admin-Key)
    if (pathname.startsWith('/api/admin/')) {
      const providedKey = req.headers['x-admin-key'] || '';
      if (providedKey !== ADMIN_KEY) {
        sendJson(res, 401, { error: 'INVALID_ADMIN_KEY', message: '管理员密钥错误' });
        return;
      }

      if (pathname === '/api/admin/merchants' && req.method === 'GET') {
        const merchants = loadMerchants();
        const baseUrl = getRequestBaseUrl(req);
        const list = Object.values(merchants).map((m) => {
          const cat = readShopCatalog(m.shopId);
          const stats = computeAnalytics(m.shopId, 7);
          return {
            ...m,
            expired: isExpired(m),
            storefrontUrl: `${baseUrl}/s/${m.shopId}`,
            templateId: cat?.site?.templateId || 'atelier-serif',
            hasPassword: Boolean(cat?.site?.accessPassword),
            hasVipLock: Boolean(cat?.site?.vipPricePassword),
            itemCount: cat?.items?.length || 0,
            stats7d: { pv: stats.pv, uv: stats.uv, orderCopies: stats.orderCopies }
          };
        });
        sendJson(res, 200, { merchants: list });
        return;
      }

      if (pathname === '/api/admin/merchants' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const shopId = sanitizeShopId(body.shopId || `shop_${crypto.randomBytes(3).toString('hex')}`);
        if (!shopId) {
          sendJson(res, 400, { error: 'INVALID_SHOP_ID', message: '店铺 ID 只能包含字母、数字、短横线或下划线' });
          return;
        }
        const merchants = loadMerchants();
        if (merchants[shopId]) {
          sendJson(res, 409, { error: 'SHOP_EXISTS', message: `店铺 ID "${shopId}" 已存在` });
          return;
        }
        const days = Math.max(1, Number(body.days || 30));
        const expiresAt = new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
        const plan = body.plan === 'free' ? 'free' : 'pro';
        const apiToken = `sk_${shopId}_${crypto.randomBytes(8).toString('hex')}`;
        const created = {
          shopId,
          shopName: String(body.shopName || `${shopId} 选货册`).slice(0, 40),
          apiToken,
          plan,
          maxItems: plan === 'free' ? 20 : Number(body.maxItems || 5000),
          status: 'active',
          expiresAt,
          createdAt: new Date().toISOString(),
          notes: String(body.notes || '').slice(0, 100)
        };
        merchants[shopId] = created;
        saveMerchants(merchants);
        sendJson(res, 201, { ok: true, merchant: created, storefrontUrl: `${getRequestBaseUrl(req)}/s/${shopId}` });
        return;
      }

      const patchMatch = pathname.match(/^\/api\/admin\/merchants\/([a-zA-Z0-9_-]+)$/);
      if (patchMatch && req.method === 'PATCH') {
        const shopId = sanitizeShopId(patchMatch[1]);
        const merchants = loadMerchants();
        const m = merchants[shopId];
        if (!m) {
          sendJson(res, 404, { error: 'NOT_FOUND' });
          return;
        }
        const body = await readJsonBody(req);
        if (body.status && ['active', 'paused'].includes(body.status)) m.status = body.status;
        if (body.plan && ['free', 'pro'].includes(body.plan)) {
          m.plan = body.plan;
          m.maxItems = body.plan === 'free' ? 20 : 5000;
        }
        if (body.extendDays) {
          const base = Math.max(Date.now(), new Date(m.expiresAt || Date.now()).getTime());
          m.expiresAt = new Date(base + Number(body.extendDays) * 24 * 3600 * 1000).toISOString();
        }
        if (body.rotateToken) {
          m.apiToken = `sk_${shopId}_${crypto.randomBytes(8).toString('hex')}`;
        }
        saveMerchants(merchants);
        sendJson(res, 200, { ok: true, merchant: m });
        return;
      }
    }

    sendText(res, 404, 'Not Found');
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { error: 'PAYLOAD_TOO_LARGE', message: '请求体积过大' });
      return;
    }
    if (err.message === 'INVALID_JSON') {
      sendJson(res, 400, { error: 'INVALID_JSON', message: 'JSON 格式错误' });
      return;
    }
    console.error('[server error]', err);
    sendJson(res, 500, { error: 'INTERNAL_ERROR', message: '服务器内部错误' });
  }
});

ensureDirs();
server.listen(PORT, HOST, () => {
  console.log(`Catalog Hub running at http://${HOST}:${PORT}`);
  console.log(`Demo storefront: http://localhost:${PORT}/s/daydream`);
  console.log(`Admin console:   http://localhost:${PORT}/admin  (ADMIN_KEY=${ADMIN_KEY})`);
});
