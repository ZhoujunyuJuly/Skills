(function () {
  'use strict';

  const m = window.location.pathname.match(/^\/s\/([a-zA-Z0-9_-]+)/);
  const SHOP_ID = m ? m[1] : 'daydream';
  const CART_KEY = `flagship_cart_${SHOP_ID}`;
  const VISITOR_KEY = 'catalog_hub_vid';
  const MODE = document.body.dataset.flagship || 'atelier';

  const state = {
    site: null,
    items: [],
    filtered: [],
    category: 'ALL',
    search: '',
    cart: {}
  };

  let revealObserver = null;
  const $ = (id) => document.getElementById(id);

  function getVisitorId() {
    try {
      let vid = localStorage.getItem(VISITOR_KEY);
      if (!vid) {
        vid = 'v_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        localStorage.setItem(VISITOR_KEY, vid);
      }
      return vid;
    } catch {
      return 'v_anon';
    }
  }

  const UTM_SOURCE = new URLSearchParams(window.location.search).get('utm_source') || '';

  // Non-blocking lightweight analytics tracking (PV / 商品点击 / 加购 / 复制要货单 / 支付点击 / 分享)
  function track(event, extra = {}) {
    try {
      const payload = JSON.stringify({
        event,
        visitorId: getVisitorId(),
        utmSource: UTM_SOURCE,
        ...extra
      });
      const url = `/api/shops/${SHOP_ID}/track`;
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }));
      } else {
        fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(() => {});
      }
    } catch {}
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function cleanTitle(name) {
    return String(name || '').replace(/[（(][^）)]*[）)]/g, '').trim() || String(name || '');
  }

  function money(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '询价';
    return `¥ ${Number(v).toFixed(2).replace(/\.00$/, '')}`;
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 1900);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    document.body.removeChild(ta);
    return ok;
  }

  function loadCart() {
    try {
      const s = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
      if (s && typeof s === 'object') state.cart = s;
    } catch {
      state.cart = {};
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    } catch {}
  }

  function showError(title, desc) {
    $('loadingView').classList.add('hidden');
    $('passwordView').classList.add('hidden');
    $('app').classList.add('hidden');
    $('errorTitle').textContent = title;
    $('errorDesc').textContent = desc;
    $('errorView').classList.remove('hidden');
  }

  function openSheet(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => el.classList.add('is-open'));
  }

  function closeSheet(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('is-open');
    document.body.style.overflow = '';
    setTimeout(() => {
      if (!el.classList.contains('is-open')) el.classList.add('hidden');
    }, 240);
  }

  async function init() {
    loadCart();
    bindEvents();
    try {
      const res = await fetch(`/api/shops/${SHOP_ID}/meta`);
      const meta = await res.json();
      if (!res.ok) return showError('未找到展陈', meta.message || '请确认链接');
      if (meta.expired) return showError('展陈已暂停', '请联系主理人续费更新');
      if (!meta.hasCatalog) return showError('暂无展品', '货盘尚未同步');

      if (meta.requiresPassword && !meta.unlockedAccess) {
        $('loadingView').classList.add('hidden');
        $('gateBrandName').textContent = meta.sitePreview?.brandName || '私密展陈';
        $('gateHint').textContent = meta.sitePreview?.accessHint || '请输入访问口令';
        document.title = meta.sitePreview?.brandName || '私密展陈';
        $('passwordView').classList.remove('hidden');
        return;
      }
      await loadCatalog();
    } catch {
      showError('网络异常', '请稍后刷新');
    }
  }

  async function loadCatalog() {
    const res = await fetch(`/api/shops/${SHOP_ID}/catalog`);
    const data = await res.json();
    if (!res.ok) return showError('无法读取', data.message || '请稍后再试');

    state.site = data.site;
    state.items = data.items || [];

    const name = data.site.brandName || '白日梦局';
    document.title = name;
    $('brandName').textContent = name;
    $('footerBrand').textContent = name;
    $('heroTitle').textContent = data.site.headline || (MODE === 'noir' ? '暗夜藏品展陈' : '冬季潮玩选物');
    $('heroCountLabel').textContent = `浏览 ${state.items.length} 件在库现货`;

    $('ruleLineVal').textContent = data.site.ruleLine || '支持混批，具体联系微信核对';
    $('pricingNoticeVal').textContent = data.site.pricingNotice || '页面展示当日参考底价，最终成交以微信核价为准';
    $('pricingFootVal').textContent = data.site.pricingNoticeFoot || '上海现货仓 48 小时内发出';
    $('vipTriggerBtn').classList.toggle('hidden', !(data.site.hasVipPriceLock && !data.site.unlockedVip));

    renderCategories();
    applyFilterAndRender();
    updateCartUI();

    $('loadingView').classList.add('hidden');
    $('passwordView').classList.add('hidden');
    $('app').classList.remove('hidden');

    track('page_view');
  }

  function renderCategories() {
    const cats = [...new Set(state.items.map((i) => i.category).filter(Boolean))];
    const hasTail = state.items.some((i) => i.isTailLot);
    const tabs = [
      { key: 'ALL', label: '全部' },
      ...cats.map((c) => ({ key: c, label: c })),
      ...(hasTail ? [{ key: '__TAIL__', label: '尾货' }] : [])
    ];
    $('catNav').innerHTML = tabs
      .map(
        (t) =>
          `<button class="cat-tab ${state.category === t.key ? 'active' : ''}" data-cat="${esc(t.key)}">${esc(t.label)}</button>`
      )
      .join('');
  }

  function applyFilterAndRender() {
    const q = state.search.trim().toLowerCase();
    state.filtered = state.items.filter((item) => {
      if (state.category === '__TAIL__' && !item.isTailLot) return false;
      if (state.category !== 'ALL' && state.category !== '__TAIL__' && item.category !== state.category) return false;
      if (q) {
        const hay = `${item.name} ${item.ip} ${item.sku} ${item.category} ${item.spec}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    renderGrid();
  }

  function setupReveal() {
    if (revealObserver) revealObserver.disconnect();
    const cards = document.querySelectorAll('.ex-card');
    if (!('IntersectionObserver' in window)) {
      cards.forEach((c) => c.classList.add('is-visible'));
      return;
    }
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -30px 0px', threshold: 0.05 }
    );
    cards.forEach((c) => revealObserver.observe(c));
  }

  function renderGrid() {
    const grid = $('productGrid');
    if (state.filtered.length === 0) {
      grid.innerHTML = '';
      $('emptyState').classList.remove('hidden');
      return;
    }
    $('emptyState').classList.add('hidden');

    const enableRhythm = state.category === 'ALL' && !state.search.trim();

    grid.innerHTML = state.filtered
      .map((item, idx) => {
        const qty = state.cart[item.id] || 0;
        const selected = qty > 0;
        const isWide = enableRhythm && (idx === 0 || idx === 5);
        const title = cleanTitle(item.name);
        const num = String(idx + 1).padStart(2, '0');
        const priceText = item.priceLocked ? 'VIP 见底价' : money(item.wholesalePrice);

        const actionEl = selected
          ? `<div class="qty-ctrl">
               <button data-act="dec" data-id="${esc(item.id)}" aria-label="减少">−</button>
               <span>${qty}</span>
               <button data-act="inc" data-id="${esc(item.id)}" aria-label="增加">+</button>
             </div>`
          : isWide
          ? `<button class="add-pill" data-act="add" data-id="${esc(item.id)}">＋ 选入</button>`
          : `<button class="add-circle" data-act="add" data-id="${esc(item.id)}" aria-label="选入要货单">+</button>`;

        return `
          <article class="ex-card ${isWide ? 'is-wide' : ''} ${selected ? 'is-selected' : ''}">
            <div class="ex-media" data-detail="${esc(item.id)}">
              <img src="${esc(item.imageUrl)}" alt="${esc(title)}" loading="lazy" />
              ${item.isTailLot ? '<span class="ex-stamp">尾货</span>' : ''}
            </div>
            <div class="ex-body">
              <div class="ex-series" data-detail="${esc(item.id)}">
                <span class="ex-num">${num}</span>
                <span>${esc(item.ip)}</span>
              </div>
              <h3 class="ex-title" data-detail="${esc(item.id)}">${esc(title)}</h3>
              ${isWide && item.spec ? `<p class="ex-wide-spec" data-detail="${esc(item.id)}">${esc(item.spec)}</p>` : ''}
              <div class="ex-foot">
                <span class="ex-price">${esc(priceText)}</span>
                ${actionEl}
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    setupReveal();
  }

  function mutateCart(itemId, action) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const cur = state.cart[itemId] || 0;
    const minQ = item.isTailLot ? Math.max(1, item.stock) : Math.max(1, item.minOrder || 1);
    const step = item.isTailLot ? minQ : Math.max(1, item.step || 1);

    if (action === 'add') {
      state.cart[itemId] = Math.min(item.stock || minQ, minQ);
      toast(`已选入 ${state.cart[itemId]} 件`);
      track('cart_add', { itemId: item.id, itemName: cleanTitle(item.name) });
    } else if (action === 'inc') {
      const nxt = cur + step;
      if (item.stock > 0 && nxt > item.stock) {
        state.cart[itemId] = item.stock;
        toast(`现货上限 ${item.stock} 件`);
      } else {
        state.cart[itemId] = nxt;
      }
    } else if (action === 'dec') {
      const nxt = cur - step;
      if (nxt < minQ) delete state.cart[itemId];
      else state.cart[itemId] = nxt;
    }
    saveCart();
    renderGrid();
    document.querySelectorAll('.ex-card').forEach((c) => c.classList.add('is-visible'));
    updateCartUI();
  }

  function cartStats() {
    let skus = 0, qty = 0, total = 0;
    const entries = [];
    for (const [id, q] of Object.entries(state.cart)) {
      if (q <= 0) continue;
      const item = state.items.find((i) => i.id === id);
      if (!item) continue;
      skus++;
      qty += q;
      const line = item.wholesalePrice !== null ? Number(item.wholesalePrice) * q : null;
      if (line !== null) total += line;
      entries.push({ item, qty: q, line });
    }
    return { skus, qty, total, entries };
  }

  function updateCartUI() {
    const st = cartStats();
    const badge = $('bagCount');
    badge.textContent = String(st.skus);
    badge.classList.toggle('hidden', st.skus === 0);

    const dock = $('floatingDock');
    dock.classList.toggle('hidden', st.skus === 0);
    $('dockCountText').textContent = `${st.skus} 款 · ${st.qty} 件`;
    $('dockTotalText').textContent = `¥ ${st.total.toFixed(2).replace(/\.00$/, '')}`;
  }

  function openDetail(itemId) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    track('item_view', { itemId: item.id, itemName: cleanTitle(item.name) });

    const qty = state.cart[item.id] || 0;
    const extras = Object.entries(item.extraAttrs || {}).filter(([k, v]) => v && k !== '是否本周主推');
    const specs = [
      ['系列', item.ip],
      ['款号', item.sku],
      ['规格', item.spec || '—'],
      ['在库现货', `${item.stock} 件`],
      ['起拿规则', item.isTailLot ? `整拿 ${item.stock} 件` : `${item.minOrder} 件起`],
      ...(item.marketPrice !== null ? [['市场零售价', `¥ ${Number(item.marketPrice).toFixed(0)}`]] : []),
      ...extras,
      ...(item.note ? [['备注', item.note]] : [])
    ];

    $('detailScroll').innerHTML = `
      <div class="dt-img"><img src="${esc(item.imageUrl)}" alt="${esc(item.name)}" /></div>
      <div class="dt-pad">
        <div class="dt-series">${esc(item.ip)} · ${esc(item.sku)}</div>
        <h3 class="dt-title">${esc(item.name)}</h3>
        <div class="dt-price">${item.priceLocked ? 'VIP 代理口令可见' : money(item.wholesalePrice)}</div>
        <div class="dt-specs">
          ${specs.map(([k, v]) => `<div class="dt-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}
        </div>
      </div>
    `;

    $('detailFooter').innerHTML = `
      <button id="detailAddBtn" class="btn-solid">
        ${qty > 0 ? `已选 ${qty} 件 · 继续加选` : item.isTailLot ? `整拿 ${item.stock} 件加入清单` : `选入 ${item.minOrder} 件加入清单`}
      </button>
    `;

    $('detailAddBtn').onclick = () => {
      mutateCart(item.id, qty > 0 ? 'inc' : 'add');
      openDetail(item.id);
    };
    openSheet('detailModal');
  }

  function openCart() {
    const st = cartStats();
    $('drawerTotal').textContent = `¥ ${st.total.toFixed(2).replace(/\.00$/, '')}`;
    const listEl = $('cartItemsList');
    if (!st.entries.length) {
      listEl.innerHTML = '<div class="empty-msg" style="padding:44px 0;">清单暂未选入作品</div>';
    } else {
      listEl.innerHTML = st.entries
        .map(
          ({ item, qty }) => `
        <div class="cart-item">
          <img src="${esc(item.imageUrl)}" alt="" />
          <div class="cart-item-mid">
            <div class="cart-item-title">${esc(cleanTitle(item.name))}</div>
            <div class="cart-item-sub">${item.priceLocked ? 'VIP' : money(item.wholesalePrice)} × ${qty}</div>
          </div>
          <div class="qty-ctrl">
            <button data-dact="dec" data-id="${esc(item.id)}">−</button>
            <span>${qty}</span>
            <button data-dact="inc" data-id="${esc(item.id)}">+</button>
          </div>
        </div>
      `
        )
        .join('');
    }

    const s = state.site;
    let html = `<button id="copyOrderBtn" class="btn-solid" ${st.entries.length === 0 ? 'disabled' : ''}>复制要货单 · 微信核价</button>`;
    if (s.paymentMode === 'external-link' && s.paymentUrl) {
      html += `<a id="extPayLink" class="btn-outline" href="${esc(s.paymentUrl)}" target="_blank" rel="noopener">前往店铺直接下单 ↗</a>`;
    } else if (s.paymentMode === 'payment-qr' && s.paymentQrUrl) {
      html += `
        <div style="text-align:center;padding:10px;border:1px solid var(--line);">
          <img src="${esc(s.paymentQrUrl)}" alt="商家收款码" style="width:140px;height:140px;object-fit:contain;display:block;margin:0 auto 6px;" />
          <div style="font-size:11.5px;color:var(--ink-2);">长按识别或扫码支付定金/货款，并备注微信名</div>
        </div>`;
    }
    if (s.wechatId) {
      html += `<button id="copyWxBtn" class="btn-subtle">客服微信：${esc(s.wechatId)}（点此复制）</button>`;
    }
    $('paymentActionBox').innerHTML = html;

    const extPay = $('extPayLink');
    if (extPay) extPay.onclick = () => track('pay_click');

    const copyBtn = $('copyOrderBtn');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        if (!st.entries.length) return;
        track('order_copy');
        const lines = [
          `【${s.brandName} · 要货单】`,
          `共 ${st.skus} 款 / ${st.qty} 件 · 参考总计 ¥${st.total.toFixed(2)}`,
          ...st.entries.map(({ item, qty }, i) => `${i + 1}. [${item.sku}] ${cleanTitle(item.name)} × ${qty}`),
          window.location.href
        ].join('\n');
        if (await copyText(lines)) {
          toast('要货单已复制，请粘贴发送微信');
        } else {
          prompt('请复制要货单：', lines);
        }
      };
    }

    const wxBtn = $('copyWxBtn');
    if (wxBtn) {
      wxBtn.onclick = async () => {
        if (await copyText(s.wechatId)) {
          toast(`已复制微信号：${s.wechatId}`);
        } else {
          prompt('微信号：', s.wechatId);
        }
      };
    }

    openSheet('cartModal');
  }

  function bindEvents() {
    const mh = $('masthead');
    const onScroll = () => {
      mh.classList.toggle('is-scrolled', window.scrollY > 48);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    $('searchToggleBtn').onclick = () => {
      $('searchBar').classList.toggle('hidden');
      if (!$('searchBar').classList.contains('hidden')) {
        mh.classList.add('is-scrolled');
        $('searchInput').focus();
      }
    };
    $('searchCloseBtn').onclick = () => {
      state.search = '';
      $('searchInput').value = '';
      $('searchBar').classList.add('hidden');
      onScroll();
      applyFilterAndRender();
    };
    $('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      applyFilterAndRender();
    });

    $('rulesBtn').onclick = () => openSheet('rulesModal');

    $('shareBtn').onclick = async () => {
      track('share_click');
      if (await copyText(window.location.href)) {
        toast('展陈链接已复制');
      } else {
        prompt('复制展陈链接：', window.location.href);
      }
    };

    $('catNav').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      state.category = b.dataset.cat;
      renderCategories();
      applyFilterAndRender();
    });

    $('productGrid').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]');
      if (act) {
        e.stopPropagation();
        mutateCart(act.dataset.id, act.dataset.act);
        return;
      }
      const det = e.target.closest('[data-detail]');
      if (det) openDetail(det.dataset.detail);
    });

    $('cartItemsList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-dact]');
      if (b) {
        mutateCart(b.dataset.id, b.dataset.dact);
        openCart();
      }
    });

    $('openBagBtn').onclick = openCart;
    $('dockOpenBtn').onclick = openCart;
    $('dockOpenTrigger').onclick = openCart;

    $('clearCartBtn').onclick = () => {
      state.cart = {};
      saveCart();
      renderGrid();
      document.querySelectorAll('.ex-card').forEach((c) => c.classList.add('is-visible'));
      updateCartUI();
      openCart();
    };

    $('accessUnlockForm').onsubmit = async (e) => {
      e.preventDefault();
      $('accessErrorMsg').classList.add('hidden');
      const res = await fetch(`/api/shops/${SHOP_ID}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'access', password: $('accessPasswordInput').value.trim() })
      });
      const d = await res.json();
      if (!res.ok) {
        $('accessErrorMsg').textContent = d.message || '口令错误';
        $('accessErrorMsg').classList.remove('hidden');
        return;
      }
      await loadCatalog();
    };

    $('vipTriggerBtn').onclick = () => openSheet('vipModal');
    $('vipUnlockForm').onsubmit = async (e) => {
      e.preventDefault();
      $('vipErrorMsg').classList.add('hidden');
      const res = await fetch(`/api/shops/${SHOP_ID}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'vip', password: $('vipPasswordInput').value.trim() })
      });
      const d = await res.json();
      if (!res.ok) {
        $('vipErrorMsg').textContent = d.message || '口令错误';
        $('vipErrorMsg').classList.remove('hidden');
        return;
      }
      closeSheet('vipModal');
      toast('VIP 拿货底价已解锁');
      await loadCatalog();
    };

    document.querySelectorAll('[data-close]').forEach((b) => {
      b.onclick = () => closeSheet(b.dataset.close);
    });
    document.querySelectorAll('.sheet-bg').forEach((bg) => {
      bg.onclick = (e) => {
        if (e.target === bg) closeSheet(bg.id);
      };
    });

    document.querySelectorAll('[data-switch]').forEach((a) => {
      if (a.dataset.switch === MODE) a.classList.add('active');
    });
  }

  init();
})();
