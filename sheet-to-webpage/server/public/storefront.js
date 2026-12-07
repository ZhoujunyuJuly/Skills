(function () {
  'use strict';

  const pathMatch = window.location.pathname.match(/^\/s\/([a-zA-Z0-9_-]+)/);
  const SHOP_ID = pathMatch ? pathMatch[1] : 'xingmeng';
  const CART_KEY = `catalog_hub_cart_${SHOP_ID}`;

  const state = {
    meta: null,
    site: null,
    items: [],
    filtered: [],
    visibleCount: 40,
    filterTab: 'all', // 'all' | 'tail'
    search: '',
    ip: '',
    category: '',
    sortBy: 'order', // 'order' | 'price_asc'
    cart: {}, // { [itemId]: qty }
    currentTheme: 'classic-wholesale'
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return '核价';
    return `¥${Number(v).toFixed(2).replace(/\.00$/, '')}`;
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function loadCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
      if (saved && typeof saved === 'object') state.cart = saved;
    } catch {
      state.cart = {};
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    } catch {}
  }

  function applyTheme(themeId) {
    const valid = ['classic-wholesale', 'gallery-blindbox'].includes(themeId) ? themeId : 'classic-wholesale';
    state.currentTheme = valid;
    document.body.setAttribute('data-theme', valid);
    const btn = $('themeSwitchBtn');
    if (btn) {
      btn.textContent = valid === 'classic-wholesale' ? '潮玩画册风' : '日谷批发风';
    }
  }

  function showError(icon, title, desc) {
    $('loadingView').classList.add('hidden');
    $('passwordView').classList.add('hidden');
    $('app').classList.add('hidden');
    $('errorIcon').textContent = icon;
    $('errorTitle').textContent = title;
    $('errorDesc').textContent = desc;
    $('errorView').classList.remove('hidden');
  }

  async function init() {
    loadCart();
    bindStaticEvents();

    try {
      const res = await fetch(`/api/shops/${SHOP_ID}/meta`);
      const meta = await res.json();
      if (!res.ok) {
        showError('🔍', '未找到该选货册', meta.message || '请确认商家发给你的链接是否正确。');
        return;
      }
      state.meta = meta;
      const urlTheme = new URLSearchParams(window.location.search).get('theme');
      applyTheme(urlTheme || meta.templateId);

      if (meta.expired) {
        showError('⏳', '该选货册托管服务已暂停', '商家订阅已到期或已下架本货盘，请联系商家更新后再访问。');
        return;
      }

      if (!meta.hasCatalog) {
        showError('📦', '商家尚未上传货盘表', '请商家通过 Skill 一键同步货盘数据后再打开本链接。');
        return;
      }

      if (meta.requiresPassword && !meta.unlockedAccess) {
        $('loadingView').classList.add('hidden');
        $('gateBadge').textContent = meta.sitePreview?.brandBadge || '选';
        $('gateBrandName').textContent = meta.sitePreview?.brandName || '专属选货册';
        $('gateHint').textContent = meta.sitePreview?.accessHint || '请输入商家提供的查看口令';
        document.title = meta.sitePreview?.brandName || '口令验证';
        $('passwordView').classList.remove('hidden');
        return;
      }

      await loadCatalog();
    } catch (err) {
      showError('⚠️', '网络加载失败', '请检查网络连接后下拉刷新重试。');
    }
  }

  async function loadCatalog() {
    const res = await fetch(`/api/shops/${SHOP_ID}/catalog`);
    const data = await res.json();
    if (!res.ok) {
      showError('🔒', '无法读取货盘数据', data.message || '请稍后再试');
      return;
    }

    state.site = data.site;
    state.items = data.items || [];

    const urlTheme = new URLSearchParams(window.location.search).get('theme');
    applyTheme(urlTheme || data.site.templateId);

    renderHeaderAndHero(data);
    populateFilters();
    applyFiltersAndRender();
    updateCartSummary();

    $('loadingView').classList.add('hidden');
    $('passwordView').classList.add('hidden');
    $('app').classList.remove('hidden');
  }

  function renderHeaderAndHero(data) {
    const s = data.site;
    document.title = s.brandName || '选货册';
    $('brandBadge').textContent = s.brandBadge || '选';
    $('brandName').textContent = s.brandName;
    $('brandSub').textContent = s.subtitle || '';
    $('heroEyebrow').textContent = s.eyebrow || '';
    $('heroHeadline').textContent = s.headline || '';
    $('heroRuleLine').textContent = s.ruleLine || '';
    $('noticeTitle').textContent = s.pricingNoticeTitle || '价格说明';
    $('noticeBody').textContent = s.pricingNotice || '';
    $('noticeFoot').textContent = s.pricingNoticeFoot || '';
    $('footerNote').textContent = s.footerNote || '';
    $('footerBrandName').textContent = s.brandName || '';
    $('updatedAtText').textContent = `库存更新：${formatDateTime(data.updatedAt)}`;

    if (s.watermark) {
      $('watermarkText').classList.remove('hidden');
    } else {
      $('watermarkText').classList.add('hidden');
    }

    if (s.hasVipPriceLock && !s.unlockedVip) {
      $('vipLockBar').classList.remove('hidden');
    } else {
      $('vipLockBar').classList.add('hidden');
    }
  }

  function populateFilters() {
    const ips = [...new Set(state.items.map((i) => i.ip).filter(Boolean))];
    const cats = [...new Set(state.items.map((i) => i.category).filter(Boolean))];
    const tailCount = state.items.filter((i) => i.isTailLot).length;

    $('ipSelect').innerHTML =
      `<option value="">全部 IP (${ips.length})</option>` +
      ips.map((ip) => `<option value="${escapeHtml(ip)}">${escapeHtml(ip)}</option>`).join('');

    $('catSelect').innerHTML =
      `<option value="">全部品类 (${cats.length})</option>` +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

    $('tailCount').textContent = String(tailCount);
  }

  function applyFiltersAndRender() {
    const q = state.search.trim().toLowerCase();
    let list = state.items.filter((item) => {
      if (state.filterTab === 'tail' && !item.isTailLot) return false;
      if (state.ip && item.ip !== state.ip) return false;
      if (state.category && item.category !== state.category) return false;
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
    $('totalCountText').textContent = `${list.length.toLocaleString()} 款可选`;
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
        const isSelected = qty > 0;
        const priceHtml = item.priceLocked
          ? `<span class="price-main"><small>VIP</small> 加密</span>`
          : item.wholesalePrice !== null
          ? `<span class="price-main"><small>¥</small>${Number(item.wholesalePrice).toFixed(2).replace(/\.00$/, '')}</span>`
          : `<span class="price-main"><small>微信核价</small></span>`;

        const marketHtml =
          item.marketPrice !== null ? `<span class="price-market">市价 ¥${Number(item.marketPrice).toFixed(0)}</span>` : '';

        const actionBtnLabel = item.isTailLot
          ? `＋ 整拿 ${item.stock} 件`
          : `＋ 选入 ${item.minOrder} 件`;

        const actionHtml = isSelected
          ? `<div class="stepper">
               <button data-act="dec" data-id="${escapeHtml(item.id)}">−</button>
               <span>已选 ${qty} 件</span>
               <button data-act="inc" data-id="${escapeHtml(item.id)}">＋</button>
             </div>`
          : `<button class="add-btn" data-act="add" data-id="${escapeHtml(item.id)}">${actionBtnLabel}</button>`;

        return `
          <article class="product-card ${isSelected ? 'selected' : ''}">
            <div class="card-media" data-detail="${escapeHtml(item.id)}">
              <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.name)}" loading="lazy" />
              <span class="card-badge-tl">${escapeHtml(item.category)}</span>
              ${item.isTailLot ? '<span class="card-badge-tr">尾货整拿</span>' : ''}
            </div>
            <div class="card-body">
              <div class="card-ip-row">
                <span class="ip-tag">${escapeHtml(item.ip)}</span>
                <span class="sku-code">${escapeHtml(item.sku)}</span>
              </div>
              <h3 class="card-title" data-detail="${escapeHtml(item.id)}">${escapeHtml(item.name)}</h3>
              <div class="card-spec">${escapeHtml(item.spec || item.note || '')}</div>
              <div class="card-price-row">
                ${priceHtml}
                ${marketHtml}
              </div>
              <div class="card-stock-row">
                <span>库存 ${item.stock} 件</span>
                <span class="discount-chip">${escapeHtml(item.discountLabel || '')}</span>
              </div>
              <div class="card-action">${actionHtml}</div>
            </div>
          </article>
        `;
      })
      .join('');

    if (state.filtered.length > slice.length) {
      $('loadMoreBtn').textContent = `再看 40 款（已展示 ${slice.length} / ${state.filtered.length}）`;
      $('loadMoreWrap').classList.remove('hidden');
    } else {
      $('loadMoreWrap').classList.add('hidden');
    }
  }

  function mutateCart(itemId, action) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const current = state.cart[itemId] || 0;
    const minQty = item.isTailLot ? Math.max(1, item.stock) : Math.max(1, item.minOrder || 1);
    const step = item.isTailLot ? minQty : Math.max(1, item.step || 1);

    if (action === 'add') {
      state.cart[itemId] = Math.min(item.stock || minQty, minQty);
      showToast(`已加入要货单：${item.name.slice(0, 14)}…`);
    } else if (action === 'inc') {
      const next = current + step;
      if (item.stock > 0 && next > item.stock) {
        state.cart[itemId] = item.stock;
        showToast(`已达当前现货最大库存 (${item.stock} 件)`);
      } else {
        state.cart[itemId] = next;
      }
    } else if (action === 'dec') {
      const next = current - step;
      if (next < minQty) {
        delete state.cart[itemId];
      } else {
        state.cart[itemId] = next;
      }
    }
    saveCart();
    renderGrid();
    updateCartSummary();
  }

  function computeCartStats() {
    let skuCount = 0;
    let totalQty = 0;
    let totalMoney = 0;
    const entries = [];

    for (const [id, qty] of Object.entries(state.cart)) {
      if (qty <= 0) continue;
      const item = state.items.find((i) => i.id === id);
      if (!item) continue;
      skuCount += 1;
      totalQty += qty;
      const lineTotal = item.wholesalePrice !== null ? Number(item.wholesalePrice) * qty : null;
      if (lineTotal !== null) totalMoney += lineTotal;
      entries.push({ item, qty, lineTotal });
    }
    return { skuCount, totalQty, totalMoney, entries };
  }

  function updateCartSummary() {
    const { skuCount, totalQty, totalMoney } = computeCartStats();
    $('cartSkuCount').textContent = String(skuCount);
    $('cartQtyCount').textContent = String(totalQty);
    $('cartSubtotal').textContent = `¥${totalMoney.toFixed(2)}`;
  }

  function openDetailModal(itemId) {
    const item = state.items.find((i) => i.id === itemId);
    if (!item) return;
    const qty = state.cart[item.id] || 0;
    const extraEntries = Object.entries(item.extraAttrs || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined);
    const attrs = [
      ['货号', item.sku],
      ['IP 系列', item.ip],
      ['品类', item.category],
      ['规格参数', item.spec || '—'],
      ['现货库存', `${item.stock} 件`],
      ['起拿规则', item.isTailLot ? `尾货整拿 (${item.stock} 件)` : `${item.minOrder} 件起拿`],
      ...extraEntries,
      ...(item.note ? [['商家备注', item.note]] : [])
    ];

    $('detailBody').innerHTML = `
      <img class="detail-img" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.name)}" />
      <h3 class="detail-title">${escapeHtml(item.name)}</h3>
      <div class="card-price-row" style="margin-bottom:8px;">
        <span class="price-main">${item.priceLocked ? 'VIP 加密底价' : formatMoney(item.wholesalePrice)}</span>
        ${item.marketPrice !== null ? `<span class="price-market">市场参考价 ¥${Number(item.marketPrice).toFixed(0)}</span>` : ''}
      </div>
      <div class="detail-attrs">
        ${attrs.map(([k, v]) => `<div class="attr-row"><span class="attr-key">${escapeHtml(k)}</span><span class="attr-val">${escapeHtml(v)}</span></div>`).join('')}
      </div>
      <button class="btn-primary full" id="detailAddBtn">
        ${qty > 0 ? `已选 ${qty} 件（再加 ${item.isTailLot ? 0 : item.step} 件）` : item.isTailLot ? `整拿 ${item.stock} 件加入要货单` : `选入 ${item.minOrder} 件加入要货单`}
      </button>
    `;

    $('detailAddBtn').onclick = () => {
      mutateCart(item.id, qty > 0 ? 'inc' : 'add');
      openDetailModal(item.id);
    };
    $('detailModal').classList.remove('hidden');
  }

  function buildOrderText(stats) {
    const lines = [
      `【${state.site.brandName} · 要货单】`,
      `共 ${stats.skuCount} 款 / ${stats.totalQty} 件 | 参考小计：¥${stats.totalMoney.toFixed(2)}`,
      '--------------------'
    ];
    stats.entries.forEach(({ item, qty, lineTotal }, idx) => {
      const pText = item.priceLocked ? 'VIP价待核' : formatMoney(item.wholesalePrice);
      const sub = lineTotal !== null ? ` = ¥${lineTotal.toFixed(2)}` : '';
      lines.push(`${idx + 1}. [${item.sku}] ${item.name} × ${qty}件（${pText}${sub}）`);
    });
    lines.push('--------------------');
    lines.push(`来源链接：${window.location.href}`);
    return lines.join('\n');
  }

  function openCartModal() {
    const stats = computeCartStats();
    const listEl = $('cartItemsList');
    $('drawerTotal').textContent = `¥${stats.totalMoney.toFixed(2)}`;

    if (stats.entries.length === 0) {
      listEl.innerHTML = '<div class="empty-state">要货单还是空的，先去挑几款心仪的盲盒/谷子吧！</div>';
    } else {
      listEl.innerHTML = stats.entries
        .map(
          ({ item, qty, lineTotal }) => `
        <div class="cart-row">
          <img src="${escapeHtml(item.imageUrl)}" alt="" />
          <div class="cart-row-info">
            <div class="cart-row-name">${escapeHtml(item.name)}</div>
            <div class="cart-row-sub">${escapeHtml(item.sku)} · ${item.priceLocked ? 'VIP价' : formatMoney(item.wholesalePrice)}/件 ${lineTotal !== null ? `· 小计 ¥${lineTotal.toFixed(2)}` : ''}</div>
          </div>
          <div class="stepper" style="width:104px;flex-shrink:0;">
            <button data-drawer-act="dec" data-id="${escapeHtml(item.id)}">−</button>
            <span>${qty}</span>
            <button data-drawer-act="inc" data-id="${escapeHtml(item.id)}">＋</button>
          </div>
        </div>
      `
        )
        .join('');
    }

    // Build configurable conversion/payment path
    const s = state.site;
    const payBox = $('paymentActionBox');
    let html = `<button id="copyOrderBtn" class="btn-primary full" ${stats.entries.length === 0 ? 'disabled' : ''}>一键复制要货单（发微信核价）</button>`;

    if (s.paymentMode === 'external-link' && s.paymentUrl) {
      html += `<a class="btn-outline full" href="${escapeHtml(s.paymentUrl)}" target="_blank" rel="noopener">前往商家店铺直接下单支付 ↗</a>`;
    }

    if (s.wechatId) {
      html += `
        <div class="wechat-box">
          <span>客服微信：<strong>${escapeHtml(s.wechatId)}</strong></span>
          <button id="copyWechatBtn" class="btn-outline small">复制微信号</button>
        </div>`;
    }
    payBox.innerHTML = html;

    const copyBtn = $('copyOrderBtn');
    if (copyBtn) {
      copyBtn.onclick = async () => {
        if (stats.entries.length === 0) return;
        const text = buildOrderText(stats);
        try {
          await navigator.clipboard.writeText(text);
          showToast('要货单已复制！快去微信粘贴给商家核价吧');
        } catch {
          prompt('请手动复制以下要货单内容：', text);
        }
      };
    }

    const wxBtn = $('copyWechatBtn');
    if (wxBtn) {
      wxBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(s.wechatId);
          showToast(`已复制微信号：${s.wechatId}`);
        } catch {
          showToast(`微信号：${s.wechatId}`);
        }
      };
    }

    $('cartModal').classList.remove('hidden');
  }

  function bindStaticEvents() {
    // Password Gate Unlock
    $('accessUnlockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pwd = $('accessPasswordInput').value.trim();
      const errEl = $('accessErrorMsg');
      errEl.classList.add('hidden');
      const res = await fetch(`/api/shops/${SHOP_ID}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'access', password: pwd })
      });
      const data = await res.json();
      if (!res.ok) {
        errEl.textContent = data.message || '口令错误';
        errEl.classList.remove('hidden');
        return;
      }
      await loadCatalog();
    });

    // VIP Unlock
    $('openVipModalBtn').addEventListener('click', () => {
      $('vipErrorMsg').classList.add('hidden');
      $('vipPasswordInput').value = '';
      $('vipModal').classList.remove('hidden');
    });

    $('vipUnlockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pwd = $('vipPasswordInput').value.trim();
      const errEl = $('vipErrorMsg');
      errEl.classList.add('hidden');
      const res = await fetch(`/api/shops/${SHOP_ID}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'vip', password: pwd })
      });
      const data = await res.json();
      if (!res.ok) {
        errEl.textContent = data.message || '代理口令不正确';
        errEl.classList.remove('hidden');
        return;
      }
      $('vipModal').classList.add('hidden');
      showToast('VIP 拿货底价已解锁！');
      await loadCatalog();
    });

    // Theme preview switcher
    $('themeSwitchBtn').addEventListener('click', () => {
      const next = state.currentTheme === 'classic-wholesale' ? 'gallery-blindbox' : 'classic-wholesale';
      applyTheme(next);
      showToast(next === 'gallery-blindbox' ? '已切换预览：潮玩盲盒画册风' : '已切换预览：日谷批发选货风');
    });

    // Search & Filters
    $('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      $('clearSearchBtn').classList.toggle('hidden', !state.search);
      state.visibleCount = 40;
      applyFiltersAndRender();
    });

    $('clearSearchBtn').addEventListener('click', () => {
      state.search = '';
      $('searchInput').value = '';
      $('clearSearchBtn').classList.add('hidden');
      applyFiltersAndRender();
    });

    $('ipSelect').addEventListener('change', (e) => {
      state.ip = e.target.value;
      state.visibleCount = 40;
      applyFiltersAndRender();
    });

    $('catSelect').addEventListener('change', (e) => {
      state.category = e.target.value;
      state.visibleCount = 40;
      applyFiltersAndRender();
    });

    document.querySelectorAll('.tab-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.filterTab = btn.dataset.filter;
        state.visibleCount = 40;
        applyFiltersAndRender();
      });
    });

    $('sortToggleBtn').addEventListener('click', () => {
      state.sortBy = state.sortBy === 'order' ? 'price_asc' : 'order';
      $('sortToggleBtn').textContent = state.sortBy === 'order' ? '按表内顺序展示' : '按拿货价从低到高';
      applyFiltersAndRender();
    });

    $('loadMoreBtn').addEventListener('click', () => {
      state.visibleCount += 40;
      renderGrid();
    });

    // Grid delegation
    $('productGrid').addEventListener('click', (e) => {
      const actBtn = e.target.closest('[data-act]');
      if (actBtn) {
        mutateCart(actBtn.dataset.id, actBtn.dataset.act);
        return;
      }
      const det = e.target.closest('[data-detail]');
      if (det) {
        openDetailModal(det.dataset.detail);
      }
    });

    // Drawer delegation
    $('cartItemsList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-drawer-act]');
      if (btn) {
        mutateCart(btn.dataset.id, btn.dataset.drawerAct);
        openCartModal();
      }
    });

    $('openCartBtn').addEventListener('click', openCartModal);
    $('cartSummaryTrigger').addEventListener('click', openCartModal);

    $('clearCartBtn').addEventListener('click', () => {
      state.cart = {};
      saveCart();
      renderGrid();
      updateCartSummary();
      openCartModal();
      showToast('要货单已清空');
    });

    // Share modal
    $('shareBtn').addEventListener('click', () => {
      $('shareUrlInput').value = window.location.href;
      $('shareModal').classList.remove('hidden');
    });

    $('copyShareUrlBtn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('shareUrlInput').value);
        showToast('选货册链接已复制！');
      } catch {
        $('shareUrlInput').select();
        document.execCommand('copy');
        showToast('链接已复制');
      }
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => $(btn.dataset.close).classList.add('hidden'));
    });

    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.add('hidden');
      });
    });
  }

  init();
})();
