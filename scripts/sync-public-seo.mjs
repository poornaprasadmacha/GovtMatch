import fs from 'node:fs';
import path from 'node:path';
import { escapeHtml, publicShellFooter, publicShellHeader } from '../functions/_shared/ssr.js';
import { SITE_URL } from '../functions/_shared/seoCatalog.js';

// These files are the public static routes. Keep their copy and metadata in sync.
const pages = [
  ['index.html', '/', 'GovtMatch | Government Jobs in India', 'Explore Indian government recruitment notifications, eligibility details and official application links on GovtMatch.'],
  ['about.html', '/about', 'About GovtMatch | GovtMatch', 'Learn about GovtMatch, an independent platform for government recruitment information and eligibility assistance.'],
  ['contact.html', '/contact', 'Contact GovtMatch', 'Contact GovtMatch for support, membership queries, data requests or corrections to recruitment information.'],
  ['help.html', '/help', 'Help and Support | GovtMatch', 'Understand GovtMatch eligibility statuses and find help with your account and recruitment information.'],
  ['privacy.html', '/privacy', 'Privacy Policy | GovtMatch', 'Read how GovtMatch collects and uses personal information, manages email consent and handles account deletion.'],
  ['terms.html', '/terms', 'Terms and Conditions | GovtMatch', 'Read the terms for using GovtMatch, including membership and eligibility information.'],
  ['refund.html', '/refund', 'Refund and Cancellation Policy | GovtMatch', 'Read the GovtMatch policy for membership refunds and cancellations.'],
  ['disclaimer.html', '/disclaimer', 'Independent Platform Disclaimer | GovtMatch', 'Read the GovtMatch disclaimer and learn about its independence from government recruiting authorities.'],
  ['pricing.html', '/pricing', 'GovtMatch Premium Membership | GovtMatch', 'Explore GovtMatch Premium membership, its annual price, job alerts and eligibility features.'],
];

for (const [file, route, title, description] of pages) {
  const filename = path.resolve('public', file);
  let html = fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n');
  html = html.replace(/<!-- public-seo:start -->[\s\S]*?<!-- public-seo:end -->\s*/g, '');
  html = html.replace(/<title>[\s\S]*?<\/title>\s*/gi, '');
  html = html.replace(/<meta\s+(?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"[^>]*>\s*/gi, '');
  html = html.replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '');
  const url = SITE_URL + route;
  const image = SITE_URL + '/assets/icons/icon-512.png';
  const seo = [
    '<!-- public-seo:start -->',
    '<title>' + escapeHtml(title) + '</title>',
    '<meta name="description" content="' + escapeHtml(description) + '">',
    '<link rel="canonical" href="' + escapeHtml(url) + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="GovtMatch">',
    '<meta property="og:title" content="' + escapeHtml(title) + '">',
    '<meta property="og:description" content="' + escapeHtml(description) + '">',
    '<meta property="og:url" content="' + escapeHtml(url) + '">',
    '<meta property="og:image" content="' + image + '">',
    '<meta name="twitter:card" content="summary">',
    '<meta name="twitter:title" content="' + escapeHtml(title) + '">',
    '<meta name="twitter:description" content="' + escapeHtml(description) + '">',
    '<meta name="twitter:image" content="' + image + '">',
    '<!-- public-seo:end -->',
  ].join('\n  ');
  html = html.replace('</head>', '  ' + seo + '\n</head>');
  html = html.replace(/<header id="site-header"[^>]*>[\s\S]*?<\/header>/, '<header id="site-header" class="site-header">' + publicShellHeader(route) + '</header>');
  html = html.replace(/<footer id="site-footer"[^>]*>[\s\S]*?<\/footer>/, '<footer id="site-footer" class="site-footer">' + publicShellFooter() + '</footer>');
  if (!html.includes('class="skip-link"')) html = html.replace('<body>', '<body>\n  <a href="#main-content" class="skip-link">Skip to main content</a>');
  if (!/<main\b[^>]*\bid="main-content"/.test(html)) html = html.replace('<main ', '<main id="main-content" ');
  fs.writeFileSync(filename, html);
}
console.log('Updated public page metadata and navigation.');

// Static fallbacks must never be indexed as private pages or empty SSR shells.
const noindexFiles = [
  '404.html', 'job.html', 'jobs.html', 'updates.html', 'login.html', 'signup.html',
  'dashboard.html', 'eligible-jobs.html', 'onboarding.html', 'profile.html',
  'saved-jobs.html', 'applications.html', 'calendar.html', 'preferences.html',
  'membership.html', 'payments.html', 'payment-success.html', 'payment-failed.html',
  'my-exam-scores.html',
  ...fs.readdirSync('public/admin').filter((file) => file.endsWith('.html')).map((file) => 'admin/' + file),
];
for (const file of noindexFiles) {
  const filename = path.resolve('public', file);
  let html = fs.readFileSync(filename, 'utf8');
  if (!/<meta\s+name="robots"/i.test(html)) {
    html = html.replace('</head>', '  <meta name="robots" content="noindex, nofollow">\n</head>');
    fs.writeFileSync(filename, html);
  }
}
