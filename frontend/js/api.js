/* =========================================================================
 * api.js — Lapisan koneksi frontend ↔ backend KasBaksos Kampus
 * -------------------------------------------------------------------------
 * Kontrak di file ini SAMA PERSIS dengan docs/PRD_BACKEND.md (Bagian 4 & 5).
 * Backend cukup mengikuti kontrak tsb; frontend tidak perlu diubah.
 *
 * Konvensi global yang diharapkan frontend dari backend:
 *   - Semua URL relatif (Nginx mem-proxy ke backend), tanpa host/port.
 *   - Content-Type: application/json
 *   - Header  X-Handled-By: <container_id>  (atau field "container_id" di body)
 *   - Respons list   : { "data": [ ... ], "count": n, "container_id": "..." }
 *   - Respons 1 item : { "message": "...", "data": { ... }, "container_id": "..." }
 *   - Respons error  : { "error": "Pesan dalam Bahasa Indonesia", "container_id": "..." }
 *     dengan status 400 (validasi) / 404 (id tidak ada). Pesan "error" langsung
 *     ditampilkan ke user lewat toast, jadi tulis pesan yang jelas.
 * ========================================================================= */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Konstanta — harus sama dengan enum di backend (case-sensitive)      */
  /* ------------------------------------------------------------------ */
  const CONFIG = {
    endpoints: {
      health: '/health',
      summary: '/summary',
      donations: '/donations',
      expenses: '/expenses',
    },

    categories: [
      { value: 'Bencana Alam', label: 'Bencana Alam', icon: '🌋' },
      { value: 'Pendidikan', label: 'Pendidikan', icon: '📚' },
      { value: 'Kesehatan', label: 'Kesehatan', icon: '🩺' },
      { value: 'Panti Asuhan', label: 'Panti Asuhan', icon: '🏠' },
      { value: 'Lingkungan', label: 'Lingkungan', icon: '🌱' },
      { value: 'Baksos Umum', label: 'Baksos Umum', icon: '🤝' },
    ],

    donationStatus: { pending: 'Pending', verified: 'Terverifikasi', rejected: 'Ditolak' },
    expenseStatus: { submitted: 'Diajukan', distributed: 'Disalurkan', cancelled: 'Dibatalkan' },

    containerHeader: 'X-Handled-By',
    anonymousName: 'Orang Baik',
    minAmount: 1000,
    messageMaxLength: 300,
    notesMaxLength: 500,
    quickAmounts: [10000, 25000, 50000, 100000, 250000, 500000],
  };

  /* ------------------------------------------------------------------ */
  /* Error                                                              */
  /* ------------------------------------------------------------------ */
  class ApiError extends Error {
    constructor(message, status, payload) {
      super(message);
      this.name = 'ApiError';
      this.status = status; // 0 = tidak terhubung ke server
      this.payload = payload;
    }
  }

  const DEFAULT_ERRORS = {
    400: 'Data yang dikirim tidak valid.',
    404: 'Data tidak ditemukan.',
    405: 'Endpoint ini belum tersedia di backend.',
    500: 'Terjadi kesalahan di server.',
    502: 'Backend tidak merespons (502 Bad Gateway).',
    503: 'Layanan sedang tidak tersedia (503).',
    504: 'Backend terlalu lama merespons (504).',
  };

  function errorMessage(payload, status) {
    if (payload && typeof payload === 'object') {
      if (typeof payload.error === 'string' && payload.error) return payload.error;
      if (typeof payload.message === 'string' && payload.message) return payload.message;
    }
    return DEFAULT_ERRORS[status] || `Permintaan gagal (HTTP ${status}).`;
  }

  /* ------------------------------------------------------------------ */
  /* Core request                                                       */
  /* ------------------------------------------------------------------ */
  let lastContainerId = null;

  /**
   * Kirim request ke backend lalu kembalikan body JSON.
   * Setiap respons yang membawa container id memicu event `api:container`
   * (dipakai badge "Server: ..." di navbar untuk bukti Round Robin).
   */
  async function request(method, path, body) {
    const options = {
      method,
      cache: 'no-store', // agar setiap request benar-benar sampai ke Nginx
      headers: { Accept: 'application/json' },
    };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(path, options);
    } catch (_) {
      throw new ApiError('Tidak dapat terhubung ke server. Pastikan backend & Nginx sudah berjalan.', 0);
    }

    let payload = null;
    const text = await response.text();
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch (_) {
        payload = null; // contoh: halaman HTML error dari Flask/Nginx
      }
    }

    const containerId = response.headers.get(CONFIG.containerHeader) || (payload && payload.container_id);
    if (containerId) {
      lastContainerId = String(containerId);
      global.dispatchEvent(new CustomEvent('api:container', { detail: { id: lastContainerId } }));
    }

    if (!response.ok) throw new ApiError(errorMessage(payload, response.status), response.status, payload);
    return payload || {};
  }

  /* ------------------------------------------------------------------ */
  /* Normalisasi tipe data (backend boleh kirim is_anonymous 0/1 atau bool) */
  /* ------------------------------------------------------------------ */
  function toDonation(d) {
    if (!d || typeof d !== 'object') return null;
    const isAnon = d.is_anonymous === true || d.is_anonymous === 1 || d.is_anonymous === '1';
    return {
      id: d.id,
      donor_name: d.donor_name || '',
      display_name: d.display_name || (isAnon ? CONFIG.anonymousName : d.donor_name || CONFIG.anonymousName),
      is_anonymous: isAnon,
      nim: d.nim || '',
      category: d.category,
      amount: Number(d.amount) || 0,
      message: d.message || '',
      status: d.status,
      created_at: d.created_at,
      updated_at: d.updated_at,
    };
  }

  function toExpense(e) {
    if (!e || typeof e !== 'object') return null;
    return {
      id: e.id,
      title: e.title || '',
      category: e.category,
      amount: Number(e.amount) || 0,
      recipient: e.recipient || '',
      notes: e.notes || '',
      status: e.status,
      created_at: e.created_at,
      updated_at: e.updated_at,
    };
  }

  function toSummary(s) {
    const n = (v) => Number(v) || 0;
    const verified = n(s.total_donations_verified);
    const expenses = n(s.total_expenses_active);
    const target = n(s.target_amount);
    return {
      target_amount: target,
      total_donations_verified: verified,
      total_donations_pending: n(s.total_donations_pending),
      total_expenses_active: expenses,
      available_balance: s.available_balance != null ? n(s.available_balance) : verified - expenses,
      progress_percentage: s.progress_percentage != null ? n(s.progress_percentage) : target ? (verified / target) * 100 : 0,
      donor_count: n(s.donor_count),
    };
  }

  const listOf = (payload) => (Array.isArray(payload) ? payload : Array.isArray(payload.data) ? payload.data : []);
  const itemOf = (payload) => (payload && payload.data && typeof payload.data === 'object' ? payload.data : payload);

  function query(filters) {
    const params = new URLSearchParams();
    ['category', 'status', 'search'].forEach((k) => {
      const v = filters && filters[k];
      if (v != null && String(v).trim() !== '') params.set(k, String(v).trim());
    });
    const qs = params.toString();
    return qs ? '?' + qs : '';
  }

  const E = CONFIG.endpoints;
  const enc = encodeURIComponent;

  /* ------------------------------------------------------------------ */
  /* Public API — tiap fungsi = 1 endpoint di PRD_BACKEND Bagian 5.2     */
  /* ------------------------------------------------------------------ */
  const API = {
    config: CONFIG,
    ApiError,
    get lastContainerId() {
      return lastContainerId;
    },

    /** GET /health → { status, service, database, container_id } */
    getHealth: () => request('GET', E.health),

    /**
     * GET /summary
     * → { target_amount, total_donations_verified, total_donations_pending,
     *     total_expenses_active, available_balance, progress_percentage,
     *     donor_count, container_id }
     */
    getSummary: async () => toSummary(await request('GET', E.summary)),

    /** GET /donations?category=&status=&search= → { data: [Donation], count, container_id } */
    listDonations: async (filters) => listOf(await request('GET', E.donations + query(filters))).map(toDonation).filter(Boolean),

    /**
     * POST /donations → 201 { message, data: Donation, container_id }
     * body: { donor_name, is_anonymous, nim, category, amount, message }
     */
    createDonation: async (body) => toDonation(itemOf(await request('POST', E.donations, body))),

    /** PUT /donations/{id} → 200 { data: Donation }  (body sama dengan POST) */
    updateDonation: async (id, body) => toDonation(itemOf(await request('PUT', `${E.donations}/${enc(id)}`, body))),

    /** PATCH /donations/{id}/status  body: { status: 'Pending'|'Terverifikasi'|'Ditolak' } */
    setDonationStatus: async (id, status) =>
      toDonation(itemOf(await request('PATCH', `${E.donations}/${enc(id)}/status`, { status }))),

    /** DELETE /donations/{id} → 200 { message }  | 400 jika dana sudah terpakai */
    deleteDonation: (id) => request('DELETE', `${E.donations}/${enc(id)}`),

    /** GET /expenses?category=&status=&search= → { data: [Expense], count, container_id } */
    listExpenses: async (filters) => listOf(await request('GET', E.expenses + query(filters))).map(toExpense).filter(Boolean),

    /**
     * POST /expenses → 201 { message, data: Expense, container_id } | 400 jika melebihi saldo
     * body: { title, category, amount, recipient, notes }
     */
    createExpense: async (body) => toExpense(itemOf(await request('POST', E.expenses, body))),

    /** PUT /expenses/{id} → 200 { data: Expense }  (body sama dengan POST) */
    updateExpense: async (id, body) => toExpense(itemOf(await request('PUT', `${E.expenses}/${enc(id)}`, body))),

    /** PATCH /expenses/{id}/status  body: { status: 'Diajukan'|'Disalurkan'|'Dibatalkan' } */
    setExpenseStatus: async (id, status) =>
      toExpense(itemOf(await request('PATCH', `${E.expenses}/${enc(id)}/status`, { status }))),

    /** DELETE /expenses/{id} → 200 { message } */
    deleteExpense: (id) => request('DELETE', `${E.expenses}/${enc(id)}`),
  };

  global.API = API;
})(window);
