(function () {
  'use strict';

  const m = window.location.pathname.match(/^\/s\/([a-zA-Z0-9_-]+)/);
  const SHOP_ID = m ? m[1] : 'daydream';
  const CART_KEY = `min_catalog_cart_${SHOP_ID}`;
  const VARIANT = document.body.dataset.variant || 'gallery';

  const state = {
    site: null,
    items: [],
    filtered: [],
    category: 'ALL',
    search: '',
    cart: {}
  };

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Strip verbose parenthetical notes on grid cards to keep cards ultra-clean (full name shown in detail modal)
  function shortTitle(name) {
    const cleaned = String(name || '').replace(/[（(][^）)]*[）)]/g, '').trim();
    return cleaned || String(name || '');
  }

  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2000);
  }

  function money(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '询价';
    return `¥${Number(v).toFixed(2).replace(/\.00$/, '')}`;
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

  async function init() {
    loadCart();
    bindEvents();
    try {
      const res = await fetch(`/api/shops/${SHOP_ID}/meta`);
      const meta = await res.json();
      if (!res.ok) return showError('未找到页面', meta.message || '请确认链接是否正确');
      if (meta.expired) return showError('页面已暂停', '请联系商家更新托管服务');
      if (!meta.hasCatalog) return showError('暂无商品', '商家尚未同步货盘表');

      if (meta.requiresPassword && !meta.unlockedAccess) {
        $('loadingView').classList.add('hidden');
        $('gateBrandName').textContent = meta.sitePreview?.brandName || '私密选货';
        $('gateHint').textContent = meta.sitePreview?.accessHint || '请输入查看口令';
        document.title = meta.sitePreview?.brandName || '访问验证';
        $('passwordView').classList.remove('hidden');
        return;
      }
      await loadCatalog();
    } catch {
      showError('加载失败', '请检查网络后刷新');
    }
  }

  async function loadCatalog() {
    const res = await fetch(`/api/shops/${SHOP_ID}/catalog`);
    const data = await res.json();
    if (!res.ok) return showError('无法读取', data.message || '请稍后再试');

    state.site = data.site;
    state.items = data.items || [];
    document.title = data.site.brandName || '选货';

    const brandEl = $('brandName');
    if (brandEl) brandEl.textContent = data.site.brandName || '白日梦局';

    const countEl = $('totalCount');
    if (countEl) countEl.textContent = `${state.items.length} 款`;

    // Populate rules modal quietly (out of main page!)
    if ($('ruleLineVal')) $('ruleLineVal').textContent = data.site.ruleLine || '支持混批，具体联系微信确认';
    if ($('pricingNoticeVal')) $('pricingNoticeVal').textContent = data.site.pricingNotice || '参考拿货价，以微信最终核价为准';
    if ($('pricingFootVal')) $('pricingFootVal').textContent = data.site.pricingNoticeFoot || '';
    if ($('vipTriggerBtn')) {
      $('vipTriggerBtn').classList.toggle('hidden', !(data.site.hasVipPriceLock && !data.site.unlockedVip));
    }

    renderCategories();
    applyFilterAndRender();
    updateCartUI();

    $('loadingView').classList.add('hidden');
    $('passwordView').classList.add('hidden');
    $('app').classList.remove('hidden');
  }

  function renderCategories() {
    const cats = [...new Set(state.items.map((i) => i.category).filter(Boolean))];
    const hasTail = state.items.some((i) => i.isTailLot);
    const list = [
      { key: 'ALL', label: '全部' },
      ...cats.map((c) => ({ key: c, label: c })),
      ...(hasTail ? [{ key: '__TAIL__', label: '尾货' }] : [])
    ];
    $('catNav').innerHTML = list
      .map(
        (c) =>
          `<button class="nav-cat ${state.category === c.key ? 'active' : ''}" data-cat="${esc(c.key)}">${esc(c.label)}</button>`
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

  function renderGrid() {
    const grid = $('productGrid');
    if (state.filtered.length === 0) {
      grid.innerHTML = '';
      $('emptyState').classList.remove('hidden');
      return;
    }
    $('emptyState').classList.add('hidden');

    grid.innerHTML = state.filtered
      .map((item) => {
        const qty = state.cart[item.id] || 0;
        const selected = qty > 0;
        const title = shortTitle(item.name);
        const priceText = item.priceLocked ? 'VIP' : money(item.wholesalePrice);

        const ctrl = selected
          ? `<div class="qty-pill">
               <button data-act="dec" data-id="${esc(item.id)}" aria-label="减少">−</button>
               <span>${qty}</span>
               <button data-act="inc" data-id="${esc(item.id)}" aria-label="增加">+</button>
             </div>`
          : `<button class="plus-btn" data-act="add" data-id="${esc(item.id)}" aria-label="加入要货单">+</button>`;

        // Keep ONLY 2 quiet lines under clean full-bleed photography
        return `
          <article class="p-card ${selected ? 'is-selected' : ''}">
            <div class="p-media" data-detail="${esc(item.id)}">
              <img src="${esc(item.imageUrl)}" alt="${esc(title)}" loading="lazy" />
              ${item.isTailLot ? '<span class="p-dot-tag">尾货</span>' : ''}
            </div>
            <div class="p-meta">
              <div class="p-text" data-detail="${esc(item.id)}">
                <h3 class="p-title">${esc(title)}</h3>
                <div class="p-price">${esc(priceText)}</div>
              </div>
              <div class="p-ctrl">${ctrl}</div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function mutateCart(itemId, action) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const cur = state.cart[itemId] || 0;
    const minQ = item.isTailLot ? Math.max(1, item.stock) : Math.max(1, item.minOrder || 1);
    const step = item.isTailLot ? minQ : Math.max(1, item.step || 1);

    if (action === 'add') {
      state.cart[itemId] = Math.min(item.stock || minQ, minQ);
      toast(`已加入 ${state.cart[itemId]} 件`);
    } else if (action === 'inc') {
      const nxt = cur + step;
      if (item.stock > 0 && nxt > item.stock) {
        state.cart[itemId] = item.stock;
        toast(`库存上限 ${item.stock} 件`);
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
    if ($('bagCount')) $('bagCount').textContent = String(st.skus);
    const dock = $('floatingDock');
    if (dock) {
      dock.classList.toggle('hidden', st.skus === 0);
      if ($('dockSummary')) $('dockSummary').textContent = `${st.skus} 款 · ${st.qty} 件 · ¥${st.total.toFixed(2).replace(/\.00$/, '')}`;
    }
  }

  function openDetail(itemId) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const qty = state.cart[item.id] || 0;
    const extras = Object.entries(item.extraAttrs || {}).filter(([k, v]) => v && k !== '是否本周主推');
    const specs = [
      ['系列', item.ip],
      ['款号', item.sku],
      ['规格', item.spec || '—'],
      ['在库', `${item.stock} 件`],
      ['起拿', item.isTailLot ? `整拿 ${item.stock} 件` : `${item.minOrder} 件起`],
      ...(item.marketPrice !== null ? [['市价', `¥${Number(item.marketPrice).toFixed(0)}`]] : []),
      ...extras,
      ...(item.note ? [['备注', item.note]] : [])
    ];

    $('detailBody').innerHTML = `
      <div class="d-img-wrap"><img src="${esc(item.imageUrl)}" alt="${esc(item.name)}" /></div>
      <div class="d-info">
        <div class="d-head">
          <h3>${esc(item.name)}</h3>
          <div class="d-price">${item.priceLocked ? 'VIP 可见' : money(item.wholesalePrice)}</div>
        </div>
        <div class="d-specs">
          ${specs.map(([k, v]) => `<div class="d-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}
        </div>
        <button id="detailAddBtn" class="primary-action">
          ${qty > 0 ? `已选 ${qty} 件 · 继续加选` : item.isTailLot ? `整拿 ${item.stock} 件` : `选入 ${item.minOrder} 件`}
        </button>
      </div>
    `;

    $('detailAddBtn').onclick = () => {
      mutateCart(item.id, qty > 0 ? 'inc' : 'add');
      openDetail(item.id);
    };
    $('detailModal').classList.remove('hidden');
  }

  function openCart() {
    const st = cartStats();
    $('drawerTotal').textContent = `¥${st.total.toFixed(2).replace(/\.00$/, '')}`;
    const listEl = $('cartItemsList');
    if (st.entries.length === 0) {
      listEl.innerHTML = '<div class="empty-inline">清单为空</div>';
    } else {
      listEl.innerHTML = st.entries
        .map(
          ({ item, qty }) => `
        <div class="c-row">
          <img src="${esc(item.imageUrl)}" alt="" />
          <div class="c-mid">
            <div class="c-name">${esc(shortTitle(item.name))}</div>
            <div class="c-sub">${item.priceLocked ? 'VIP' : money(item.wholesalePrice)} × ${qty}</div>
          </div>
          <div class="qty-pill">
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
    let html = `<button id="copyOrderBtn" class="primary-action" ${st.entries.length === 0 ? 'disabled' : ''}>复制要货单 · 微信核价</button>`;
    if (s.paymentMode === 'external-link' && s.paymentUrl) {
      html += `<a class="secondary-action" href="${esc(s.paymentUrl)}" target="_blank" rel="noopener">前往店铺直接下单 ↗</a>`;
    }
    if (s.wechatId) {
      html += `<button id="copyWxBtn" class="ghost-action">微信号：${esc(s.wechatId)}（点击复制）</button>`;
    }
    $('paymentActionBox').innerHTML = html;

    const copyBtn = $('copyOrderBtn');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        if (!st.entries.length) return;
        const lines = [
          `【${s.brandName} · 要货单】`,
          `共 ${st.skus} 款 / ${st.qty} 件 · 参考 ¥${st.total.toFixed(2)}`,
          ...st.entries.map(({ item, qty }, i) => `${i + 1}. [${item.sku}] ${shortTitle(item.name)} × ${qty}`),
          window.location.href
        ].join('\n');
        try {
          await navigator.clipboard.writeText(lines);
          toast('已复制，去微信粘贴发送');
        } catch {
          prompt('请复制要货单：', lines);
        }
      };
    }

    const wxBtn = $('copyWxBtn');
    if (wxBtn) {
      wxBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(s.wechatId);
          toast(`已复制微信号 ${s.wechatId}`);
        } catch {
          toast(s.wechatId);
        }
      };
    }

    $('cartModal').classList.remove('hidden');
  }

  function bindEvents() {
    if ($('searchToggleBtn')) {
      $('searchToggleBtn').onclick = () => {
        const box = $('searchBar');
        box.classList.toggle('hidden');
        if (!box.classList.contains('hidden')) $('searchInput').focus();
      };
    }

    if ($('searchInput')) {
      $('searchInput').addEventListener('input', (e) => {
        state.search = e.target.value;
        applyFilterAndRender();
      });
    }

    if ($('rulesBtn')) {
      $('rulesBtn').onclick = () => $('rulesModal').classList.remove('hidden');
    }

    $('catNav').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      state.category = btn.dataset.cat;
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

    if ($('openBagBtn')) $('openBagBtn').onclick = openCart;
    if ($('dockOpenBtn')) $('dockOpenBtn').onclick = openCart;

    if ($('clearCartBtn')) {
      $('clearCartBtn').onclick = () => {
        state.cart = {};
        saveCart();
        renderGrid();
        updateCartUI();
        openCart();
      };
    }

    if ($('shareBtn')) {
      $('shareBtn').onclick = async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          toast('链接已复制');
        } catch {
          prompt('复制链接：', window.location.href);
        }
      };
    }

    if ($('accessUnlockForm')) {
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
    }

    if ($('vipTriggerBtn')) {
      $('vipTriggerBtn').onclick = () => $('vipModal').classList.remove('hidden');
    }

    if ($('vipUnlockForm')) {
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
        $('vipModal').classList.add('hidden');
        toast('底价已解锁');
        await loadCatalog();
      };
    }

    document.querySelectorAll('[data-close]').forEach((b) => {
      b.onclick = () => $(b.dataset.close).classList.add('hidden');
    });
    document.querySelectorAll('.modal-bg').forEach((bg) => {
      bg.onclick = (e) => {
        if (e.target === bg) bg.classList.add('hidden');
      };
    });

    // Mark active variant in preview bar if present
    document.querySelectorAll('[data-switch]').forEach((a) => {
      if (a.dataset.switch === VARIANT) a.classList.add('is-active');
    });
  }

  init();
})();
