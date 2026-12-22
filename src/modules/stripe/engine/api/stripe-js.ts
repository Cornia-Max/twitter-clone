import { TEST_CARDS } from '../cards';
import { REAL_CARD_WARNING } from '@/world/money';

/**
 * What https://js.stripe.com/v3/ answers with. Plain JavaScript on purpose: it runs inside the player's pages. Card
 * fields live in a closed shadow root, so the page around them never sees a number, and real cards are refused in the
 * field: they are not sent anywhere.
 */
const SOURCE = String.raw`(() => {
if (window.Stripe && window.Stripe.version) return;
const API = 'https://api.stripe.com/v1/';
const TEST = __TEST_NUMBERS__;
const REFUSED = __REFUSED__;
const digits = (v) => v.replace(/\D/g, '');
const luhn = (d) => [...d].reverse().reduce((s, c, i) => s + (i % 2 ? (+c * 2 > 9 ? +c * 2 - 9 : +c * 2) : +c), 0) % 10 === 0;
const brandOf = (d) => /^4/.test(d) ? 'visa' : /^(5[1-5]|2[2-7])/.test(d) ? 'mastercard' : /^3[47]/.test(d) ? 'amex' : /^6/.test(d) ? 'discover' : 'unknown';
const encode = (value, name, out = []) => { if (value === undefined || value === null) return out; if (typeof value === 'object') for (const [k, v] of Object.entries(value)) encode(v, name ? name + '[' + k + ']' : k, out); else out.push(encodeURIComponent(name) + '=' + encodeURIComponent(String(value))); return out; };
const SHOPPER = window.__shopper;
const integration = (message) => { const e = new Error(message); e.name = 'IntegrationError'; return e; };
const BRANDS = {
  visa: '<svg viewBox="0 0 32 21" width="32" height="21"><rect width="32" height="21" rx="3" fill="#fff" stroke="#e0e6eb"/><path fill="#1434cb" d="M13.6 6.7 11.5 14H9.8L8.7 8.4c-.1-.3-.1-.4-.4-.6A7 7 0 0 0 6.700 7.300l0-.2h2.800c.4 0 .7.200.8.600l.7 3.700 1.700-4.700zm6.800 4.900c0-1.900-2.700-2-2.700-2.900 0-.3.300-.500.800-.600a3.700 3.700 0 0 1 1.900.300l.300-1.500a5 5 0 0 0-1.800-.3c-1.800 0-3.100.900-3.100 2.300 0 1 .9 1.500 1.600 1.900.700.300 1 .600 1 .800 0 .5-.6.700-1.100.700-1 0-1.500-.200-2-.500l-.3 1.600c.500.200 1.300.4 2.200.4 2 0 3.200-.9 3.200-2.200zM25.200 14h1.500l-1.300-7.300h-1.400c-.3 0-.6.200-.7.500L20.800 14h1.800l.3-1h2.200zm-1.800-2.300.9-2.500.500 2.500zM16.100 6.700 14.700 14H13l1.400-7.300z"/></svg>',
  mastercard: '<svg viewBox="0 0 32 21" width="32" height="21"><rect width="32" height="21" rx="3" fill="#252525"/><circle cx="12.500" cy="10.500" r="6" fill="#eb001b"/><circle cx="19.500" cy="10.500" r="6" fill="#f79e1b"/><path fill="#ff5f00" d="M16 5.600a6 6 0 0 1 0 9.800 6 6 0 0 1 0-9.800"/></svg>',
  amex: '<svg viewBox="0 0 32 21" width="32" height="21"><rect width="32" height="21" rx="3" fill="#016fd0"/><text x="16" y="13.500" text-anchor="middle" font-family="Arial" font-weight="700" font-size="7.500" fill="#fff">AMEX</text></svg>',
  discover: '<svg viewBox="0 0 32 21" width="32" height="21"><rect width="32" height="21" rx="3" fill="#fff" stroke="#e0e6eb"/><text x="14" y="13" text-anchor="middle" font-family="Arial" font-weight="700" font-size="5.500" fill="#222">DISC</text><circle cx="24" cy="10.500" r="3.500" fill="#f47216"/></svg>',
  unknown: '<svg viewBox="0 0 32 21" width="32" height="21"><rect x=".5" y=".5" width="31" height="20" rx="3" fill="#cfd7df"/><rect y="4" width="32" height="4" fill="#8898aa"/></svg>'
};
const CSS = ':host{display:block}*{box-sizing:border-box}input,select{font:inherit;color:inherit;border:0;outline:0;background:transparent;padding:0;margin:0;width:100%;min-width:0}input::placeholder{color:var(--ph)}.bad{color:var(--bad)!important}'
+ '.line{display:flex;align-items:center;gap:10px;min-height:1.2em}.line svg{flex:none;width:24px;height:16px}.line .num{flex:1 1 0}.line .exp{width:62px;flex:none}.line .cvc{width:42px;flex:none}.line .zip{width:52px;flex:none}'
+ '.pay{font-family:var(--font);font-size:16px;color:var(--text)}.pay label{display:block;font-size:14.880px;margin-bottom:4px}.pay .field{position:relative;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);box-shadow:0 1px 1px rgba(0,0,0,.03),0 3px 6px rgba(0,0,0,.02);padding:12px;transition:border .15s,box-shadow .15s;height:44.800px;display:flex;align-items:center;gap:6px}.pay .field:focus-within{border-color:var(--primary);box-shadow:0 1px 1px rgba(0,0,0,.03),0 3px 6px rgba(0,0,0,.02),0 0 0 3px color-mix(in srgb,var(--primary) 25%,transparent)}.pay .field.err{border-color:var(--bad);box-shadow:0 0 0 1px var(--bad)}.pay .msg{color:var(--bad);font-size:14.880px;margin-top:4px}.pay .msg:empty{display:none}.pay .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.pay .marks{display:flex;gap:4px}.pay .marks svg{width:24px;height:16px}';
let count = 0;
class Element_ {
  constructor(group, type, options) { this.group = group; this._type = type; this.options = options || {}; this.values = { number: '', exp: '', cvc: '', zip: '', country: 'US', email: '' }; this.handlers = {}; this.id = ++count; }
  on(event, fn) { (this.handlers[event] ||= []).push(fn); return this; }
  once(event, fn) { const run = (e) => { this.off(event, run); fn(e); }; return this.on(event, run); }
  off(event, fn) { this.handlers[event] = (this.handlers[event] || []).filter((f) => fn && f !== fn); return this; }
  fire(event, data) { for (const fn of [...(this.handlers[event] || [])]) fn({ elementType: this._type, ...data }); }
  update(options) { Object.assign(this.options, options); this.paint(); }
  focus() { this.root?.querySelector('input')?.focus(); } blur() { this.root?.activeElement?.blur(); }
  clear() { for (const input of this.root?.querySelectorAll('input') || []) input.value = ''; Object.assign(this.values, { number: '', exp: '', cvc: '', zip: '' }); this.changed(); }
  mount(target) {
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) throw integration('The selector you specified (' + target + ') applies to no DOM elements that are currently on the page.\nMake sure the element exists on the page before calling mount().');
    this.unmount(); this.parent = el; el.replaceChildren(); el.classList.add('StripeElement', 'StripeElement--empty');
    this.host = document.createElement('div'); this.host.className = '__PrivateStripeElement'; el.append(this.host);
    this.root = this.host.attachShadow({ mode: 'closed' }); this.paint(); setTimeout(() => this.fire('ready', {}), 0);
  }
  unmount() { this.host?.remove(); this.parent?.classList.remove('StripeElement', 'StripeElement--empty', 'StripeElement--focus', 'StripeElement--invalid', 'StripeElement--complete'); this.host = this.root = null; }
  destroy() { this.unmount(); this.group.items = this.group.items.filter((e) => e !== this); this.fire('destroy', {}); }
  get full() { return this._type === 'payment'; }
  paint() {
    if (!this.root) return;
    const base = this.options.style?.base || {}; const look = this.group.options.appearance?.variables || {}; const night = this.group.options.appearance?.theme === 'night';
    const css = document.createElement('style');
    css.textContent = ':host{--ph:' + (base['::placeholder']?.color || (night ? '#7f7f85' : '#757680')) + ';--bad:' + (this.options.style?.invalid?.color || look.colorDanger || '#df1b41') + ';--font:' + (look.fontFamily || '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif') + ';--text:' + (look.colorText || (night ? '#e6e6e9' : '#30313d')) + ';--bg:' + (look.colorBackground || (night ? '#30313d' : '#fff')) + ';--border:' + (night ? '#424353' : '#e6e6e6') + ';--primary:' + (look.colorPrimary || '#0570de') + ';--radius:' + (look.borderRadius || '5px') + '}.line,.one{font-family:' + (base.fontFamily || 'Helvetica,Arial,sans-serif') + ';font-size:' + (base.fontSize || '14px') + ';color:' + (base.color || '#32325d') + ';font-weight:' + (base.fontWeight || 400) + ';line-height:' + (base.lineHeight || '1.2em') + '}' + CSS;
    const box = document.createElement('div');
    const input = (name, hint, mode) => '<input class="' + name + '" data-f="' + name + '" placeholder="' + hint + '" inputmode="' + (mode || 'numeric') + '" autocomplete="off" spellcheck="false" aria-label="' + hint + '">';
    const t = this._type;
    if (t === 'card') box.innerHTML = '<div class="line">' + (this.options.hideIcon ? '' : '<span class="icon">' + BRANDS.unknown + '</span>') + input('num', 'Card number') + input('exp', 'MM / YY') + input('cvc', 'CVC') + (this.options.hidePostalCode ? '' : input('zip', 'ZIP')) + '</div>';
    else if (t === 'cardNumber') box.innerHTML = '<div class="line">' + (this.options.showIcon ? '<span class="icon">' + BRANDS.unknown + '</span>' : '') + input('num', this.options.placeholder || '1234 1234 1234 1234') + '</div>';
    else if (t === 'cardExpiry') box.innerHTML = '<div class="one">' + input('exp', this.options.placeholder || 'MM / YY') + '</div>';
    else if (t === 'cardCvc') box.innerHTML = '<div class="one">' + input('cvc', this.options.placeholder || 'CVC') + '</div>';
    else if (t === 'linkAuthentication') box.innerHTML = '<div class="pay"><label>Email</label><div class="field">' + input('email', 'you@example.com', 'email') + '</div></div>';
    else if (t === 'payment') box.innerHTML = '<div class="pay"><label>Card number</label><div class="field" data-w="num">' + input('num', '1234 1234 1234 1234') + '<span class="marks">' + BRANDS.visa + BRANDS.mastercard + BRANDS.amex + BRANDS.discover + '</span></div><div class="msg" data-m="num"></div><div class="grid"><div><label>Expiration date</label><div class="field" data-w="exp">' + input('exp', 'MM / YY') + '</div><div class="msg" data-m="exp"></div></div><div><label>Security code</label><div class="field" data-w="cvc">' + input('cvc', 'CVC') + '</div><div class="msg" data-m="cvc"></div></div><div><label>Country</label><div class="field"><select data-f="country"><option value="US">United States</option><option value="GB">United Kingdom</option><option value="CA">Canada</option><option value="DE">Germany</option><option value="IN">India</option></select></div></div><div><label>ZIP code</label><div class="field">' + input('zip', '12345') + '</div></div></div></div>';
    else box.innerHTML = '';
    this.root.replaceChildren(css, box);
    for (const field of this.root.querySelectorAll('[data-f]')) {
      const name = field.dataset.f; const key = name === 'num' ? 'number' : name;
      if (key === 'country') field.value = this.values.country; else field.value = this.values[key] || '';
      field.disabled = !!this.options.disabled;
      field.addEventListener('input', () => { let v = field.value;
        if (name === 'num') { const d = digits(v).slice(0, 19); v = (brandOf(d) === 'amex' ? [d.slice(0, 4), d.slice(4, 10), d.slice(10, 15)] : d.match(/.{1,4}/g) || []).filter(Boolean).join(' '); }
        if (name === 'exp') { let d = digits(v).slice(0, 4); if (d.length === 1 && +d > 1) d = '0' + d; v = d.length > 2 || (d.length === 2 && v.length > this.values.exp.length) ? d.slice(0, 2) + ' / ' + d.slice(2) : d; }
        if (name === 'cvc') v = digits(v).slice(0, 4); if (name === 'zip') v = v.slice(0, 10);
        field.value = v; this.values[key] = v; this.changed();
        const d = digits(this.values.number); if (name === 'num' && d.length === (brandOf(d) === 'amex' ? 15 : 16)) this.root.querySelector('.exp')?.focus(); if (name === 'exp' && digits(v).length === 4) this.root.querySelector('.cvc')?.focus(); });
      field.addEventListener('focus', () => { this.parent?.classList.add('StripeElement--focus'); this.fire('focus', {}); });
      field.addEventListener('blur', () => { this.parent?.classList.remove('StripeElement--focus'); this.show(true); this.fire('blur', {}); });
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const form = this.host.closest('form'); if (form) form.requestSubmit(); } if (e.key === 'Escape') this.fire('escape', {}); });
    }
    this.changed(true);
  }
  problems(final) {
    if (SHOPPER) return {};
    const { number, exp, cvc } = this.values; const d = digits(number); const e = digits(exp); const has = (f) => this.root?.querySelector('[data-f="' + f + '"]'); const out = {};
    const long = d.length >= (brandOf(d) === 'amex' ? 15 : 16);
    if (has('num')) { if (long && luhn(d) && !TEST.includes(d)) out.num = { code: 'real_card_refused', message: REFUSED }; else if (d && !long && final) out.num = { code: 'incomplete_number', message: 'Your card number is incomplete.' }; else if (!d && final === 'submit') out.num = { code: 'incomplete_number', message: 'Your card number is incomplete.' }; }
    if (has('exp')) { const m = +e.slice(0, 2), y = 2000 + +e.slice(2); const now = new Date(); if (e.length === 4 && (m < 1 || m > 12)) out.exp = { code: 'invalid_expiry_month_past', message: "Your card's expiration date is invalid." }; else if (e.length === 4 && y < now.getFullYear()) out.exp = { code: 'invalid_expiry_year_past', message: "Your card's expiration year is in the past." }; else if (e.length < 4 && ((e && final) || final === 'submit')) out.exp = { code: 'incomplete_expiry', message: "Your card's expiration date is incomplete." }; }
    if (has('cvc') && cvc.length < 3 && ((cvc && final) || final === 'submit')) out.cvc = { code: 'incomplete_cvc', message: "Your card's security code is incomplete." };
    if (this._type === 'card' && has('zip') && final === 'submit' && this.values.zip.length < 3) out.zip = { code: 'incomplete_zip', message: 'Your postal code is incomplete.' };
    return out;
  }
  show(final) { if (!this.root) return; const p = this.problems(final); for (const name of ['num', 'exp', 'cvc', 'zip']) { this.root.querySelector('[data-f="' + name + '"]')?.classList.toggle('bad', !!p[name]); this.root.querySelector('[data-w="' + name + '"]')?.classList.toggle('err', !!p[name]); const m = this.root.querySelector('[data-m="' + name + '"]'); if (m) m.textContent = p[name]?.message || ''; } this.parent?.classList.toggle('StripeElement--invalid', Object.keys(p).length > 0); return Object.values(p)[0]; }
  changed(quiet) {
    const icon = this.root?.querySelector('.icon'); const brand = brandOf(digits(this.values.number)); if (icon) icon.innerHTML = BRANDS[brand];
    const first = this.show(false); const complete = !Object.keys(this.problems('submit')).length; const v = this.values; const empty = !v.number && !v.exp && !v.cvc && !v.zip;
    this.parent?.classList.toggle('StripeElement--complete', complete); this.parent?.classList.toggle('StripeElement--empty', empty);
    const error = first && { type: 'validation_error', ...first }; if (!quiet) this.fire('change', { complete, empty, error, brand, collapsed: false, value: this._type === 'linkAuthentication' ? { email: v.email } : { postalCode: v.zip, type: 'card' } });
  }
}
const cardData = (group) => { const out = {}; for (const el of group.items) for (const key of ['number', 'exp', 'cvc', 'zip', 'email']) if (el.values[key]) out[key] = el.values[key]; return out; };
const cardFields = (group) => group.items.filter((e) => ['card', 'cardNumber', 'cardExpiry', 'cardCvc', 'payment'].includes(e._type));
class Elements_ {
  constructor(options) { this.options = options || {}; this.items = []; }
  create(type, options) { if (!['card', 'cardNumber', 'cardExpiry', 'cardCvc', 'payment', 'linkAuthentication', 'address', 'expressCheckout'].includes(type)) throw integration('A valid Element name must be provided. Valid Elements are:\n  card, cardNumber, cardExpiry, cardCvc, payment, linkAuthentication, address, expressCheckout; you passed: ' + type + '.'); if (this.items.some((e) => e._type === type)) throw integration("Can only create one Element of type " + type + ' through an Elements instance.'); const el = new Element_(this, type, options); this.items.push(el); return el; }
  getElement(type) { return this.items.find((e) => e._type === (type?.__elementType || type)) || null; }
  update(options) { Object.assign(this.options, options); this.items.forEach((e) => e.paint()); }
  async fetchUpdates() { return {}; }
  async submit() { for (const el of cardFields(this)) { const bad = Object.values(el.problems('submit'))[0]; el.show('submit'); if (bad) return { error: { type: 'validation_error', ...bad } }; } return {}; }
}
function Stripe(key, options) {
  if (!key || typeof key !== 'string') throw integration('Missing value for Stripe(): apiKey should be a string.');
  if (/^(sk|rk)_/.test(key)) throw integration('You should not use your secret key with Stripe.js.\n        Please pass a publishable key instead.');
  if (!/^pk_(test|live)_/.test(key)) throw integration('Invalid value for Stripe(): apiKey should be a publishable key.');
  if (/^pk_test_/.test(key) === false && location.protocol !== 'https:') console.warn('Live Stripe.js integrations must use HTTPS.');
  const call = async (path, params, method = 'POST') => { try { const body = encode({ ...params, key }).join('&'); const res = await fetch(API + path + (method === 'GET' ? '?' + body : ''), { method, headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Bearer ' + key }, body: method === 'GET' ? undefined : body }); return await res.json(); } catch (e) { return { error: { type: 'api_connection_error', message: 'An unexpected error occurred. ' + e.message } }; } };
  const card = (group, billing) => { const v = cardData(group); const e = digits(v.exp || ''); return { type: 'card', card: { number: digits(v.number || ''), exp_month: +e.slice(0, 2), exp_year: 2000 + +e.slice(2), cvc: v.cvc }, billing_details: { ...(v.email ? { email: v.email } : {}), ...billing, address: { ...(v.zip ? { postal_code: v.zip } : {}), ...(billing?.address || {}) } } }; };
  /* A visitor of this world has their card with them; no number is typed. */
  const hand = (group, billing) => (SHOPPER ? { payment_method: SHOPPER.card } : { payment_method_data: card(group, billing) });
  const groupOf = (el) => (el instanceof Element_ ? el.group : el instanceof Elements_ ? el : null);
  const idOf = (secret) => { const id = String(secret || '').split('_secret_')[0]; if (!/^pi_/.test(id)) throw integration('Invalid value for stripe intent secret: value should be a client secret of the form ' + '$' + '{id}_secret_' + '$' + '{secret}. You specified: ' + secret + '.'); return id; };
  const confirm = async (secret, data) => { const r = await call('payment_intents/' + idOf(secret) + '/confirm', { client_secret: secret, ...data }); return r.error ? { error: r.error } : { paymentIntent: r }; };
  const checkFields = async (group) => { const { error } = await group.submit(); return error; };
  const self = {
    elements: (o) => new Elements_({ ...(options || {}), ...(o || {}) }),
    async redirectToCheckout(o) { if (!o?.sessionId) return { error: { type: 'invalid_request_error', message: 'The Checkout client-only integration is not enabled. Create a Checkout Session on your server and pass its sessionId.' } }; location.href = 'https://checkout.stripe.com/c/pay/' + o.sessionId; return new Promise(() => {}); },
    async createPaymentMethod(a, b, c) { let group, billing; if (typeof a === 'string') { group = groupOf(b); billing = c?.billing_details; } else { group = groupOf(a?.elements || a?.card || a?.element); billing = a?.billing_details || a?.params?.billing_details; } if (!group) throw integration('Invalid value for createPaymentMethod: card should be an object or Element.'); const bad = await checkFields(group); if (bad) return { error: bad }; if (SHOPPER?.card) return { paymentMethod: { id: SHOPPER.card, object: 'payment_method', type: 'card' } }; const r = await call('payment_methods', card(group, billing)); return r.error ? { error: r.error } : { paymentMethod: r }; },
    async createToken(el) { const group = groupOf(el); const bad = await checkFields(group); if (bad) return { error: bad }; if (SHOPPER?.card) return { token: { id: SHOPPER.card.replace('pm_1', 'tok_1'), object: 'token' } }; const r = await call('tokens', { card: card(group).card }); return r.error ? { error: r.error } : { token: r }; },
    async confirmCardPayment(secret, data) { const pm = data?.payment_method; if (!pm) return confirm(secret, {}); if (typeof pm === 'string') return confirm(secret, { payment_method: pm }); if (pm.card?.token) return confirm(secret, { payment_method: pm.card.token }); const group = groupOf(pm.card); if (!group) throw integration('Invalid value for confirmCardPayment: payment_method.card should be an object or Element.'); const bad = await checkFields(group); if (bad) return { error: bad }; return confirm(secret, { ...hand(group, pm.billing_details), receipt_email: data.receipt_email }); },
    async confirmPayment(o) { const secret = o.clientSecret || o.elements?.options.clientSecret; const back = o.confirmParams?.return_url; let result; if (o.elements) { const bad = await checkFields(o.elements); if (bad) return { error: bad }; result = await confirm(secret, { ...hand(o.elements, o.confirmParams?.payment_method_data?.billing_details), receipt_email: o.confirmParams?.receipt_email }); } else result = await confirm(secret, { payment_method: o.confirmParams?.payment_method }); if (result.error || o.redirect === 'if_required') return result; if (!back) return { error: { type: 'invalid_request_error', message: 'You must provide a return_url in confirmParams.' } }; const u = new URL(back, location.href); u.searchParams.set('payment_intent', result.paymentIntent.id); u.searchParams.set('payment_intent_client_secret', secret); u.searchParams.set('redirect_status', 'succeeded'); location.href = u.href; return new Promise(() => {}); },
    async retrievePaymentIntent(secret) { const r = await call('payment_intents/' + idOf(secret), { client_secret: secret }, 'GET'); return r.error ? { error: r.error } : { paymentIntent: r }; },
    handleCardAction: (secret) => self.retrievePaymentIntent(secret), handleNextAction: (o) => self.retrievePaymentIntent(o.clientSecret),
    paymentRequest: () => ({ canMakePayment: async () => null, on() {}, off() {}, show() {}, update() {}, abort() {} }),
    registerAppInfo() {}, _registerWrapper() {}, _apiKey: key
  };
  return self;
}
Stripe.version = 'endive'; window.Stripe = Stripe;
})();`;

export const STRIPE_JS = SOURCE.replace(
  '__TEST_NUMBERS__',
  JSON.stringify(TEST_CARDS.map(({ number }) => number))
).replace('__REFUSED__', JSON.stringify(REAL_CARD_WARNING));
