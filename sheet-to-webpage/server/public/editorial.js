(function () {
  'use strict';

  const m = window.location.pathname.match(/^\/s\/([a-zA-Z0-9_-]+)/);
  const SHOP_ID = m ? m[1] : 'daydream';
  const CART_KEY = `ed_catalog_cart_${SHOP_ID}`;

  const state = {
    site: null,
    items: [],
    filtered: [],
    visibleCount: 40,
    category: 'ALL',
    ip: '',
    search: '',
    sortBy: 'order',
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

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  function money(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '微信核价';
    return `¥${Number(v).toFixed(2).replace(/\.00$/, '')}`;
  }

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const p = (n) => String(n).padStart(2, '0');
    return `STOCK ${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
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

  function showError(seal, title, desc) {
    $('loadingView').classList.add('hidden');
    $('passwordView').classList.add('hidden');
    $('app').classList.add('hidden');
    $('errorSeal').textContent = seal;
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
      if (!res.ok) {
        showError('无', '未找到该选货志', meta.message || '请确认商家链接是否正确。');
        return;
      }
      if (meta.expired) {
        showError('停', '托管服务已到期', '商家订阅已暂停，请联系商家续费更新后再访问。');
        return;
      }
      if (!meta.hasCatalog) {
        showError('空', '货盘尚未同步', '请商家通过 Skill 一键发布货盘数据后再打开。');
        return;
      }
      if (meta.requiresPassword && !meta.unlockedAccess) {
        $('loadingView').classList.add('hidden');
        $('gateBadge').textContent = meta.sitePreview?.brandBadge || '梦';
        $('gateBrandName').textContent = meta.sitePreview?.brandName || '私密选货志';
        $('gateHint').textContent = meta.sitePreview?.accessHint || '请输入商家提供的查看口令';
        document.title = meta.sitePreview?.brandName || '口令验证';
        $('passwordView').classList.remove('hidden');
        return;
      }
      await loadCatalog();
    } catch {
      showError('断', '网络异常', '请检查网络后刷新重试。');
    }
  }

  async function loadCatalog() {
    const res = await fetch(`/api/shops/${SHOP_ID}/catalog`);
    const data = await res.json();
    if (!res.ok) {
      showError('锁', '无法加载货盘', data.message || '请稍后再试');
      return;
    }
    state.site = data.site;
    state.items = data.items || [];

    renderHeader(data);
    renderFeatured();
    renderFilterRails();
    applyFilterAndRender();
    updateCartDock();

    $('loadingView').classList.add('hidden');
    $('passwordView').classList.add('hidden');
    $('app').classList.remove('hidden');
  }

  function renderHeader(data) {
    const s = data.site;
    document.title = s.brandName || '选货志';
    $('brandBadge').textContent = s.brandBadge || '梦';
    $('brandName').textContent = s.brandName;
    $('brandSub').textContent = s.subtitle || 'ARCHIVE';
    $('heroEyebrow').textContent = s.eyebrow || '';
    $('heroHeadline').textContent = s.headline || '';
    $('updatedAtText').textContent = formatDate(data.updatedAt);
    $('heroCountNum').textContent = String(state.items.length);
    $('ruleLineText').textContent = s.ruleLine || '';
    $('noticeBodyText').textContent = s.pricingNotice || '';
    $('noticeFootText').textContent = s.pricingNoticeFoot || '';
    $('footerNote').textContent = s.footerNote || '';
    $('footerBrandName').textContent = s.brandName || '';
    $('watermarkText').classList.toggle('hidden', !s.watermark);
    $('vipLockBar').classList.toggle('hidden', !(s.hasVipPriceLock && !s.unlockedVip));
  }

  function renderFeatured() {
    const featured = state.items.filter((i) => i.tags?.includes('主推') || i.extraAttrs?.['是否本周主推'] === '是');
    const sec = $('featuredSection');
    if (featured.length === 0) {
      sec.classList.add('hidden');
      return;
    }
    sec.classList.remove('hidden');
    $('featuredTrack').innerHTML = featured
      .map((item, idx) => {
        const num = String(idx + 1).padStart(2, '0');
        const qty = state.cart[item.id] || 0;
        const btn =
          qty > 0
            ? `<div class="stepper-mini">
                 <button data-act="dec" data-id="${esc(item.id)}">−</button>
                 <span>${qty}</span>
                 <button data-act="inc" data-id="${esc(item.id)}">+</button>
               </div>`
            : `<button class="add-mini" data-act="add" data-id="${esc(item.id)}">+ 选入</button>`;
        return `
          <article class="feat-card">
            <div class="feat-photo" data-detail="${esc(item.id)}">
              <img src="${esc(item.imageUrl)}" alt="${esc(item.name)}" loading="lazy" />
              <span class="feat-num">NO.${num} · ${esc(item.category)}</span>
            </div>
            <div class="feat-meta">
              <span class="feat-ip">${esc(item.ip)}</span>
              <div class="feat-title" data-detail="${esc(item.id)}">${esc(item.name)}</div>
              <div class="feat-bottom">
                <span class="price-now ${item.priceLocked ? 'locked' : ''}">${item.priceLocked ? 'VIP 加密' : money(item.wholesalePrice)}</span>
                ${btn}
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderFilterRails() {
    const cats = [...new Set(state.items.map((i) => i.category).filter(Boolean))];
    const tailCount = state.items.filter((i) => i.isTailLot).length;
    const chips = [
      { key: 'ALL', label: `全部 ${state.items.length}` },
      ...cats.map((c) => ({ key: c, label: c })),
      ...(tailCount > 0 ? [{ key: '__TAIL__', label: `尾货整拿 ${tailCount}` }] : [])
    ];

    $('catRail').innerHTML = chips
      .map(
        (c) =>
          `<button class="cat-chip ${state.category === c.key ? 'active' : ''}" data-cat="${esc(c.key)}">${esc(c.label)}</button>`
      )
      .join('');

    const ips = [...new Set(state.items.map((i) => i.ip).filter(Boolean))];
    $('ipRail').innerHTML = [
      `<button class="ip-link ${state.ip === '' ? 'active' : ''}" data-ip="">全部系列</button>`,
      ...ips.map((ip) => `<button class="ip-link ${state.ip === ip ? 'active' : ''}" data-ip="${esc(ip)}">${esc(ip)}</button>`)
    ].join('');
  }

  function applyFilterAndRender() {
    const q = state.search.trim().toLowerCase();
    let list = state.items.filter((item) => {
      if (state.category === '__TAIL__' && !item.isTailLot) return false;
      if (state.category !== 'ALL' && state.category !== '__TAIL__' && item.category !== state.category) return false;
      if (state.ip && item.ip !== state.ip) return false;
      if (q) {
        const hay = `${item.name} ${item.ip} ${item.sku} ${item.category} ${item.spec} ${item.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sortBy === 'price_asc') {
      list = [...list].sort((a, b) => (a.wholesalePrice ?? 999999) - (b.wholesalePrice ?? 999999));
    } else {
      list = [...list].sort((a, b) => a.order - b.order);
    }

    state.filtered = list;
    $('filteredCountText').textContent = `/ ${list.length} ITEMS`;
    renderGrid();
  }

  function renderGrid() {
    const grid = $('productGrid');
    const slice = state.filtered.slice(0, state.visibleCount);
    if (slice.length === 0) {
      grid.innerHTML = '';
      $('emptyState').classList.remove('hidden');
      $('loadMoreWrap').classList.add('hidden');
      return;
    }
    $('emptyState').classList.add('hidden');

    grid.innerHTML = slice
      .map((item) => {
        const qty = state.cart[item.id] || 0;
        const selected = qty > 0;
        const priceHtml = item.priceLocked
          ? `<span class="price-now locked">VIP 加密</span>`
          : `<span class="price-now">${money(item.wholesalePrice)}</span>`;
        const refParts = [];
        if (item.marketPrice !== null) refParts.push(`<s>¥${Number(item.marketPrice).toFixed(0)}</s>`);
        if (item.discountLabel && !item.priceLocked) refParts.push(esc(item.discountLabel));
        const actionHtml = selected
          ? `<div class="stepper-mini">
               <button data-act="dec" data-id="${esc(item.id)}">−</button>
               <span>${qty}</span>
               <button data-act="inc" data-id="${esc(item.id)}">+</button>
             </div>`
          : `<button class="add-mini" data-act="add" data-id="${esc(item.id)}">${item.isTailLot ? `整拿${item.stock}` : `+ 选${item.minOrder}`}</button>`;

        return `
          <article class="item-card ${selected ? 'selected' : ''}">
            <div class="item-frame" data-detail="${esc(item.id)}">
              <img src="${esc(item.imageUrl)}" alt="${esc(item.name)}" loading="lazy" />
              ${item.isTailLot ? '<span class="tail-stamp">尾货整拿</span>' : ''}
            </div>
            <div class="item-info">
              <div class="item-meta-line">
                <span>${esc(item.ip)}</span>
                <span class="item-sku">${esc(item.sku)}</span>
              </div>
              <h3 class="item-name" data-detail="${esc(item.id)}">${esc(item.name)}</h3>
              <div class="item-foot">
                <div class="price-stack">
                  ${priceHtml}
                  <span class="price-ref">${refParts.join(' ')} · 存${item.stock}</span>
                </div>
                ${actionHtml}
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    if (state.filtered.length > slice.length) {
      $('loadMoreBtn').textContent = `展开更多（已看 ${slice.length} / ${state.filtered.length}）`;
      $('loadMoreWrap').classList.remove('hidden');
    } else {
      $('loadMoreWrap').classList.add('hidden');
    }
  }

  function mutateCart(itemId, action) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const cur = state.cart[itemId] || 0;
    const minQ = item.isTailLot ? Math.max(1, item.stock) : Math.max(1, item.minOrder || 1);
    const step = item.isTailLot ? minQ : Math.max(1, item.step || 1);

    if (action === 'add') {
      state.cart[itemId] = Math.min(item.stock || minQ, minQ);
      toast(`已加入：${item.name.slice(0, 14)}`);
    } else if (action === 'inc') {
      const nxt = cur + step;
      if (item.stock > 0 && nxt > item.stock) {
        state.cart[itemId] = item.stock;
        toast(`已达现货上限 (${item.stock} 件)`);
      } else {
        state.cart[itemId] = nxt;
      }
    } else if (action === 'dec') {
      const nxt = cur - step;
      if (nxt < minQ) delete state.cart[itemId];
      else state.cart[itemId] = nxt;
    }
    saveCart();
    renderFeatured();
    renderGrid();
    updateCartDock();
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

  function updateCartDock() {
    const st = cartStats();
    $('headerBagNum').textContent = String(st.skus);
    $('dockSkuBadge').textContent = String(st.skus);
    $('dockQty').textContent = String(st.qty);
    $('dockSubtotal').textContent = `¥${st.total.toFixed(2)}`;
  }

  function openDetail(itemId) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const qty = state.cart[item.id] || 0;
    const extras = Object.entries(item.extraAttrs || {}).filter(([k, v]) => v && k !== '是否本周主推');
    const rows = [
      ['款号', item.sku],
      ['所属系列', item.ip],
      ['商品品类', item.category],
      ['规格 / 端盒', item.spec || '—'],
      ['在库数量', `${item.stock} 件`],
      ['起拿规则', item.isTailLot ? `尾货整拿 (${item.stock} 件)` : `${item.minOrder} 件起拿`],
      ...extras,
      ...(item.note ? [['买手备注', item.note]] : [])
    ];

    $('detailBody').innerHTML = `
      <img class="detail-photo" src="${esc(item.imageUrl)}" alt="${esc(item.name)}" />
      <div class="detail-meta">${esc(item.ip)} · ${esc(item.sku)}</div>
      <h3 class="detail-name">${esc(item.name)}</h3>
      <div class="detail-price-row">
        <span class="price-now ${item.priceLocked ? 'locked' : ''}" style="font-size:22px;">${item.priceLocked ? 'VIP 代理口令可见' : money(item.wholesalePrice)}</span>
        ${item.marketPrice !== null ? `<span class="price-ref"><s>市场零售 ¥${Number(item.marketPrice).toFixed(0)}</s> ${esc(item.discountLabel || '')}</span>` : ''}
      </div>
      <div class="spec-table">
        ${rows.map(([k, v]) => `<div class="spec-row"><span class="spec-k">${esc(k)}</span><span class="spec-v">${esc(v)}</span></div>`).join('')}
      </div>
      <button id="detailAddBtn" class="ink-btn full">
        ${qty > 0 ? `已选 ${qty} 件（再加 ${item.isTailLot ? 0 : item.step} 件）` : item.isTailLot ? `整拿 ${item.stock} 件加入要货单` : `选入 ${item.minOrder} 件加入要货单`}
      </button>
    `;

    $('detailAddBtn').onclick = () => {
      mutateCart(item.id, qty > 0 ? 'inc' : 'add');
      openDetail(item.id);
    };
    $('detailModal').classList.remove('hidden');
  }

  function openCart() {
    const st = cartStats();
    $('drawerTotal').textContent = `¥${st.total.toFixed(2)}`;
    const listEl = $('cartItemsList');
    if (st.entries.length === 0) {
      listEl.innerHTML = '<div class="empty-box">要货单还是空的，先挑选几款心仪的盲盒吧。</div>';
    } else {
      listEl.innerHTML = st.entries
        .map(
          ({ item, qty, line }) => `
        <div class="receipt-item">
          <img src="${esc(item.imageUrl)}" alt="" />
          <div class="receipt-item-body">
            <div class="receipt-item-name">${esc(item.name)}</div>
            <div class="receipt-item-sub">${esc(item.sku)} · ${item.priceLocked ? 'VIP价' : money(item.wholesalePrice)} × ${qty}${line !== null ? ` = ¥${line.toFixed(2)}` : ''}</div>
          </div>
          <div class="stepper-mini">
            <button data-drawer-act="dec" data-id="${esc(item.id)}">−</button>
            <span>${qty}</span>
            <button data-drawer-act="inc" data-id="${esc(item.id)}">+</button>
          </div>
        </div>
      `
        )
        .join('');
    }

    const s = state.site;
    let actHtml = `<button id="copyOrderBtn" class="ink-btn full" ${st.entries.length === 0 ? 'disabled' : ''}>一键复制要货单 · 发微信核价</button>`;
    if (s.paymentMode === 'external-link' && s.paymentUrl) {
      actHtml += `<a class="ink-btn outline full" href="${esc(s.paymentUrl)}" target="_blank" rel="noopener">前往店铺直接下单支付 ↗</a>`;
    }
    if (s.wechatId) {
      actHtml += `
        <div class="wechat-strip">
          <span>核价微信：<strong>${esc(s.wechatId)}</strong></span>
          <button id="copyWxBtn" class="text-btn">复制微信号</button>
        </div>`;
    }
    $('paymentActionBox').innerHTML = actHtml;

    const copyBtn = $('copyOrderBtn');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        if (!st.entries.length) return;
        const text = [
          `【${s.brandName} · 要货单】`,
          `共 ${st.skus} 款 / ${st.qty} 件 | 参考小计 ¥${st.total.toFixed(2)}`,
          '--------------------------------',
          ...st.entries.map(({ item, qty, line }, i) => `${i + 1}. [${item.sku}] ${item.name} × ${qty}件（${item.priceLocked ? 'VIP待核' : money(item.wholesalePrice)}${line !== null ? ` = ¥${line.toFixed(2)}` : ''}）`),
          '--------------------------------',
          `选货志链接：${window.location.href}`
        ].join('\n');
        try {
          await navigator.clipboard.writeText(text);
          toast('要货单已复制，直接去微信粘贴核价');
        } catch {
          prompt('请复制以下要货单：', text);
        }
      };
    }

    const wxBtn = $('copyWxBtn');
    if (wxBtn) {
      wxBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(s.wechatId);
          toast(`已复制微信号：${s.wechatId}`);
        } catch {
          toast(`微信号：${s.wechatId}`);
        }
      };
    }
    $('cartModal').classList.remove('hidden');
  }

  function bindEvents() {
    $('toggleSearchBtn').onclick = () => {
      const d = $('searchDrawer');
      d.classList.toggle('hidden');
      if (!d.classList.contains('hidden')) $('searchInput').focus();
    };
    $('closeSearchBtn').onclick = () => $('searchDrawer').classList.add('hidden');

    $('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      $('clearSearchBtn').classList.toggle('hidden', !state.search);
      state.visibleCount = 40;
      applyFilterAndRender();
    });
    $('clearSearchBtn').onclick = () => {
      state.search = '';
      $('searchInput').value = '';
      $('clearSearchBtn').classList.add('hidden');
      applyFilterAndRender();
    };

    $('catRail').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      state.category = btn.dataset.cat;
      state.visibleCount = 40;
      renderFilterRails();
      applyFilterAndRender();
    });

    $('ipRail').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ip]');
      if (!btn) return;
      state.ip = btn.dataset.ip;
      state.visibleCount = 40;
      renderFilterRails();
      applyFilterAndRender();
    });

    $('sortToggleBtn').onclick = () => {
      state.sortBy = state.sortBy === 'order' ? 'price_asc' : 'order';
      $('sortToggleBtn').textContent = state.sortBy === 'order' ? '表内默认顺序 ↕' : '拿货价从低到高 ↑';
      applyFilterAndRender();
    };

    $('loadMoreBtn').onclick = () => {
      state.visibleCount += 40;
      renderGrid();
    };

    const handleCardClick = (e) => {
      const act = e.target.closest('[data-act]');
      if (act) {
        e.stopPropagation();
        mutateCart(act.dataset.id, act.dataset.act);
        return;
      }
      const det = e.target.closest('[data-detail]');
      if (det) openDetail(det.dataset.detail);
    };

    $('productGrid').addEventListener('click', handleCardClick);
    $('featuredTrack').addEventListener('click', handleCardClick);

    $('cartItemsList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-drawer-act]');
      if (btn) {
        mutateCart(btn.dataset.id, btn.dataset.drawerAct);
        openCart();
      }
    });

    $('headerCartBtn').onclick = openCart;
    $('openCartBtn').onclick = openCart;
    $('dockTrigger').onclick = openCart;

    $('clearCartBtn').onclick = () => {
      state.cart = {};
      saveCart();
      renderFeatured();
      renderGrid();
      updateCartDock();
      openCart();
      toast('已清空要货单');
    };

    $('shareBtn').onclick = () => {
      $('shareUrlInput').value = window.location.href;
      $('shareModal').classList.remove('hidden');
    };
    $('copyShareUrlBtn').onclick = async () => {
      try {
        await navigator.clipboard.writeText($('shareUrlInput').value);
        toast('选货志链接已复制');
      } catch {
        $('shareUrlInput').select();
        document.execCommand('copy');
        toast('已复制链接');
      }
    };

    // Access password unlock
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
        $('accessErrorMsg').textContent = d.message || '口令不正确';
        $('accessErrorMsg').classList.remove('hidden');
        return;
      }
      await loadCatalog();
    };

    // VIP unlock
    $('openVipModalBtn').onclick = () => {
      $('vipErrorMsg').classList.add('hidden');
      $('vipPasswordInput').value = '';
      $('vipModal').classList.remove('hidden');
    };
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
        $('vipErrorMsg').textContent = d.message || '代理口令不正确';
        $('vipErrorMsg').classList.remove('hidden');
        return;
      }
      $('vipModal').classList.add('hidden');
      toast('VIP 拿货底价已解锁');
      await loadCatalog();
    };

    document.querySelectorAll('[data-close]').forEach((b) => {
      b.onclick = () => $(b.dataset.close).classList.add('hidden');
    });
    document.querySelectorAll('.sheet-backdrop').forEach((bd) => {
      bd.onclick = (e) => {
        if (e.target === bd) bd.classList.add('hidden');
      };
    });
  }

  init();
})();
