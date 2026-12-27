/*
 * EchoReader Version 2 — membership screen and admin membership section.
 * All prices, allowances and access come from the server catalogue.
 * Nothing here can grant premium access; the server decides every plan.
 */
(function () {
  'use strict';

  var state = { catalogue: null, me: null, loading: false, error: '', storeProducts: {}, storePrices: {}, storeBusy: false, storeSetup: false };
  var moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function esc(value) {
    if (typeof window.esc === 'function') return window.esc(value);
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function num(value) { return Number(value) || 0; }
  function count(value) { return num(value).toLocaleString('en-US'); }

  function priceText(plan) {
    if (!plan || num(plan.price_cents) === 0) return 'Free';
    // A store app shows the price supplied by the store when the native bridge has it.
    try {
      if (window.EchoBilling) {
        if (state.storePrices && state.storePrices[plan.key]) return String(state.storePrices[plan.key]);
        if (typeof window.EchoBilling.productPrice === 'function') {
          var storePrice = window.EchoBilling.productPrice(plan.key);
          if (storePrice) return String(storePrice);
        }
      }
    } catch (ignore) {}
    var amount = num(plan.price_cents) / 100;
    try { return moneyFormat.format(amount); } catch (ignore) {}
    return '$' + amount.toFixed(2);
  }

  function dateText(value) {
    if (!value) return '';
    var d = new Date(String(value).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(value)) ? '' : 'Z'));
    if (isNaN(d.getTime())) return String(value);
    try { return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(d); } catch (ignore) { return d.toISOString().slice(0, 10); }
  }

  function dateTimeText(value) {
    if (!value) return '—';
    var d = new Date(String(value).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(value)) ? '' : 'Z'));
    if (isNaN(d.getTime())) return String(value);
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }

  function inStoreApp() {
    try {
      if (document.referrer && document.referrer.indexOf('android-app://') === 0) return true;
      if (/;\s*wv\)/.test(navigator.userAgent || '')) return true;
      if (window.EchoBilling) return true;
    } catch (ignore) {}
    return false;
  }

  function api(path, options) {
    return fetch('/api/subscriptions.php?action=' + path, Object.assign({ credentials: 'same-origin' }, options || {}))
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          if (!response.ok) {
            var error = new Error(data.error || 'Something went wrong. Please try again.');
            error.code = data.code;
            throw error;
          }
          return data;
        });
      });
  }

  function usageBlock(usage, title, unit) {
    if (!usage) return '';
    var limit = num(usage.limit), used = num(usage.used);
    if (limit <= 0) return '<div class="membership-usage"><div class="membership-usage-head"><span>' + esc(title) + '</span><strong>Not included</strong></div><p class="membership-usage-note">This plan does not include ' + esc(unit) + '.</p></div>';
    var percent = Math.max(0, Math.min(100, Math.round(used / limit * 100)));
    return '<div class="membership-usage"><div class="membership-usage-head"><span>' + esc(title) + '</span><strong>' + count(usage.remaining) + ' left</strong></div>'
      + '<div class="membership-usage-bar"><i style="width:' + percent + '%"></i></div>'
      + '<p class="membership-usage-note">' + count(used) + ' of ' + count(limit) + ' used this month. Resets ' + esc(dateText(usage.resets_at)) + '.</p></div>';
  }

  function renderMembership() {
    var root = document.querySelector('#membership-page');
    if (!root) return;
    if (state.loading && !state.catalogue) {
      root.innerHTML = '<div class="empty">Loading your membership…</div>';
      return;
    }
    if (state.error && !state.catalogue) {
      root.innerHTML = '<div class="page"><div class="empty"><h3>Membership is unavailable</h3><p>' + esc(state.error) + '</p><button class="btn" type="button" data-membership-reload>Try again</button></div></div>';
      return;
    }
    var catalogue = state.catalogue || { plans: [], payments: { enabled: false } };
    var me = state.me || null;
    var currentKey = me ? me.plan_key : 'free';
    var payments = catalogue.payments || { enabled: false };
    var store = inStoreApp();
    var plans = catalogue.plans || [];
    setupStore(catalogue);
    var out = '<div class="page">'
      + '<div class="eyebrow">MEMBERSHIP</div><h1>Plans</h1>'
      + '<p class="subtle">Choose the reading room that fits you. Your books, bookmarks and progress stay with you on every plan.</p>';

    if (me) {
      var currentPlan = me.plan;
      out += '<section class="section panel membership-current">'
        + '<div class="section-head"><div><span class="eyebrow">YOUR MEMBERSHIP</span><h3>' + esc(currentPlan ? currentPlan.name : 'EchoReader Free') + '</h3>'
        + '<div class="subtle">' + (me.renewal_date ? 'Renews or ends on ' + esc(dateText(me.renewal_date)) + '.' : 'No renewal date. Monthly allowances reset on ' + esc(dateText(me.usage && me.usage.narration && me.usage.narration.resets_at)) + '.') + '</div></div>'
        + '<div class="membership-actions"><button class="btn" type="button" data-membership-manage>Manage subscription</button><button class="btn" type="button" data-membership-restore>Restore purchases</button></div></div>'
        + '<div class="membership-usage-grid">'
        + usageBlock(me.usage && me.usage.narration, 'Cloud narration', 'cloud narration')
        + usageBlock(me.usage && me.usage.assistant, 'Ask Echo assistant', 'Ask Echo')
        + '</div>'
        + (me.cancel_at_period_end ? '<p class="membership-note">This membership is cancelled. You keep access until the paid-through date shown above.</p>' : '')
        + '</section>';
    }

    out += '<div class="pricing-grid">' + plans.map(function (plan) {
      var isCurrent = plan.key === currentKey;
      var featured = plan.key === 'plus';
      var cta = '';
      if (isCurrent) {
        cta = '<button class="btn pricing-cta" type="button" disabled>Your current plan</button>';
      } else if (plan.is_free) {
        cta = '<button class="btn pricing-cta" type="button" disabled>Included with every account</button>';
      } else if (!payments.enabled) {
        cta = '<button class="btn pricing-cta" type="button" disabled>Payments coming soon</button>';
      } else if (store) {
        if (hasPlayBilling() && storeProduct(plan.key)) {
          cta = '<button class="btn ' + (featured ? 'primary' : '') + ' pricing-cta" type="button" data-membership-subscribe="' + esc(plan.key) + '"' + (state.storeBusy ? ' disabled' : '') + '>' + (state.storeBusy ? 'Opening Google Play…' : 'Subscribe in Google Play') + '</button>';
        } else {
          cta = '<button class="btn primary pricing-cta" type="button" disabled>Subscribe in the store</button>';
        }
      } else {
        cta = '<button class="btn ' + (featured ? 'primary' : '') + ' pricing-cta" type="button" data-membership-subscribe="' + esc(plan.key) + '">Subscribe</button>';
      }
      var tag = plan.key === 'free' ? 'START HERE' : plan.key === 'plus' ? 'MORE LISTENING' : 'ASK ECHO INCLUDED';
      return '<article class="pricing-card ' + (featured ? 'featured' : '') + ' ' + (isCurrent ? 'is-current' : '') + '">'
        + '<div class="pricing-top"><span class="tag">' + esc(tag) + '</span></div>'
        + '<h2>' + esc(plan.name) + '</h2>'
        + '<div class="pricing-price"><strong>' + esc(priceText(plan)) + '</strong><span>' + (plan.is_free ? 'free forever' : 'per month') + '</span></div>'
        + '<p class="subtle pricing-note">' + esc(plan.description) + '</p>'
        + '<ul class="pricing-list">' + (plan.features || []).map(function (feature) { return '<li>' + esc(feature) + '</li>'; }).join('') + '</ul>'
        + (num(plan.price_cents) > 0 && !plan.price_approved ? '<p class="membership-note">Proposed price. Waiting for owner approval.</p>' : '')
        + cta + '</article>';
    }).join('') + '</div>';

    out += '<section class="section panel"><div class="section-head"><div><span class="eyebrow">GOOD TO KNOW</span><h3>How billing works</h3>'
      + '<div class="subtle">Subscriptions renew each month until you cancel. You can cancel at any time and keep access until the end of the period you paid for. '
      + 'Payments are handled by the payment provider or app store. EchoReader never sees or stores your full card details. '
      + 'If cloud narration runs out or is unavailable, EchoReader switches to your device voice so you can keep listening.</div></div></div>'
      + '<p class="membership-note">' + (payments.enabled ? 'Prices in the app store are shown by the store at checkout.' : 'Payments are not switched on yet. No money is taken. An administrator can change your plan in the meantime.') + '</p>'
      + (store && !payments.enabled ? '<p class="membership-note">Billing inside this app is not available yet. You can subscribe on the website once payments open, or contact support.</p>' : '')
      + '</section>'
      + '<div class="page-foot">Questions about a plan? Ask us from your inbox or email info@echoreadermobile.co.za.</div></div>';

    root.innerHTML = out;
  }

  function loadMembership(force) {
    if (state.loading) return;
    if (!force && state.catalogue && state.me) { renderMembership(); return; }
    state.loading = true; state.error = '';
    renderMembership();
    var jobs = [api('catalogue').then(function (data) { state.catalogue = data; setupStore(data); })];
    if (typeof window.currentUser === 'object' && window.currentUser && window.currentUser.id) {
      jobs.push(api('me').then(function (data) {
        state.me = data;
        if (window.currentUser) {
          window.currentUser.plan_key = data.plan_key;
          window.currentUser.echo_plus = data.plan_key !== 'free';
          window.currentUser.echo_pro_plus = data.plan_key === 'pro_plus';
          if (typeof window.syncEchoAssistantAccess === 'function') window.syncEchoAssistantAccess();
        }
      }).catch(function () { state.me = null; }));
    }
    Promise.all(jobs).catch(function (error) { state.error = error.message || 'Could not load plans.'; }).then(function () {
      state.loading = false;
      renderMembership();
    });
  }

  // Fill the membership page after app.js renders it.
  window.mountMembershipPage = function () {
    var root = document.querySelector('#membership-page');
    if (!root) return;
    if (!state.catalogue) { loadMembership(true); } else { loadMembership(false); }
  };

  // -------------------------------------------------------------------------
  // Google Play Billing bridge (inside the EchoReader phone app)
  // The app starts the store purchase. The server checks the token with Google
  // Play before a plan changes. Nothing here can unlock a plan on its own.
  // -------------------------------------------------------------------------
  function storeProduct(planKey) {
    return state.storeProducts && state.storeProducts[planKey] ? String(state.storeProducts[planKey]) : '';
  }

  function hasPlayBilling() {
    try { return !!(window.EchoBilling && typeof window.EchoBilling.subscribe === 'function'); } catch (ignore) { return false; }
  }

  function setupStore(catalogue) {
    if (state.storeSetup) return;
    var products = catalogue && catalogue.store_products && catalogue.store_products.google_play;
    if (!window.EchoBilling || !products || typeof window.EchoBilling.setProducts !== 'function') return;
    state.storeSetup = true;
    state.storeProducts = products;
    try { window.EchoBilling.setProducts(JSON.stringify(products)); } catch (ignore) {}
  }

  window.echoBillingOnPrices = function (prices) {
    state.storePrices = {};
    if (prices && typeof prices === 'object') {
      Object.keys(prices).forEach(function (key) { state.storePrices[key] = String(prices[key] || ''); });
    }
    if (document.querySelector('#membership-page')) renderMembership();
  };

  function finishStorePurchase(result) {
    state.storeBusy = false;
    var status = result && result.status ? String(result.status) : 'error';
    var message = result && result.message ? String(result.message) : '';
    if (status === 'purchased') {
      if (typeof notify === 'function') notify('Google Play confirmed your purchase. Activating your plan…');
      var token = result.purchase_token ? String(result.purchase_token) : '';
      if (!token) {
        if (typeof notify === 'function') notify('Your purchase is complete. Tap Restore purchases to finish.');
        renderMembership();
        return;
      }
      api('restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'google_play', purchase_token: token }) })
        .then(function (data) {
          if (typeof notify === 'function') notify(data.message || 'Your plan is active. Thank you!');
          loadMembership(true);
        })
        .catch(function (error) {
          if (typeof notify === 'function') notify((error && error.message) || 'Your purchase was made. Please tap Restore purchases in a moment.');
          loadMembership(true);
        });
      return;
    }
    if (status === 'pending') {
      if (typeof notify === 'function') notify(message || 'Your payment is pending. Your plan updates when Google Play confirms it.');
      renderMembership();
      return;
    }
    if (typeof notify === 'function') notify(message || 'The purchase was not completed.');
    renderMembership();
  }

  window.echoBillingOnPurchase = function (result) { finishStorePurchase(result); };

  window.echoBillingOnRestore = function (result) {
    state.storeBusy = false;
    var status = result && result.status ? String(result.status) : 'error';
    if (status !== 'ok') {
      if (typeof notify === 'function') notify((result && result.message) || 'Google Play could not check your purchases right now.');
      renderMembership();
      return;
    }
    var purchases = (result && Array.isArray(result.purchases)) ? result.purchases : [];
    if (!purchases.length) {
      if (typeof notify === 'function') notify('No active subscription was found in Google Play for this account.');
      renderMembership();
      return;
    }
    var chain = Promise.resolve();
    var restoredPlan = '';
    var lastError = '';
    purchases.forEach(function (item) {
      var token = item && item.purchase_token ? String(item.purchase_token) : '';
      if (!token) return;
      chain = chain.then(function () {
        return api('restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'google_play', purchase_token: token }) })
          .then(function (data) { restoredPlan = data.plan_key || restoredPlan; })
          .catch(function (error) { lastError = (error && error.message) || lastError; });
      });
    });
    chain.then(function () {
      if (typeof notify === 'function') notify((restoredPlan || !lastError) ? 'Your purchases are restored.' : lastError);
      loadMembership(true);
    });
  };

  function startStorePurchase(planKey) {
    if (state.storeBusy) return;
    if (!state.me || !state.me.payment_account_token) {
      if (typeof notify === 'function') notify('Please sign in again and try once more.');
      return;
    }
    state.storeBusy = true;
    renderMembership();
    try {
      window.EchoBilling.subscribe(planKey, String(state.me.payment_account_token));
    } catch (error) {
      state.storeBusy = false;
      renderMembership();
      if (typeof notify === 'function') notify('Google Play could not start the purchase. Please try again.');
    }
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    if (target.closest('[data-membership-reload]')) { loadMembership(true); return; }
    var subscribe = target.closest('[data-membership-subscribe]');
    if (subscribe) {
      var planKey = subscribe.getAttribute('data-membership-subscribe');
      if (inStoreApp() && hasPlayBilling()) { startStorePurchase(planKey); return; }
      subscribe.disabled = true;
      api('checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan_key: planKey }) })
        .then(function (data) {
          if (data.checkout_url) { window.location.href = data.checkout_url; return; }
          if (typeof notify === 'function') notify(data.note || 'Follow the payment page to finish.');
        })
        .catch(function (error) { subscribe.disabled = false; if (typeof notify === 'function') notify(error.message); });
      return;
    }
    if (target.closest('[data-membership-manage]')) {
      api('manage').then(function (data) {
        if (data.url) { window.open(data.url, '_blank', 'noopener'); return; }
        if (typeof notify === 'function') notify(data.message || 'Contact support to manage your plan.');
      }).catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
    if (target.closest('[data-membership-restore]')) {
      if (inStoreApp() && hasPlayBilling() && typeof window.EchoBilling.restorePurchases === 'function') {
        if (state.storeBusy) return;
        state.storeBusy = true;
        if (typeof notify === 'function') notify('Checking Google Play for your purchases…');
        try { window.EchoBilling.restorePurchases(); }
        catch (error) { state.storeBusy = false; if (typeof notify === 'function') notify('Google Play could not check your purchases right now.'); }
        return;
      }
      api('restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (data) {
          if (data.restored) { if (typeof notify === 'function') notify('Your purchases are restored.'); loadMembership(true); return; }
          if (typeof notify === 'function') notify(data.message || 'Purchases are restored from your store account once billing is switched on.');
        })
        .catch(function (error) {
          if (typeof notify === 'function') notify(error.message || 'Nothing to restore yet.');
        });
      return;
    }
  });

  // -------------------------------------------------------------------------
  // Admin membership management
  // -------------------------------------------------------------------------
  function memRequest(path, options) {
    return fetch('/api/admin_memberships.php?action=' + path, Object.assign({ credentials: 'same-origin' }, options || {}))
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          if (!response.ok) {
            var error = new Error(data.error || 'Request failed.');
            error.status = response.status;
            throw error;
          }
          return data;
        });
      });
  }

  function can(permission) {
    return typeof window.adminCan === 'function' ? window.adminCan(permission) : false;
  }

  function adminDialog() {
    var dialog = document.querySelector('#membership-admin-dialog');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'membership-admin-dialog';
    dialog.className = 'echo-ai-dialog';
    dialog.innerHTML = '<div class="echo-ai-body" id="membership-admin-body"></div>';
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog || event.target.closest('[data-membership-admin-close]')) dialog.close();
    });
    document.body.appendChild(dialog);
    return dialog;
  }

  var adminState = { q: '', filter: 'all', data: null, events: null };

  function adminBody() { return document.querySelector('#membership-admin-body'); }

  function renderAdmin() {
    var body = adminBody();
    if (!body) return;
    var data = adminState.data;
    if (!data) { body.innerHTML = '<p class="echo-ai-note">Loading memberships…</p>'; return; }
    var manage = can('memberships.manage');
    var c = data.counts || {};
    var html = '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">'
      + '<div><span style="font-size:10px;letter-spacing:.14em;color:#a49db8">MEMBERSHIP CONTROL</span><h2 style="margin:6px 0 4px;font:600 21px/1.2 Sora,Inter,sans-serif">Memberships</h2>'
      + '<p style="margin:0;color:#b9b3cc;font-size:12px">Tiers, providers, usage, costs and billing events. Prices need owner approval before payments open.</p></div>'
      + '<div class="echo-ai-actions"><button type="button" class="btn small" data-membership-events>Billing events</button><button type="button" class="btn small" data-membership-reconcile>Run reconciliation</button><button type="button" class="btn small" data-membership-admin-close>Close</button></div></div>';

    html += '<div class="echo-ai-kpis">'
      + '<article class="echo-ai-kpi"><span>PAYMENTS</span><strong>' + esc(String(data.payments && data.payments.mode || 'disabled')) + '</strong><small style="color:#a49db8;font-size:11px">' + (data.payments && data.payments.enabled ? 'enabled' : 'switched off') + '</small></article>'
      + '<article class="echo-ai-kpi"><span>ACTIVE MEMBERSHIPS</span><strong>' + count(c.active_memberships) + '</strong><small style="color:#a49db8;font-size:11px">' + count(c.cancelled_memberships) + ' cancelled or ended</small></article>'
      + '<article class="echo-ai-kpi"><span>SERVICE COST THIS MONTH</span><strong>$' + num(data.costs && data.costs.month_est_usd).toFixed(2) + '</strong><small style="color:#a49db8;font-size:11px">spend $' + num(data.costs && data.costs.spent_usd).toFixed(2) + ' of $' + num(data.costs && data.costs.budget_usd).toFixed(2) + ' budget</small></article>'
      + '<article class="echo-ai-kpi"><span>FAILED BILLING EVENTS</span><strong>' + count(c.failed_events) + '</strong><small style="color:#a49db8;font-size:11px">' + (data.last_reconciliation ? 'last check ' + esc(dateTimeText(data.last_reconciliation.finished_at)) : 'no reconciliation yet') + '</small></article>'
      + '</div>';

    if ((data.alerts || []).length) {
      html += '<div class="echo-ai-section"><h3>Alerts</h3>';
      data.alerts.forEach(function (alert) {
        html += '<article class="admin-recovery-item"><div><strong>' + esc(alert.severity) + ' · ' + esc(alert.alert_key) + '</strong><span>' + esc(dateTimeText(alert.created_at)) + '</span><p>' + esc(alert.message) + '</p></div>'
          + (manage ? '<button class="btn small" type="button" data-membership-alert-ack="' + num(alert.id) + '">Acknowledge</button>' : '') + '</article>';
      });
      html += '</div>';
    }

    html += '<div class="echo-ai-section"><h3>Plans</h3><table class="echo-ai-table"><thead><tr><th>Plan</th><th>Price (USD cents)</th><th>Narration chars / month</th><th>AI tokens / month</th><th>Price approved</th><th></th></tr></thead><tbody>';
    (data.plans || []).forEach(function (plan) {
      html += '<tr data-plan-row="' + esc(plan.key) + '"><td><strong>' + esc(plan.name) + '</strong><br><small>' + esc(plan.key) + '</small></td>'
        + '<td><input type="number" min="0" step="100" data-plan-price value="' + num(plan.price_cents) + '" ' + (manage ? '' : 'disabled') + '></td>'
        + '<td><input type="number" min="0" step="1000" data-plan-tts value="' + num(plan.tts_monthly_chars) + '" ' + (manage ? '' : 'disabled') + '></td>'
        + '<td><input type="number" min="0" step="1000" data-plan-ai value="' + num(plan.ai_monthly_tokens) + '" ' + (manage || plan.key !== 'pro_plus' ? '' : 'disabled') + '></td>'
        + '<td><label><input type="checkbox" data-plan-approved ' + (plan.price_approved ? 'checked' : '') + ' ' + (manage && plan.key !== 'free' ? '' : 'disabled') + '> ' + (plan.price_approved ? 'Approved' : 'Proposed') + '</label></td>'
        + '<td>' + (manage && plan.key !== 'free' ? '<button class="btn small" type="button" data-membership-plan-save="' + esc(plan.key) + '">Save</button>' : '') + '</td></tr>';
    });
    html += '</tbody></table><p class="echo-ai-note">Plus $5.99 and Pro Plus $8.99 are proposals. Only a Super Admin can approve a price. Products stay inactive until a price is approved.</p></div>';

    html += '<div class="echo-ai-section"><h3>Store products</h3><table class="echo-ai-table"><thead><tr><th>Channel</th><th>Product ID</th><th>Plan</th><th>Active</th><th></th></tr></thead><tbody>';
    (data.payments && data.payments.products || []).forEach(function (product) {
      html += '<tr><td>' + esc(product.provider) + '</td><td><input type="text" data-product-id value="' + esc(product.product_id) + '" ' + (manage ? '' : 'disabled') + '></td>'
        + '<td><select data-product-plan ' + (manage ? '' : 'disabled') + '>' + ['plus', 'pro_plus'].map(function (key) { return '<option value="' + key + '" ' + (product.plan_key === key ? 'selected' : '') + '>' + key + '</option>'; }).join('') + '</select></td>'
        + '<td><input type="checkbox" data-product-active ' + (num(product.active) ? 'checked' : '') + ' ' + (manage ? '' : 'disabled') + '></td>'
        + '<td>' + (manage ? '<button class="btn small" type="button" data-membership-product-save="' + num(product.id) + '">Save</button>' : '') + '</td></tr>';
    });
    html += '</tbody></table><p class="echo-ai-note">Webhook base: ' + esc(data.payments && data.payments.webhook_url || '') + 'web | google_play | apple. Configure secrets in .private/config.php only.</p></div>';

    if (manage) {
      html += '<div class="echo-ai-section"><h3>Grant a membership by hand</h3><form id="membership-grant-form" class="echo-ai-grid">'
        + '<label>User ID<input type="number" name="user_id" min="1" required></label>'
        + '<label>Plan<select name="plan_key"><option value="plus">EchoReader Plus</option><option value="pro_plus">EchoReader Pro Plus</option></select></label>'
        + '<label>Days (1–366)<input type="number" name="days" min="1" max="366" value="30" required></label>'
        + '<label>Reason<input type="text" name="reason" minlength="8" maxlength="255" required placeholder="Why is this grant needed?"></label>'
        + '<div class="echo-ai-actions"><button class="btn primary" type="submit">Verify and grant</button></div></form>'
        + '<p class="echo-ai-note">Grants are time-limited, need your administrator password check and are written to the audit log.</p></div>';
    }

    html += '<div class="echo-ai-section"><h3>Members and usage this month</h3><form id="membership-filter-form" class="admin-filter-row"><input type="search" name="q" value="' + esc(adminState.q) + '" placeholder="Name, email or user ID"><select name="filter">'
      + ['all', 'active', 'paid', 'cancelled', 'free'].map(function (value) { return '<option value="' + value + '" ' + (adminState.filter === value ? 'selected' : '') + '>' + value + '</option>'; }).join('')
      + '</select><button class="btn small primary" type="submit">Apply</button></form><table class="echo-ai-table"><thead><tr><th>Account</th><th>Plan</th><th>Source / status</th><th>Renewal or expiry</th><th>Narration</th><th>AI</th><th>Cost</th><th></th></tr></thead><tbody>';
    (data.members || []).forEach(function (member) {
      var row = member.memberships && member.memberships[0];
      var status = member.status + (member.cancel_at_period_end ? ' (cancels at period end)' : '');
      html += '<tr><td><strong>' + esc(member.name) + '</strong><br><small>' + esc(member.email) + ' · #' + num(member.user_id) + '</small></td>'
        + '<td>' + esc(member.plan_name) + '</td>'
        + '<td>' + esc(member.source + (member.provider ? ' · ' + member.provider : '')) + '<br><small>' + esc(status) + '</small></td>'
        + '<td>' + (member.renewal_date ? esc(dateText(member.renewal_date)) : '—') + '</td>'
        + '<td>' + count(member.usage.tts.used) + ' / ' + count(member.usage.tts.limit) + '</td>'
        + '<td>' + count(member.usage.ai.used) + ' / ' + count(member.usage.ai.limit) + '</td>'
        + '<td>$' + num(member.est_cost_usd).toFixed(2) + '</td>'
        + '<td><button class="btn small" type="button" data-membership-user="' + num(member.user_id) + '">Open</button></td></tr>';
    });
    if (!(data.members || []).length) html += '<tr><td colspan="8">No matching members.</td></tr>';
    html += '</tbody></table></div><div class="echo-ai-section" id="membership-user-detail"></div>';

    body.innerHTML = html;
  }

  function renderEvents() {
    var body = adminBody();
    if (!body || !adminState.events) return;
    var data = adminState.events;
    var manage = can('memberships.manage');
    var html = '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 style="margin:0;font:600 19px/1.2 Sora,Inter,sans-serif">Billing events</h2><div class="echo-ai-actions"><button type="button" class="btn small" data-membership-admin-back>Back</button><button type="button" class="btn small" data-membership-admin-close>Close</button></div></div>'
      + '<p class="echo-ai-note">' + count(data.failed_count) + ' failed event(s) in the queue. Duplicates and out-of-order events are ignored automatically.</p>'
      + '<table class="echo-ai-table"><thead><tr><th>#</th><th>Provider</th><th>Event</th><th>Type</th><th>Status</th><th>Attempts</th><th>Error</th><th>Received</th><th></th></tr></thead><tbody>';
    (data.events || []).forEach(function (event) {
      html += '<tr><td>' + num(event.id) + '</td><td>' + esc(event.provider) + '</td><td><small>' + esc(event.event_id) + '</small></td><td>' + esc(event.event_type) + '</td><td>' + esc(event.status) + '</td><td>' + num(event.attempts) + '</td><td><small>' + esc(event.error || '') + '</small></td><td><small>' + esc(dateTimeText(event.received_at)) + '</small></td>'
        + '<td>' + (manage && event.status === 'failed' ? '<button class="btn small" type="button" data-membership-event-retry="' + num(event.id) + '">Retry</button>' : '') + '</td></tr>';
    });
    if (!(data.events || []).length) html += '<tr><td colspan="9">No billing events yet.</td></tr>';
    html += '</tbody></table>';
    body.innerHTML = html;
  }

  function loadAdmin() {
    var dialog = adminDialog();
    if (!dialog.open) dialog.showModal();
    adminState.events = null;
    adminBody().innerHTML = '<p class="echo-ai-note">Loading memberships…</p>';
    memRequest('overview&q=' + encodeURIComponent(adminState.q) + '&filter=' + encodeURIComponent(adminState.filter))
      .then(function (data) { adminState.data = data; renderAdmin(); })
      .catch(function (error) { adminBody().innerHTML = '<p class="echo-ai-note">' + esc(error.message) + '</p><div class="echo-ai-actions"><button type="button" class="btn small" data-membership-admin-close>Close</button></div>'; });
  }

  function loadDetail(userId) {
    var node = document.querySelector('#membership-user-detail');
    if (!node) return;
    node.innerHTML = '<p class="echo-ai-note">Loading account…</p>';
    memRequest('user_detail&user_id=' + num(userId)).then(function (data) {
      var manage = can('memberships.manage');
      var html = '<h3>' + esc(data.user.name) + ' · #' + num(data.user.id) + '</h3><p class="echo-ai-note">' + esc(data.user.email) + ' · ' + esc(data.effective.plan_key) + ' (' + esc(data.effective.source) + ')</p>';
      html += '<h3>Memberships</h3><table class="echo-ai-table"><thead><tr><th>ID</th><th>Plan</th><th>Source</th><th>Status</th><th>Activated</th><th>Renewal / end</th><th>Grace until</th><th>Grant expires</th><th></th></tr></thead><tbody>';
      (data.memberships || []).forEach(function (m) {
        html += '<tr><td>' + num(m.id) + '</td><td>' + esc(m.plan_key) + '</td><td>' + esc(m.source + (m.provider ? ' · ' + m.provider : '')) + '</td><td>' + esc(m.status) + '</td><td><small>' + esc(dateTimeText(m.current_period_start || m.created_at)) + '</small></td><td><small>' + esc(dateTimeText(m.current_period_end)) + '</small></td><td><small>' + esc(dateTimeText(m.grace_until)) + '</small></td><td><small>' + esc(dateTimeText(m.grant_expires_at)) + '</small></td>'
          + '<td>' + (manage && ['admin', 'legacy'].indexOf(m.source) >= 0 && m.status !== 'revoked' ? '<button class="btn small" type="button" data-membership-revoke="' + num(m.id) + '">Revoke</button>' : '') + '</td></tr>';
      });
      if (!(data.memberships || []).length) html += '<tr><td colspan="9">No memberships recorded. This account is on EchoReader Free.</td></tr>';
      html += '</tbody></table>';
      html += '<h3>Payments</h3><table class="echo-ai-table"><thead><tr><th>Provider</th><th>Transaction</th><th>Plan</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead><tbody>'
        + ((data.payments || []).map(function (p) { return '<tr><td>' + esc(p.provider) + '</td><td><small>' + esc(p.provider_transaction_id) + '</small></td><td>' + esc(p.plan_key) + '</td><td>' + esc(p.currency) + ' ' + (num(p.amount_cents) / 100).toFixed(2) + '</td><td>' + esc(p.status) + '</td><td><small>' + esc(dateTimeText(p.event_time || p.created_at)) + '</small></td></tr>'; }).join('') || '<tr><td colspan="6">No payments.</td></tr>')
        + '</tbody></table>';
      html += '<h3>Refunds</h3><table class="echo-ai-table"><thead><tr><th>Provider</th><th>Refund</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead><tbody>'
        + ((data.refunds || []).map(function (r) { return '<tr><td>' + esc(r.provider) + '</td><td><small>' + esc(r.provider_refund_id) + '</small></td><td>' + (num(r.amount_cents) / 100).toFixed(2) + '</td><td>' + esc(r.status) + '</td><td><small>' + esc(dateTimeText(r.created_at)) + '</small></td></tr>'; }).join('') || '<tr><td colspan="5">No refunds.</td></tr>')
        + '</tbody></table>';
      html += '<h3>Usage history</h3><table class="echo-ai-table"><thead><tr><th>Month</th><th>Service</th><th>Used</th><th>Reserved</th><th>Limit</th><th>Cost (USD)</th></tr></thead><tbody>'
        + ((data.usage || []).map(function (u) { return '<tr><td>' + esc(String(u.period_start)) + '</td><td>' + esc(u.service) + '</td><td>' + count(u.used) + '</td><td>' + count(u.reserved) + '</td><td>' + count(u.limit_units) + '</td><td>$' + num(u.cost_usd).toFixed(4) + '</td></tr>'; }).join('') || '<tr><td colspan="6">No usage recorded.</td></tr>')
        + '</tbody></table>';
      html += '<h3>Membership history</h3><table class="echo-ai-table"><thead><tr><th>When</th><th>Event</th><th>Detail</th><th>Actor</th></tr></thead><tbody>'
        + ((data.events || []).map(function (e) { return '<tr><td><small>' + esc(dateTimeText(e.created_at)) + '</small></td><td>' + esc(e.event_type) + '</td><td><small>' + esc(e.detail || '') + '</small></td><td>' + esc(e.actor) + '</td></tr>'; }).join('') || '<tr><td colspan="4">No events.</td></tr>')
        + '</tbody></table>';
      node.innerHTML = html;
      node.scrollIntoView({ block: 'nearest' });
    }).catch(function (error) { node.innerHTML = '<p class="echo-ai-note">' + esc(error.message) + '</p>'; });
  }

  function withStepUp(task) {
    var verified = typeof window.adminStepUp === 'function' ? window.adminStepUp() : Promise.resolve(true);
    return Promise.resolve(verified).then(function (allowed) {
      if (allowed === false) return;
      return task();
    });
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var open = target.closest('[data-membership-admin-open]');
    if (open) { loadAdmin(); return; }
    if (target.closest('[data-membership-admin-back]')) { adminState.events = null; renderAdmin(); return; }
    if (target.closest('[data-membership-events]')) {
      adminBody().innerHTML = '<p class="echo-ai-note">Loading billing events…</p>';
      memRequest('events').then(function (data) { adminState.events = data; renderEvents(); })
        .catch(function (error) { adminBody().innerHTML = '<p class="echo-ai-note">' + esc(error.message) + '</p>'; });
      return;
    }
    var userButton = target.closest('[data-membership-user]');
    if (userButton) { loadDetail(userButton.getAttribute('data-membership-user')); return; }
    var ack = target.closest('[data-membership-alert-ack]');
    if (ack) {
      withStepUp(function () { return memRequest('alert_ack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alert_id: num(ack.getAttribute('data-membership-alert-ack')) }) }); })
        .then(function () { loadAdmin(); }).catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
    var planSave = target.closest('[data-membership-plan-save]');
    if (planSave) {
      var key = planSave.getAttribute('data-membership-plan-save');
      var row = document.querySelector('[data-plan-row="' + key + '"]');
      if (!row) return;
      var payload = { plan_key: key, price_cents: num(row.querySelector('[data-plan-price]').value), tts_monthly_chars: num(row.querySelector('[data-plan-tts]').value), ai_monthly_tokens: num(row.querySelector('[data-plan-ai]').value), price_approved: row.querySelector('[data-plan-approved]').checked };
      withStepUp(function () { return memRequest('plan_update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); })
        .then(function () { if (typeof notify === 'function') notify('Plan saved.'); loadAdmin(); }).catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
    var productSave = target.closest('[data-membership-product-save]');
    if (productSave) {
      var tr = productSave.closest('tr');
      var body = { id: num(productSave.getAttribute('data-membership-product-save')), product_id: tr.querySelector('[data-product-id]').value, plan_key: tr.querySelector('[data-product-plan]').value, active: tr.querySelector('[data-product-active]').checked };
      withStepUp(function () { return memRequest('product_set', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); })
        .then(function () { if (typeof notify === 'function') notify('Product mapping saved.'); loadAdmin(); }).catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
    var revoke = target.closest('[data-membership-revoke]');
    if (revoke) {
      var reason = window.prompt('Reason for revoking this membership (at least 8 characters):');
      if (!reason) return;
      withStepUp(function () { return memRequest('revoke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ membership_id: num(revoke.getAttribute('data-membership-revoke')), reason: reason }) }); })
        .then(function () { if (typeof notify === 'function') notify('Membership revoked.'); loadAdmin(); }).catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
    var retry = target.closest('[data-membership-event-retry]');
    if (retry) {
      withStepUp(function () { return memRequest('event_retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event_id: num(retry.getAttribute('data-membership-event-retry')) }) }); })
        .then(function () { if (typeof notify === 'function') notify('Event retried.'); memRequest('events').then(function (data) { adminState.events = data; renderEvents(); }); })
        .catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
    if (target.closest('[data-membership-reconcile]')) {
      withStepUp(function () { return memRequest('reconcile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); })
        .then(function (data) { if (typeof notify === 'function') notify(data.mismatches && data.mismatches.length ? 'Reconciliation found ' + data.mismatches.length + ' item(s).' : 'Reconciliation complete.'); loadAdmin(); })
        .catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
  });

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form || !form.matches) return;
    if (form.id === 'membership-grant-form') {
      event.preventDefault();
      if (!form.reportValidity()) return;
      var values = new FormData(form);
      var payload = { user_id: num(values.get('user_id')), plan_key: String(values.get('plan_key')), days: num(values.get('days')), reason: String(values.get('reason') || '') };
      withStepUp(function () { return memRequest('grant', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); })
        .then(function () { if (typeof notify === 'function') notify('Membership granted.'); form.reset(); loadAdmin(); })
        .catch(function (error) { if (typeof notify === 'function') notify(error.message); });
      return;
    }
    if (form.id === 'membership-filter-form') {
      event.preventDefault();
      var data = new FormData(form);
      adminState.q = String(data.get('q') || '');
      adminState.filter = String(data.get('filter') || 'all');
      memRequest('overview&q=' + encodeURIComponent(adminState.q) + '&filter=' + encodeURIComponent(adminState.filter))
        .then(function (result) { adminState.data = result; renderAdmin(); })
        .catch(function (error) { if (typeof notify === 'function') notify(error.message); });
    }
  });

  function addAdminButton() {
    if (typeof window.currentUser !== 'object' || !window.currentUser || !window.currentUser.is_admin) return;
    var sidebar = document.querySelector('.admin-sidebar');
    if (!sidebar || sidebar.querySelector('[data-membership-admin-open]')) return;
    if (!can('memberships.view')) return;
    var anchor = sidebar.querySelector('a[href="#you"]');
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'admin-nav';
    button.setAttribute('data-membership-admin-open', '1');
    button.innerHTML = '✦ <span>Memberships</span>';
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(button, anchor);
    else sidebar.appendChild(button);
  }

  function watch() {
    addAdminButton();
    if (typeof MutationObserver === 'function') {
      new MutationObserver(addAdminButton).observe(document.body, { childList: true, subtree: true });
    }
    window.addEventListener('hashchange', function () {
      addAdminButton();
      if (location.hash === '#pricing' || location.hash.indexOf('#pricing/') === 0) setTimeout(function () { window.mountMembershipPage(); }, 30);
    });
  }

  watch();
})();
