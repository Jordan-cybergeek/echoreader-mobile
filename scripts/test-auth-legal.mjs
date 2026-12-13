import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const appSource = fs.readFileSync(new URL('../web-app/app.js', import.meta.url), 'utf8');
const htmlSource = fs.readFileSync(new URL('../web-app/index.html', import.meta.url), 'utf8');
const authApiSource = fs.readFileSync(new URL('../api/auth.php', import.meta.url), 'utf8');
const bootstrapSource = fs.readFileSync(new URL('../api/bootstrap.php', import.meta.url), 'utf8');
const googleAccountsSource = fs.readFileSync(new URL('../api/google_accounts.php', import.meta.url), 'utf8');
const privacySource = fs.readFileSync(new URL('../web-app/privacy.html', import.meta.url), 'utf8');
const termsSource = fs.readFileSync(new URL('../web-app/terms.html', import.meta.url), 'utf8');
const footerSource = fs.readFileSync(new URL('../src/components/Footer.tsx', import.meta.url), 'utf8');

const renderStart = appSource.indexOf('function renderAuth(');
const renderEnd = appSource.indexOf('function applyGoogleAuthStatus', renderStart);
assert.ok(renderStart >= 0 && renderEnd > renderStart, 'The auth renderer can be isolated for UI tests');

const authView = { hidden: true, innerHTML: '' };
const appShell = { hidden: false };
const context = {
  authMode: 'login',
  hideSplash() {},
  syncEchoAssistantAccess() {},
  refreshGoogleAuthAvailability() {},
  esc(value) { return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); },
  document: {
    querySelector(selector) {
      if (selector === '#auth-view') return authView;
      if (selector === '.app-shell') return appShell;
      return null;
    },
  },
};
context.window = context;
vm.createContext(context);
vm.runInContext(appSource.slice(renderStart, renderEnd), context);

context.renderAuth('signup');
const signup = authView.innerHTML;
assert.match(signup, /<input\b[^>]*\btype=["']checkbox["'][^>]*\bname=["']terms_accepted["'][^>]*\brequired\b|<input\b[^>]*\bname=["']terms_accepted["'][^>]*\btype=["']checkbox["'][^>]*\brequired\b/i,
  'Sign-up requires an explicit terms acceptance checkbox');
assert.match(signup, /data-legal-open=["']terms["']/i, 'Sign-up links to the Terms of Service');
assert.match(signup, /data-legal-open=["']privacy["']/i, 'Sign-up links to the Privacy Policy');

context.renderAuth('login');
const login = authView.innerHTML;
assert.doesNotMatch(login, /name=["']terms_accepted["']/i, 'Returning users are not forced to tick a sign-up checkbox');
assert.match(login, /data-legal-open=["']terms["']/i, 'Login keeps the Terms of Service available');
assert.match(login, /data-legal-open=["']privacy["']/i, 'Login keeps the Privacy Policy available');
assert.doesNotMatch(login, /Admins can see your email, book titles and progress/i,
  'The alarming admin-access paragraph is removed from the login screen');

assert.match(htmlSource, /<dialog\b[^>]*\bid=["']legal-dialog["'][^>]*\baria-labelledby=["'][^"']+["'][^>]*>/i,
  'Legal notices use a labelled native dialog');
assert.match(htmlSource, /data-legal-close/i, 'The legal dialog has an explicit close control');
assert.match(htmlSource, /id=["']legal-title["']/i, 'The legal dialog exposes its title to assistive technology');
assert.match(htmlSource, /id=["']legal-content["']/i, 'The legal dialog has a dedicated document body');
assert.match(appSource, /closest\(\s*["']\[data-legal-open\]["']\s*\)/,
  'Terms and privacy controls open the legal dialog through event delegation');
const legalOpenStart = appSource.indexOf('function openLegalNotice(');
const legalOpenEnd = appSource.indexOf('function closeLegalNotice(', legalOpenStart);
assert.ok(legalOpenStart >= 0 && legalOpenEnd > legalOpenStart, 'The legal notice opener can be isolated');
const legalOpen = appSource.slice(legalOpenStart, legalOpenEnd);
assert.match(legalOpen, /querySelector\(\s*["']#legal-dialog["']\s*\)/,
  'Opening a legal notice targets the labelled legal dialog');
assert.match(legalOpen, /\.showModal\s*\(\s*\)/,
  'Opening a legal notice displays the native dialog');
assert.match(appSource, /data-legal-close/, 'The close control is handled by the app');

const submitStart = appSource.indexOf("if(form.id==='auth-form')");
const submitEnd = appSource.indexOf("if(form.matches('[data-recovery-form]'))", submitStart);
assert.ok(submitStart >= 0 && submitEnd > submitStart, 'The account submit handler can be isolated');
const accountSubmit = appSource.slice(submitStart, submitEnd);
const guard = accountSubmit.search(/authMode\s*===\s*["']signup["'][\s\S]{0,500}terms_accepted[\s\S]{0,250}(?:checked|fields\.get)/);
const request = accountSubmit.indexOf("requestJSON('/api/auth.php?action='+authMode");
assert.ok(guard >= 0, 'Sign-up submission checks terms acceptance');
assert.ok(request > guard, 'Terms acceptance is checked before the account request is sent');
assert.match(accountSubmit, /agree|accept/i, 'An unchecked sign-up explains that agreement is required');

const apiGuard = authApiSource.indexOf("($body['terms_accepted']??false)!==true");
const apiInsert = authApiSource.indexOf('INSERT INTO users');
assert.ok(apiGuard >= 0 && apiInsert > apiGuard, 'The server rejects email sign-up before inserting an account when terms are not accepted');
for (const column of ['terms_accepted_at', 'terms_version', 'privacy_acknowledged_at', 'privacy_version']) {
  assert.match(bootstrapSource, new RegExp(`['\"]${column}['\"]`), `The users table records ${column}`);
}
assert.match(googleAccountsSource, /terms_accepted_at[\s\S]{0,500}2026-12-13/, 'New Google-created accounts record the displayed legal version');
assert.match(privacySource, /What authorised staff can see/i, 'The full privacy policy explains ordinary admin visibility');
assert.match(privacySource, /Imported book text, cover images and profile pictures may be stored/i, 'The privacy policy accurately discloses synced content storage');
assert.match(privacySource, /never receives your Google password/i, 'The privacy policy distinguishes Google identity data from the Google password');
assert.match(termsSource, /You retain ownership of content you import/i, 'The terms preserve reader ownership of imported content');
assert.match(footerSource, /href="\/privacy\.html"/i, 'The marketing footer links to the published privacy policy');
assert.match(footerSource, /href="\/terms\.html"/i, 'The marketing footer links to the published terms');

console.log('Auth legal tests passed: sign-up consent, backend enforcement and version records, accessible notices, accurate privacy disclosure and published legal pages.');
