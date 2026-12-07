import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const SITE_COUNT = 30;
/** Every site is its own host (127.0.0.N), so each one has a real, distinct domain. */
export const HOST_PREFIX = '127.0.0.';
export const ROBOTS_FORBIDDEN = 'User-agent: *\nDisallow: /\n';
export const ROBOTS_CONTACT_FORBIDDEN = 'User-agent: *\nDisallow: /contact/\n';
export const ROBOTS_ALLOW_ALL = 'User-agent: *\nAllow: /\n';

/** Thirty distinct businesses, so no two mock sites can be confused by name alone. */
export const SITE_NAMES = [
  'Al Noor Clinic',
  'Desert Rose Dental',
  'Falcon Optics',
  'Gulf Star Pharmacy',
  'Emirates Prime Lab',
  'Oasis Physio',
  'Pearl Diagnostics',
  'Cedar Medical',
  'Marina Health',
  'Sunrise Pediatrics',
  'Blue Palm Clinic',
  'Golden Sands Hospital',
  'Crescent Care',
  'Mirage Medical',
  'Sahara Wellness',
  'Oasis Dental',
  'Harbour Clinic',
  'Falcon Medical',
  'Rosewood Health',
  'Jasmine Clinic',
  'Nakheel Medical',
  'Zayed Clinic',
  'Meadow Health',
  'Silver Line Clinic',
  'Crystal Care',
  'Dune Medical',
  'Palm Grove Clinic',
  'Amber Health',
  'Coral Clinic',
  'Lighthouse Medical',
];

export function siteName(index) {
  return SITE_NAMES[(index - 1) % SITE_NAMES.length];
}

export function siteEmail(index) {
  return `info@mock-clinic-${index}.example`;
}

export function sitePhone(index) {
  return `+971 50 100 ${String(index).padStart(4, '0')}`;
}

export function siteHost(index) {
  return `${HOST_PREFIX}${index}`;
}

function html({ title, body, links = [] }) {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>${title}</title></head>
  <body>
    <h1>${title}</h1>
    ${body}
    <ul>${links.map((link) => `<li><a href="${link.href}">${link.text}</a></li>`).join('')}</ul>
  </body>
</html>`;
}

export function siteHome(index) {
  const obfuscated = index % 5 === 0;
  const email = obfuscated
    ? `Email: info [at] mock-clinic-${index} [dot] example`
    : `<a href="mailto:${siteEmail(index)}">${siteEmail(index)}</a>`;
  const branches = index % 3 === 0 ? '6 branches' : '2 branches';
  return html({
    title: siteName(index),
    body: `<p>${siteName(index)} cares for families in Dubai with ${branches}.</p>
    <p>Our nurses work night shifts and the clinic answers the phone 24/7.</p>
    <p>${email}</p>
    <p>Phone ${sitePhone(index)}</p>`,
    links: [
      { href: '/contact/', text: 'Contact' },
      { href: '/careers/', text: 'Careers' },
      { href: 'https://www.facebook.com/mockclinic', text: 'Facebook' },
    ],
  });
}

export function siteContact(index) {
  return html({
    title: `${siteName(index)} contact`,
    body: `<p>Visit us at ${index} Al Wasl Road, Dubai.</p>
    <p>Reception: hr@mock-clinic-${index}.example</p>
    <p>Phone ${sitePhone(index)}</p>`,
  });
}

export function siteCareers(index) {
  return html({
    title: `${siteName(index)} careers`,
    body: `<p>We are hiring an HR manager and two timekeepers.</p>
    <p>Rotating shifts with night shift allowances.</p>`,
  });
}

/** One site's server: home, contact, careers and its own robots.txt. */
export function createSiteServer(index) {
  const robots =
    index === 13 ? ROBOTS_FORBIDDEN : index === 29 ? ROBOTS_CONTACT_FORBIDDEN : ROBOTS_ALLOW_ALL;

  return http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? siteHost(index)}`);

    if (url.pathname === '/robots.txt') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end(robots);
      return;
    }

    const page =
      url.pathname === '/' || url.pathname === ''
        ? siteHome(index)
        : url.pathname === '/contact' || url.pathname === '/contact/'
          ? siteContact(index)
          : url.pathname === '/careers' || url.pathname === '/careers/'
            ? siteCareers(index)
            : null;

    if (!page) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('Not found');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(page);
  });
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

/** Starts all 30 sites; each listens on its own loopback address. */
export async function startMockSites({ port = 0, count = SITE_COUNT } = {}) {
  const sites = [];
  for (let index = 1; index <= count; index += 1) {
    const server = createSiteServer(index);
    const actualPort = await listen(server, port, siteHost(index));
    sites.push({
      index,
      port: actualPort,
      url: `http://${siteHost(index)}:${actualPort}`,
      close: () => new Promise((resolve) => server.close(resolve)),
    });
  }
  return {
    sites,
    close: async () => {
      for (const site of sites) await site.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? 4517);
  startMockSites({ port }).then((mock) => {
    console.log(`Mock sites listening on ${HOST_PREFIX}1..${SITE_COUNT} port ${mock.sites[0].port}`);
  });
}
