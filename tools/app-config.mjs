import { isIP } from 'node:net';

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export function escapeHtml(value) {
  return value.replace(/[&<>"]/g, character => escapes[character]);
}

export function webSocketOrigin(value) {
  if (!value) return '';
  const origin = URL.parse(value);
  const host = origin?.hostname ?? '';
  const dnsHost = host.endsWith('.') ? host.slice(0, -1) : host;
  const validHost = isIP(host.replace(/^\[(.+)\]$/, '$1')) || (dnsHost.length <= 253 &&
    dnsHost.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)));
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(host);
  if (!validHost || origin.origin !== value || !(origin.protocol === 'https:' || (loopback && origin.protocol === 'http:'))) {
    throw new Error('APP_ORIGIN must be an exact HTTPS origin, or an HTTP loopback origin.');
  }
  return value.replace(/^http/, 'ws');
}

function readText(env, key) {
  const value = env[key]?.trim() ?? '';
  if (/[\u0000-\u001f\u007f]/u.test(value)) throw new Error(key + ' must be a single line of text.');
  return escapeHtml(value);
}

function readLink(env, key, { allowMail = false } = {}) {
  const value = env[key];
  if (!value) return '';
  if (allowMail && /^mailto:[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$/u.test(value)) return escapeHtml(value);
  if (/^https:\/\//iu.test(value) && !/[\u0000-\u001f\u007f\s\\<>"']/u.test(value)) {
    const url = URL.parse(value);
    if (url?.protocol === 'https:' && url.hostname && !url.username && !url.password) {
      return escapeHtml(url.href);
    }
  }
  throw new Error(key + ' must be an absolute HTTPS URL' + (allowMail ? ' or a mailto address.' : '.'));
}

function externalLink(url, label) {
  return `<a href="${url}" target="_blank" rel="noreferrer">${label}</a>`;
}

function notice(terms, privacy, action, fallback) {
  const sentences = [];
  if (terms) sentences.push(action + ' you agree to the ' + externalLink(terms, 'Terms of Use') + '.');
  if (privacy) sentences.push('See ' + externalLink(privacy, 'Privacy and security') + ' for details.');
  if (sentences.length === 0) return fallback;
  sentences.push(terms && privacy ? '(Links open in new tabs.)' : '(Link opens in a new tab.)');
  return sentences.join(' ');
}

export function configureApp(template, source, env = process.env) {
  const parts = template.split('/*__APP_JS__*/');
  if (parts.length !== 2) throw new Error('Missing or duplicated app placeholder');
  const operator = readText(env, 'APP_OPERATOR_NAME');
  const terms = readLink(env, 'APP_TERMS_URL');
  const privacy = readLink(env, 'APP_PRIVACY_URL');
  const accessibility = readLink(env, 'APP_ACCESSIBILITY_URL', { allowMail: true });
  const notices = readLink(env, 'APP_NOTICES_URL');
  const credit = readText(env, 'APP_CREDIT');
  const creditUrl = readLink(env, 'APP_CREDIT_URL');
  if (creditUrl && !credit) throw new Error('APP_CREDIT_URL requires APP_CREDIT.');
  const links = [
    terms && externalLink(terms, 'Terms of Use (new tab)'),
    privacy && externalLink(privacy, 'Privacy Notice (new tab)'),
    notices ? externalLink(notices, 'Third-party notices (new tab)') : '<a href="#third-party-notices">Third-party notices</a>',
    accessibility && (accessibility.startsWith('mailto:')
      ? `<a href="${accessibility}">Accessibility help (email)</a>`
      : externalLink(accessibility, 'Accessibility help (new tab)'))
  ].filter(Boolean);
  const values = {
    APP_TRANSCRIPT_NOTICE: (operator || 'This service') + ' does not store conversation transcripts.',
    APP_START_NOTICE: notice(terms, privacy, 'By creating an invitation,', 'Share your invitation privately with the person you want to join.'),
    APP_JOIN_NOTICE: notice(terms, privacy, 'By joining this conversation,', 'Join using an invitation from the person you want to talk to.'),
    APP_FOOTER_LINKS: links.join('\n        '),
    APP_FOOTER_CREDIT: credit ? '<p>' + (creditUrl ? externalLink(creditUrl, credit + ' (new tab)') : credit) + '</p>' : ''
  };
  return parts.map(part => part.replace(/<!-- (APP_[A-Z_]+) -->/g, (marker, key) => {
    if (!Object.hasOwn(values, key)) throw new Error('Unrecognized app configuration placeholder ' + marker);
    return values[key];
  })).join(source);
}
