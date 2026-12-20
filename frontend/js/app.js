/* =========================================================================
 * app.js — State, rendering UI, filter, form, dan aksi workflow
 * Semua panggilan data lewat objek global API (js/api.js).
 * ========================================================================= */
(function () {
  'use strict';

  const C = API.config;
  const DS = C.donationStatus;
  const ES = C.expenseStatus;

  /* ============================== Utilities ============================== */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const nf = new Intl.NumberFormat('id-ID');
  const rupiah = (n) => 'Rp ' + nf.format(Math.round(Number(n) || 0));
  const parseDigits = (v) => Number(String(v || '').replace(/\D/g, '')) || 0;

  const dtf = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const rtf = new Intl.RelativeTimeFormat('id', { numeric: 'auto' });

  function formatDate(value) {
    if (!value) return '';
    const d = new Date(value);
    if (isNaN(d)) return String(value);
    const diffSec = (d.getTime() - Date.now()) / 1000;
    const abs = Math.abs(diffSec);
    if (abs < 60) return 'baru saja';
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
    if (abs < 7 * 86400) return rtf.format(Math.round(diffSec / 86400), 'day');
    return dtf.format(d);
  }

  function escapeHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  const categoryInfo = (value) =>
    C.categories.find((c) => c.value === value) || { value, label: value || 'Lainnya', icon: '🤝' };

  const TONES = {
    [DS.verified]: 'success', [ES.distributed]: 'success',
    [DS.pending]: 'warning', [ES.submitted]: 'warning',
    [DS.rejected]: 'danger', [ES.cancelled]: 'danger',
  };
  const statusBadge = (s) => `<span class="badge badge-${TONES[s] || 'neutral'}">${escapeHtml(s || '-')}</span>`;

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function colorIndex(str) {
    let h = 0;
    for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h % 6;
  }

  const shortId = (id) => (String(id).length > 12 ? String(id).slice(0, 12) : String(id));

  /* ============================== Toast ============================== */
  const TOAST_ICONS = { success: '✓', error: '!', info: 'i' };
  function toast(message, type = 'success', title) {
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = `
      <span class="toast-icon">${TOAST_ICONS[type] || 'i'}</span>
      <div class="toast-body">
        ${title ? `<strong>${escapeHtml(title)}</strong>` : ''}
        <p>${escapeHtml(message)}</p>
      </div>
      <button class="toast-close" aria-label="Tutup">✕</button>`;
    const remove = () => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 250);
    };
    el.querySelector('.toast-close').addEventListener('click', remove);
    $('#toastStack').appendChild(el);
    setTimeout(remove, type === 'error' ? 6500 : 4200);
  }

  /* ============================== State ============================== */
  const state = {
    tab: 'donations',
    filters: {
      donations: { category: '', status: '', search: '' },
      expenses: { category: '', status: '', search: '' },
    },
    data: { donations: [], expenses: [] },
    loaded: { donations: false, expenses: false },
    seq: { donations: 0, expenses: 0 },
    summary: null,
    lbHistory: [],
  };

  /* ============================== Load Balancer badge ============================== */
  window.addEventListener('api:container', (e) => {
    const id = e.detail.id;
    const el = $('#serverId');
    el.textContent = shortId(id);
    el.title = id;
    const pill = $('#serverPill');
    pill.classList.remove('flash');
    void pill.offsetWidth; // restart animasi
    pill.classList.add('flash');

    state.lbHistory.unshift(id);
    state.lbHistory = state.lbHistory.slice(0, 6);
    $('#lbHistory').innerHTML = state.lbHistory
      .map((x, i) => `<code class="${i === 0 ? 'latest' : ''}" title="${escapeHtml(x)}">${escapeHtml(shortId(x))}</code>`)
      .join('');
  });

  async function testLoadBalancer(btn) {
    btn.disabled = true;
    btn.classList.add('spinning');
    const ids = [];
    try {
      for (let i = 0; i < 6; i++) {
        try {
          await API.getHealth();
        } catch (_) {
          await API.getSummary().catch(() => {});
        }
        if (API.lastContainerId) ids.push(shortId(API.lastContainerId));
      }
      if (ids.length) {
        const unique = new Set(ids).size;
        toast(
          `${ids.join(' → ')}\n${unique > 1 ? `${unique} container berbeda melayani request (Round Robin aktif).` : 'Semua request dilayani container yang sama.'}`,
          unique > 1 ? 'success' : 'info',
          'Uji Load Balancer'
        );
      } else {
        toast('Header X-Handled-By tidak ditemukan pada response.', 'error', 'Uji Load Balancer');
      }
      await refresh(state.tab);
    } finally {
      btn.disabled = false;
      btn.classList.remove('spinning');
    }
  }

  /* ============================== Summary ============================== */
  async function loadSummary() {
    try {
      const s = await API.getSummary();
      state.summary = s;
      renderSummary(s);
    } catch (err) {
      toast(err.message, 'error', 'Gagal memuat ringkasan kas');
    }
  }

  function renderSummary(s) {
    const pct = Math.max(0, Math.min(100, s.progress_percentage));
    $('#sumVerified').textContent = rupiah(s.total_donations_verified);
    $('#sumTarget').textContent = s.target_amount ? rupiah(s.target_amount) : '-';
    $('#sumPercent').textContent = `${Number(s.progress_percentage.toFixed(1)).toLocaleString('id-ID')}%`;
    $('#sumDonors').textContent = nf.format(s.donor_count);
    $('#sumPendingSmall').textContent = rupiah(s.total_donations_pending);
    $('#progressBar').style.width = pct + '%';
    $('#progressTrack').setAttribute('aria-valuenow', String(Math.round(pct)));

    $('#kpiVerified').textContent = rupiah(s.total_donations_verified);
    $('#kpiExpenses').textContent = rupiah(s.total_expenses_active);
    $('#kpiBalance').textContent = rupiah(s.available_balance);
    $('#kpiPending').textContent = rupiah(s.total_donations_pending);
    $('#bannerBalance').textContent = rupiah(s.available_balance);
    updateExpenseHint();
  }

  /* ============================== Lists ============================== */
  const LISTS = {
    donations: {
      el: '#listDonations',
      count: '#countDonations',
      fetch: (f) => API.listDonations(f),
      card: donationCard,
      empty: (f) => ({
        icon: '💝',
        title: f.search ? `Tidak ada donasi yang cocok dengan “${f.search}”` : 'Belum ada donasi di kategori ini',
        text: 'Jadilah Orang Baik pertama!',
        action: '<button class="btn btn-primary" type="button" data-open="donation">Donasi Sekarang</button>',
      }),
    },
    expenses: {
      el: '#listExpenses',
      count: '#countExpenses',
      fetch: (f) => API.listExpenses(f),
      card: expenseCard,
      empty: (f) => ({
        icon: '📦',
        title: f.search ? `Tidak ada pengeluaran yang cocok dengan “${f.search}”` : 'Belum ada pengeluaran di kategori ini',
        text: 'Catat penyaluran dana agar kas tetap transparan.',
        action: '<button class="btn btn-secondary" type="button" data-open="expense">+ Catat Pengeluaran</button>',
      }),
    },
  };

  async function loadList(kind, { quiet = false } = {}) {
    const cfg = LISTS[kind];
    const listEl = $(cfg.el);
    const seq = ++state.seq[kind];

    if (!quiet || !state.loaded[kind]) listEl.innerHTML = skeletonCards(3);
    else listEl.classList.add('is-loading');

    try {
      const items = await cfg.fetch(state.filters[kind]);
      if (seq !== state.seq[kind]) return; // abaikan respons lama
      state.data[kind] = items;
      state.loaded[kind] = true;
      renderList(kind);
    } catch (err) {
      if (seq !== state.seq[kind]) return;
      listEl.innerHTML = `
        <div class="empty error-state">
          <div class="empty-icon">⚠️</div>
          <h3>Gagal memuat data</h3>
          <p class="muted">${escapeHtml(err.message)}</p>
          <button class="btn btn-outline" type="button" data-retry="${kind}">Coba Lagi</button>
        </div>`;
    } finally {
      if (seq === state.seq[kind]) listEl.classList.remove('is-loading');
    }
  }

  function renderList(kind) {
    const cfg = LISTS[kind];
    const items = state.data[kind];
    $(cfg.count).textContent = items.length;
    if (!items.length) {
      const e = cfg.empty(state.filters[kind]);
      $(cfg.el).innerHTML = `
        <div class="empty">
          <div class="empty-icon">${e.icon}</div>
          <h3>${escapeHtml(e.title)}</h3>
          <p class="muted">${escapeHtml(e.text)}</p>
          ${e.action}
        </div>`;
      return;
    }
    $(cfg.el).innerHTML = items.map(cfg.card).join('');
  }

  function skeletonCards(n) {
    return Array.from({ length: n }, () => `
      <div class="card skeleton-card" aria-hidden="true">
        <div class="skeleton skeleton-avatar"></div>
        <div class="card-body">
          <div class="skeleton skeleton-line w-40"></div>
          <div class="skeleton skeleton-line w-25"></div>
          <div class="skeleton skeleton-line w-80"></div>
        </div>
      </div>`).join('');
  }

  function donationCard(d) {
    const cat = categoryInfo(d.category);
    const anon = d.is_anonymous;
    const id = escapeHtml(d.id);
    const meta = [!anon && d.nim ? escapeHtml(d.nim) : '', escapeHtml(formatDate(d.created_at))].filter(Boolean).join(' · ');
    const workflow = d.status === DS.pending
      ? `<button class="btn btn-sm btn-success" data-action="verify" data-id="${id}">✓ Verifikasi</button>
         <button class="btn btn-sm btn-danger-outline" data-action="reject" data-id="${id}">✕ Tolak</button>`
      : '';
    return `
      <article class="card don-card">
        <div class="avatar ${anon ? 'avatar-anon' : 'avatar-c' + colorIndex(d.display_name)}" aria-hidden="true">
          ${anon ? '♥' : escapeHtml(initials(d.display_name))}
        </div>
        <div class="card-body">
          <div class="card-head">
            <div class="card-title">
              <h3>${escapeHtml(d.display_name)}</h3>
              ${meta ? `<p class="meta">${meta}</p>` : ''}
            </div>
            <div class="amount">${rupiah(d.amount)}</div>
          </div>
          <div class="badges">
            <span class="badge badge-cat">${cat.icon} ${escapeHtml(cat.label)}</span>
            ${statusBadge(d.status)}
          </div>
          ${d.message ? `<blockquote class="prayer">${escapeHtml(d.message)}</blockquote>` : ''}
          <div class="card-actions">
            ${workflow}
            <span class="spacer"></span>
            <button class="btn btn-sm btn-ghost" data-action="edit-donation" data-id="${id}">Edit</button>
            <button class="btn btn-sm btn-ghost text-danger" data-action="delete-donation" data-id="${id}">Hapus</button>
          </div>
        </div>
      </article>`;
  }

  function expenseCard(e) {
    const cat = categoryInfo(e.category);
    const id = escapeHtml(e.id);
    const workflow = e.status === ES.submitted
      ? `<button class="btn btn-sm btn-success" data-action="distribute" data-id="${id}">✓ Tandai Disalurkan</button>
         <button class="btn btn-sm btn-danger-outline" data-action="cancel" data-id="${id}">✕ Batalkan</button>`
      : '';
    return `
      <article class="card exp-card ${e.status === ES.cancelled ? 'is-cancelled' : ''}">
        <div class="exp-icon" aria-hidden="true">${cat.icon}</div>
        <div class="card-body">
          <div class="card-head">
            <div class="card-title">
              <h3>${escapeHtml(e.title || '(Tanpa judul)')}</h3>
              <p class="meta">Penerima: <strong>${escapeHtml(e.recipient || '-')}</strong>${e.created_at ? ' · ' + escapeHtml(formatDate(e.created_at)) : ''}</p>
            </div>
            <div class="amount amount-out">− ${rupiah(e.amount)}</div>
          </div>
          <div class="badges">
            <span class="badge badge-cat">${cat.icon} ${escapeHtml(cat.label)}</span>
            ${statusBadge(e.status)}
          </div>
          ${e.notes ? `<p class="notes">${escapeHtml(e.notes)}</p>` : ''}
          <div class="card-actions">
            ${workflow}
            <span class="spacer"></span>
            <button class="btn btn-sm btn-ghost" data-action="edit-expense" data-id="${id}">Edit</button>
            <button class="btn btn-sm btn-ghost text-danger" data-action="delete-expense" data-id="${id}">Hapus</button>
          </div>
        </div>
      </article>`;
  }

  const findItem = (kind, id) => state.data[kind].find((x) => String(x.id) === String(id));

  async function refresh(kind) {
    await Promise.all([loadSummary(), loadList(kind, { quiet: true })]);
  }

  /* ============================== Card actions ============================== */
  async function withBusy(btn, fn) {
    const card = btn.closest('.card');
    const buttons = card ? $$('button', card) : [btn];
    buttons.forEach((b) => (b.disabled = true));
    btn.classList.add('loading');
    try {
      await fn();
    } finally {
      buttons.forEach((b) => (b.disabled = false));
      btn.classList.remove('loading');
    }
  }

  async function runMutation(kind, fn, successMsg) {
    try {
      await fn();
      toast(successMsg, 'success');
      await refresh(kind);
    } catch (err) {
      toast(err.message, 'error', err.status ? `Gagal (HTTP ${err.status})` : 'Gagal');
    }
  }

  async function handleAction(btn) {
    const { action, id } = btn.dataset;
    switch (action) {
      case 'verify':
        return withBusy(btn, () => runMutation('donations', () => API.setDonationStatus(id, DS.verified), 'Donasi berhasil diverifikasi.'));
      case 'reject':
        return withBusy(btn, () => runMutation('donations', () => API.setDonationStatus(id, DS.rejected), 'Donasi ditandai ditolak.'));
      case 'distribute':
        return withBusy(btn, () => runMutation('expenses', () => API.setExpenseStatus(id, ES.distributed), 'Pengeluaran ditandai sudah disalurkan.'));
      case 'cancel':
        return withBusy(btn, () => runMutation('expenses', () => API.setExpenseStatus(id, ES.cancelled), 'Pengeluaran dibatalkan.'));
      case 'edit-donation':
        return openDonationModal(findItem('donations', id));
      case 'edit-expense':
        return openExpenseModal(findItem('expenses', id));
      case 'delete-donation': {
        const d = findItem('donations', id);
        const ok = await confirmDialog('Hapus donasi?', `Donasi ${d ? `dari ${d.display_name} sebesar ${rupiah(d.amount)}` : 'ini'} akan dihapus permanen.`);
        if (ok) return withBusy(btn, () => runMutation('donations', () => API.deleteDonation(id), 'Donasi berhasil dihapus.'));
        return;
      }
      case 'delete-expense': {
        const e = findItem('expenses', id);
        const ok = await confirmDialog('Hapus pengeluaran?', `Pengeluaran ${e ? `“${e.title}” sebesar ${rupiah(e.amount)}` : 'ini'} akan dihapus permanen.`);
        if (ok) return withBusy(btn, () => runMutation('expenses', () => API.deleteExpense(id), 'Pengeluaran berhasil dihapus.'));
        return;
      }
    }
  }

  /* ============================== Modal helpers ============================== */
  let lastFocus = null;

  function openModal(modal) {
    lastFocus = document.activeElement;
    modal.hidden = false;
    requestAnimationFrame(() => modal.classList.add('open'));
    document.body.classList.add('modal-open');
    setTimeout(() => {
      const first = modal.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea, [data-confirm="no"]');
      if (first) first.focus();
    }, 60);
  }

  function closeModal(modal) {
    if (!modal || modal.hidden) return;
    modal.classList.remove('open');
    setTimeout(() => {
      modal.hidden = true;
      if (!$$('.modal:not([hidden])').length) document.body.classList.remove('modal-open');
    }, 180);
    if (modal.id === 'confirmModal' && confirmResolve) {
      confirmResolve(false);
      confirmResolve = null;
    }
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  let confirmResolve = null;
  function confirmDialog(title, text) {
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    openModal($('#confirmModal'));
    return new Promise((resolve) => (confirmResolve = resolve));
  }

  function setFieldError(input, msg) {
    const field = input.closest('.field');
    if (!field) return;
    field.classList.toggle('invalid', !!msg);
    const small = field.querySelector('.field-error');
    if (small) small.textContent = msg || '';
  }

  function clearErrors(form) {
    $$('.field', form).forEach((f) => {
      f.classList.remove('invalid');
      const s = f.querySelector('.field-error');
      if (s) s.textContent = '';
    });
    const box = form.querySelector('.form-error');
    box.hidden = true;
    box.textContent = '';
  }

  function showFormError(form, msg) {
    const box = form.querySelector('.form-error');
    box.textContent = msg;
    box.hidden = false;
  }

  function setSubmitting(btn, on, label) {
    btn.disabled = on;
    btn.classList.toggle('loading', on);
    if (label) btn.textContent = label;
  }

  function bindMoneyInput(input, onChange) {
    input.addEventListener('input', () => {
      const n = parseDigits(input.value);
      input.value = n ? nf.format(n) : '';
      if (onChange) onChange(n);
    });
  }

  const categoryOptions = (placeholder) =>
    `<option value="">${placeholder}</option>` +
    C.categories.map((c) => `<option value="${escapeHtml(c.value)}">${c.icon} ${escapeHtml(c.label)}</option>`).join('');

  /* ============================== Donation form ============================== */
  const donForm = $('#donationForm');
  const donModal = $('#donationModal');
  let editingDonationId = null;

  function syncQuickAmounts() {
    const n = parseDigits($('#donAmount').value);
    $$('#quickAmounts .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.amount) === n));
  }

  function syncCounter() {
    const len = $('#donMessage').value.length;
    const el = $('#donCounter');
    el.textContent = `${len}/${C.messageMaxLength}`;
    el.classList.toggle('near-limit', len > C.messageMaxLength * 0.9);
  }

  function openDonationModal(d) {
    donForm.reset();
    clearErrors(donForm);
    editingDonationId = d ? d.id : null;
    $('#donationModalTitle').textContent = d ? 'Edit Donasi' : 'Donasi Sekarang';
    $('#donSubmit').textContent = d ? 'Simpan Perubahan' : 'Kirim Donasi';

    if (d) {
      $('#donAmount').value = nf.format(d.amount);
      $('#donCategory').value = d.category || '';
      $('#donName').value = d.donor_name && d.donor_name !== C.anonymousName ? d.donor_name : '';
      $('#donAnon').checked = !!d.is_anonymous;
      $('#donNim').value = d.nim || '';
      $('#donMessage').value = d.message || '';
    } else {
      $('#donCategory').value = state.filters.donations.category || '';
    }
    syncQuickAmounts();
    syncCounter();
    openModal(donModal);
  }

  // Body untuk POST/PUT /donations — sesuai PRD_BACKEND 5.3
  function readDonationForm() {
    const anon = $('#donAnon').checked;
    const name = $('#donName').value.trim();
    return {
      donor_name: name || (anon ? C.anonymousName : ''),
      is_anonymous: anon,
      nim: $('#donNim').value.trim(),
      category: $('#donCategory').value,
      amount: parseDigits($('#donAmount').value), // integer Rupiah
      message: $('#donMessage').value.trim(),
    };
  }

  function validateDonation(v) {
    let ok = true;
    const fail = (sel, msg) => {
      setFieldError($(sel), msg);
      ok = false;
    };
    if (!v.amount) fail('#donAmount', 'Pilih atau isi nominal donasi.');
    else if (v.amount < C.minAmount) fail('#donAmount', `Nominal minimal ${rupiah(C.minAmount)}.`);
    if (!v.category) fail('#donCategory', 'Pilih kategori baksos.');
    if (!v.donor_name) fail('#donName', 'Isi nama kamu, atau centang donasi sebagai Orang Baik.');
    if (v.message.length > C.messageMaxLength) fail('#donMessage', `Maksimal ${C.messageMaxLength} karakter.`);
    return ok;
  }

  donForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(donForm);
    const v = readDonationForm();
    if (!validateDonation(v)) return;

    const btn = $('#donSubmit');
    const label = btn.textContent;
    setSubmitting(btn, true, 'Mengirim…');
    try {
      if (editingDonationId !== null) {
        await API.updateDonation(editingDonationId, v);
        toast('Perubahan donasi berhasil disimpan.', 'success');
      } else {
        await API.createDonation(v);
        toast('Terima kasih! Donasi berhasil dicatat dan menunggu verifikasi.', 'success', 'Donasi terkirim 💙');
      }
      closeModal(donModal);
      if (state.tab !== 'donations') switchTab('donations');
      await refresh('donations');
    } catch (err) {
      showFormError(donForm, err.message);
      toast(err.message, 'error', err.status ? `Gagal (HTTP ${err.status})` : 'Gagal');
    } finally {
      setSubmitting(btn, false, label);
    }
  });

  /* ============================== Expense form ============================== */
  const expForm = $('#expenseForm');
  const expModal = $('#expenseModal');
  let editingExpense = null;

  function updateExpenseHint() {
    const hint = $('#expBalanceHint');
    if (!hint || !state.summary) return;
    const balance = state.summary.available_balance;
    // saat edit, nominal lama (jika aktif) ikut "dikembalikan" ke saldo
    const reusable = editingExpense && editingExpense.status !== ES.cancelled ? editingExpense.amount : 0;
    const limit = balance + reusable;
    const amount = parseDigits($('#expAmount').value);
    hint.innerHTML = `Saldo kas tersedia: <strong>${rupiah(balance)}</strong>${reusable ? ` <span class="muted">(+ ${rupiah(reusable)} dari nominal lama)</span>` : ''}`;
    const over = amount > limit;
    hint.classList.toggle('over', over);
    if (over) hint.innerHTML += `<br><span>Nominal melebihi saldo — backend kemungkinan akan menolak.</span>`;
  }

  function openExpenseModal(x) {
    expForm.reset();
    clearErrors(expForm);
    editingExpense = x || null;
    $('#expenseModalTitle').textContent = x ? 'Edit Pengeluaran Bantuan' : 'Catat Pengeluaran Bantuan';
    $('#expSubmit').textContent = x ? 'Simpan Perubahan' : 'Simpan Pengeluaran';
    if (x) {
      $('#expTitle').value = x.title || '';
      $('#expCategory').value = x.category || '';
      $('#expAmount').value = nf.format(x.amount);
      $('#expRecipient').value = x.recipient || '';
      $('#expNotes').value = x.notes || '';
    } else {
      $('#expCategory').value = state.filters.expenses.category || '';
    }
    updateExpenseHint();
    openModal(expModal);
  }

  // Body untuk POST/PUT /expenses — sesuai PRD_BACKEND 5.3
  function readExpenseForm() {
    return {
      title: $('#expTitle').value.trim(),
      category: $('#expCategory').value,
      amount: parseDigits($('#expAmount').value),
      recipient: $('#expRecipient').value.trim(),
      notes: $('#expNotes').value.trim(),
    };
  }

  function validateExpense(v) {
    let ok = true;
    const fail = (sel, msg) => {
      setFieldError($(sel), msg);
      ok = false;
    };
    if (!v.title) fail('#expTitle', 'Judul pengeluaran wajib diisi.');
    if (!v.category) fail('#expCategory', 'Pilih kategori.');
    if (!v.amount) fail('#expAmount', 'Nominal wajib diisi.');
    else if (v.amount < C.minAmount) fail('#expAmount', `Nominal minimal ${rupiah(C.minAmount)}.`);
    if (!v.recipient) fail('#expRecipient', 'Penerima manfaat wajib diisi.');
    return ok;
  }

  expForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors(expForm);
    const v = readExpenseForm();
    if (!validateExpense(v)) return;

    const btn = $('#expSubmit');
    const label = btn.textContent;
    setSubmitting(btn, true, 'Menyimpan…');
    try {
      if (editingExpense) {
        await API.updateExpense(editingExpense.id, v);
        toast('Perubahan pengeluaran berhasil disimpan.', 'success');
      } else {
        await API.createExpense(v);
        toast('Pengeluaran bantuan berhasil dicatat.', 'success');
      }
      closeModal(expModal);
      if (state.tab !== 'expenses') switchTab('expenses');
      await refresh('expenses');
    } catch (err) {
      // contoh: 400 "Nominal melebihi saldo kas" → tampil di form & toast, tanpa crash
      showFormError(expForm, err.message);
      toast(err.message, 'error', err.status ? `Gagal (HTTP ${err.status})` : 'Gagal');
    } finally {
      setSubmitting(btn, false, label);
    }
  });

  /* ============================== Tabs & filters ============================== */
  function switchTab(kind) {
    state.tab = kind;
    $$('.tab').forEach((t) => {
      const active = t.dataset.tab === kind;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    $('#panel-donations').hidden = kind !== 'donations';
    $('#panel-expenses').hidden = kind !== 'expenses';
    if (!state.loaded[kind]) loadList(kind);
  }

  function renderFilterControls() {
    const chipHtml =
      `<button class="chip active" type="button" data-value="">✨ Semua</button>` +
      C.categories.map((c) => `<button class="chip" type="button" data-value="${escapeHtml(c.value)}">${c.icon} ${escapeHtml(c.label)}</button>`).join('');
    $('#chipsDonations').innerHTML = chipHtml;
    $('#chipsExpenses').innerHTML = chipHtml;

    const opts = (statuses) =>
      `<option value="">Semua Status</option>` + statuses.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    $('#statusDonations').innerHTML = opts([DS.verified, DS.pending, DS.rejected]);
    $('#statusExpenses').innerHTML = opts([ES.distributed, ES.submitted, ES.cancelled]);

    $('#donCategory').innerHTML = categoryOptions('Pilih kategori…');
    $('#expCategory').innerHTML = categoryOptions('Pilih kategori…');

    $('#quickAmounts').innerHTML = C.quickAmounts
      .map((a) => `<button class="chip chip-amount" type="button" data-amount="${a}">${rupiah(a)}</button>`)
      .join('');
  }

  /* ============================== Event wiring ============================== */
  function bindEvents() {
    // Tombol pembuka modal (navbar, hero, empty state, mobile CTA) — delegasi global
    document.addEventListener('click', (e) => {
      const opener = e.target.closest('[data-open]');
      if (opener) {
        if (opener.dataset.open === 'donation') openDonationModal(null);
        else if (opener.dataset.open === 'expense') openExpenseModal(null);
        return;
      }
      const retry = e.target.closest('[data-retry]');
      if (retry) loadList(retry.dataset.retry);
    });

    // Aksi kartu
    ['#listDonations', '#listExpenses'].forEach((sel) =>
      $(sel).addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (btn && !btn.disabled) handleAction(btn);
      })
    );

    // Tabs
    $$('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

    // Filter kategori
    $$('.chips[data-scope]').forEach((group) =>
      group.addEventListener('click', (e) => {
        const chip = e.target.closest('.chip');
        if (!chip) return;
        const kind = group.dataset.scope;
        $$('.chip', group).forEach((c) => c.classList.toggle('active', c === chip));
        state.filters[kind].category = chip.dataset.value;
        loadList(kind);
      })
    );

    // Filter status
    ['#statusDonations', '#statusExpenses'].forEach((sel) =>
      $(sel).addEventListener('change', (e) => {
        const kind = e.target.dataset.scope;
        state.filters[kind].status = e.target.value;
        loadList(kind);
      })
    );

    // Pencarian (debounce)
    ['#searchDonations', '#searchExpenses'].forEach((sel) => {
      const input = $(sel);
      const run = debounce(() => {
        const kind = input.dataset.scope;
        const val = input.value.trim();
        if (val === state.filters[kind].search) return;
        state.filters[kind].search = val;
        loadList(kind);
      }, 350);
      input.addEventListener('input', run);
    });

    // Modal: tutup via tombol, backdrop, Esc
    $$('.modal').forEach((m) =>
      m.addEventListener('click', (e) => {
        if (e.target === m || e.target.closest('[data-close]')) closeModal(m);
      })
    );
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const open = $$('.modal:not([hidden])');
      if (open.length) closeModal(open[open.length - 1]);
    });

    // Konfirmasi
    $('#confirmModal').addEventListener('click', (e) => {
      const b = e.target.closest('[data-confirm]');
      if (!b) return;
      const resolve = confirmResolve;
      confirmResolve = null;
      closeModal($('#confirmModal'));
      if (resolve) resolve(b.dataset.confirm === 'yes');
    });

    // Form donasi: quick amount, nominal, counter
    $('#quickAmounts').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      $('#donAmount').value = nf.format(Number(chip.dataset.amount));
      setFieldError($('#donAmount'), '');
      syncQuickAmounts();
    });
    bindMoneyInput($('#donAmount'), syncQuickAmounts);
    $('#donMessage').addEventListener('input', syncCounter);
    $('#donAnon').addEventListener('change', () => setFieldError($('#donName'), ''));

    // Form pengeluaran
    bindMoneyInput($('#expAmount'), updateExpenseHint);

    // Hapus error field saat diketik
    [donForm, expForm].forEach((f) =>
      f.addEventListener('input', (e) => {
        if (e.target.closest('.field.invalid')) setFieldError(e.target, '');
      })
    );

    // Uji Load Balancer
    $('#btnTestLb').addEventListener('click', (e) => testLoadBalancer(e.currentTarget));
  }

  /* ============================== Init ============================== */
  function init() {
    $('#donMessage').maxLength = C.messageMaxLength;
    $('#expNotes').maxLength = C.notesMaxLength;
    renderFilterControls();
    bindEvents();
    loadSummary();
    loadList('donations');
    loadList('expenses'); // dimuat juga agar jumlah di tab langsung terisi
  }

  init();
})();
