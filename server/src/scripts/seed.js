/**
 * `npm run seed`
 *
 * Loads the settings defaults, the template library, the Gulf country config and 200 sample
 * leads (with a realistic mix of branches, signals, phones, emails and websites), then creates
 * the first-message drafts the cockpit queue needs.
 *
 * It is safe to re-run: everything is upserted, so existing edits are not overwritten.
 */
import {
  GULF_COUNTRY_DEFAULTS,
  Lead,
  Message,
  Setting,
  isUsableEmail,
  isWhatsAppCapable,
} from '@lead-engine/shared';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { connectDatabase, disconnectDatabase } from '../db.js';
import { seedDefaultTemplates } from '../services/workspaceSetupService.js';
import { ensureWorkspace, findWorkspace } from '../services/workspaceService.js';

const PRODUCT_LINE = 'attendance, leave, staff records and payslip documents';
const QUESTION = 'Would a short call next week work?';


const CITIES = [
  { city: 'Dubai', country: 'AE', tz: 'Asia/Dubai', mobile: (d) => `+9715${d(8)}`, landline: (d) => `+9714${d(7)}` },
  { city: 'Abu Dhabi', country: 'AE', tz: 'Asia/Dubai', mobile: (d) => `+9715${d(8)}`, landline: (d) => `+9712${d(7)}` },
  { city: 'Sharjah', country: 'AE', tz: 'Asia/Dubai', mobile: (d) => `+9715${d(8)}`, landline: (d) => `+9716${d(7)}` },
  { city: 'Riyadh', country: 'SA', tz: 'Asia/Riyadh', mobile: (d) => `+9665${d(8)}`, landline: (d) => `+96611${d(7)}` },
  { city: 'Jeddah', country: 'SA', tz: 'Asia/Riyadh', mobile: (d) => `+9665${d(8)}`, landline: (d) => `+96612${d(7)}` },
  { city: 'Dammam', country: 'SA', tz: 'Asia/Riyadh', mobile: (d) => `+9665${d(8)}`, landline: (d) => `+96613${d(7)}` },
  { city: 'Doha', country: 'QA', tz: 'Asia/Qatar', mobile: (d) => `+9745${d(7)}`, landline: (d) => `+9744${d(7)}` },
  { city: 'Kuwait City', country: 'KW', tz: 'Asia/Kuwait', mobile: (d) => `+9655${d(7)}`, landline: (d) => `+9652${d(7)}` },
  { city: 'Muscat', country: 'OM', tz: 'Asia/Muscat', mobile: (d) => `+9689${d(7)}`, landline: (d) => `+9682${d(7)}` },
  { city: 'Manama', country: 'BH', tz: 'Asia/Bahrain', mobile: (d) => `+9733${d(7)}`, landline: (d) => `+9731${d(7)}` },
  { city: 'Bengaluru', country: 'IN', tz: 'Asia/Kolkata', mobile: (d) => `+9198${d(8)}`, landline: (d) => `+9180${d(8)}` },
  { city: 'Karachi', country: 'PK', tz: 'Asia/Karachi', mobile: (d) => `+923${d(9)}`, landline: (d) => `+9221${d(8)}` },
  { city: 'Cairo', country: 'EG', tz: 'Africa/Cairo', mobile: (d) => `+2010${d(8)}`, landline: (d) => `+202${d(8)}` },
  { city: 'London', country: 'GB', tz: 'Europe/London', mobile: (d) => `+447${d(9)}`, landline: (d) => `+4420${d(8)}` },
];

const INDUSTRIES = [
  { key: 'construction', suffix: 'Construction', shift: true },
  { key: 'facilities and cleaning', suffix: 'Facilities Management', shift: true },
  { key: 'security services', suffix: 'Security Services', shift: true },
  { key: 'logistics', suffix: 'Logistics', shift: true },
  { key: 'restaurants and hospitality', suffix: 'Restaurants', shift: true },
  { key: 'retail', suffix: 'Trading', shift: true },
  { key: 'clinics', suffix: 'Clinic', shift: false },
  { key: 'staffing agency', suffix: 'Staffing', shift: true },
  { key: 'schools and training', suffix: 'Academy', shift: false },
  { key: 'real estate', suffix: 'Real Estate', shift: false },
];

const BASE_NAMES = [
  'Al Noor',
  'Gulf Star',
  'Emirates Prime',
  'Desert Rose',
  'Falcon',
  'Al Safa',
  'Blue Horizon',
  'Golden Sands',
  'Al Reem',
  'Crescent',
  'Pioneer',
  'Oasis',
  'Al Manara',
  'Marina',
  'Pearl',
  'Silver Line',
  'Al Faisal',
  'Cedar',
  'Delta',
  'Alpha',
];

const FIRST_NAMES = ['Ahmed', 'Sara', 'Omar', 'Layla', 'Yusuf', 'Mariam', 'Hassan', 'Noor', 'Khalid', 'Fatima'];
const SIZE_HINTS = ['small', 'medium', 'large', 'unknown'];
const BRANCHES = [0, 1, 2, 2, 3, 5];
const DUPLICATE_PHONE_INDEXES = [23, 77, 141];

function makeRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** Drops undefined keys so the driver never turns them into null (domain must stay absent). */
function compact(value) {
  if (Array.isArray(value)) return value.map(compact);
  if (value && typeof value === 'object' && typeof value.toHexString !== 'function' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [key, compact(entry)]),
    );
  }
  return value;
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function render(text, lead, settings) {
  if (!text) return text;
  const values = {
    name: lead.name,
    industry: lead.industry ?? '',
    city: lead.city ?? '',
    opener: '',
    productLine: PRODUCT_LINE,
    question: QUESTION,
    'sender.name': settings.sender?.name ?? 'Your name',
  };
  return text
    .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, key) => values[key] ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Builds the 200 sample leads, deterministically so re-runs produce the same list. */
function buildLeads(usedDomains) {
  const random = makeRandom(20261115);
  const digit = (count) => {
    let out = '';
    for (let index = 0; index < count; index += 1) out += Math.floor(random() * 10);
    return out;
  };

  const usedPhones = new Set();
  const uniquePhone = (generator) => {
    let phone = generator(digit);
    while (usedPhones.has(phone)) phone = generator(digit);
    usedPhones.add(phone);
    return phone;
  };

  const leads = [];
  for (let index = 0; index < 200; index += 1) {
    const industry = INDUSTRIES[index % INDUSTRIES.length];
    const base = BASE_NAMES[Math.floor(index / INDUSTRIES.length) % BASE_NAMES.length];
    const place = CITIES[(index * 3) % CITIES.length];
    const name = `${base} ${industry.suffix}`;

    let domain = `${slugify(name)}.com`;
    let suffix = 2;
    while (usedDomains.has(domain)) {
      domain = `${slugify(name)}-${suffix}.com`;
      suffix += 1;
    }

    const hasWebsite = index % 9 !== 0;
    const socialOnly = index % 17 === 0;
    if (hasWebsite) usedDomains.add(domain);

    const phones = [];
    if (index % 11 !== 0) {
      if (index % 5 !== 0) phones.push({ e164: uniquePhone(place.mobile), type: 'mobile', source: 'csv' });
      if (index % 3 === 0) phones.push({ e164: uniquePhone(place.landline), type: 'landline', source: 'csv' });
    }

    const emails = [];
    if (hasWebsite && !socialOnly && index % 7 !== 0) {
      const generic = index % 3 === 0;
      const address = generic
        ? `info@${domain}`
        : `${FIRST_NAMES[index % FIRST_NAMES.length].toLowerCase()}@${domain}`;
      emails.push({
        address,
        type: generic ? 'generic' : 'personal',
        mxOk: index % 23 !== 0,
        verified: index % 29 === 0 ? 'invalid' : index % 5 === 0 ? 'valid' : 'unknown',
        sourceUrl: `https://${domain}`,
      });
      if (!generic && index % 4 === 0) {
        emails.push({
          address: `info@${domain}`,
          type: 'generic',
          mxOk: true,
          verified: 'unknown',
          sourceUrl: `https://${domain}`,
        });
      }
    }

    const branches = BRANCHES[index % BRANCHES.length];
    const lead = {
      name,
      industry: industry.key,
      country: place.country,
      city: place.city,
      address: `${10 + (index % 80)} ${industry.suffix} Street, ${place.city}`,
      tz: place.tz,
      website: socialOnly ? `https://www.facebook.com/${slugify(name)}` : hasWebsite ? `https://www.${domain}` : undefined,
      domain: hasWebsite && !socialOnly ? domain : undefined,
      phones,
      emails,
      social: socialOnly ? { facebook: `https://www.facebook.com/${slugify(name)}` } : {},
      source: {
        type: 'csv',
        url: hasWebsite && !socialOnly ? `https://www.${domain}` : undefined,
        fetchedAt: new Date('2026-11-01T08:00:00Z'),
      },
      signals: {
        branches,
        hasCareersPage: index % 3 === 0,
        hiringHr: index % 4 === 0,
        shiftIndustry: industry.shift,
        sizeHint: SIZE_HINTS[index % SIZE_HINTS.length],
        languages: index % 6 === 0 ? ['en', 'ar'] : ['en'],
        excerpt:
          index % 4 === 0
            ? `${name} is hiring an HR coordinator for its ${place.city} offices and lists ${branches || 1} branches on its website.`
            : `${name} works in ${industry.key} in ${place.city} with ${branches || 1} branch locations and a small admin team.`,
      },
      enrichStatus: hasWebsite ? 'done' : 'pending',
      enrichRetries: 0,
      stage: 'new',
      tags: [],
      notes: undefined,
      optedOut: false,
    };

    if (DUPLICATE_PHONE_INDEXES.includes(index) && leads[index - 3]?.phones[0]) {
      // A few leads share a phone with an earlier one on purpose.
      lead.phones[0] = { ...leads[index - 3].phones[0] };
    }

    leads.push(lead);
  }
  return leads;
}

async function seedSettings(workspaceId) {
  let settings = await Setting.findOne({ workspaceId });
  if (!settings) {
    settings = new Setting({
      workspaceId,
      sender: {
        name: 'Your name',
        company: 'Your company',
        email: 'you@yourdomain.com',
        postalAddress: 'Your postal address',
        optOutLine: 'If you do not want further messages, reply STOP.',
        bookingUrl: '',
        websiteUrl: '',
      },
      dailyCaps: { whatsapp: 0, email: 10, linkedin: 20 },
      defaultTz: 'Asia/Dubai',
      sendWindow: { start: '09:30', end: '17:30' },
      countryConfig: [
        ...GULF_COUNTRY_DEFAULTS.map((entry) => ({ ...entry })),
        { country: 'IN', tz: 'Asia/Kolkata', workingDays: [1, 2, 3, 4, 5] },
        { country: 'PK', tz: 'Asia/Karachi', workingDays: [1, 2, 3, 4, 5] },
        { country: 'EG', tz: 'Africa/Cairo', workingDays: [0, 1, 2, 3, 4] },
        { country: 'GB', tz: 'Europe/London', workingDays: [1, 2, 3, 4, 5] },
      ],
      priorityCountries: ['AE', 'SA'],
      followUpDays: [3, 7, 14],
      linkedinNoteLimit: 200,
      undoSeconds: 30,
      minDaysBetweenContacts: 3,
      digest: { enabled: false, time: '08:00' },
    });
    await settings.save();
    return settings;
  }

  // Fill only what is still empty, so real edits are never overwritten.
  if (!settings.sender?.name) settings.sender.name = 'Your name';
  if (!settings.sender?.optOutLine) settings.sender.optOutLine = 'If you do not want further messages, reply STOP.';
  if (!settings.countryConfig?.length) settings.countryConfig = GULF_COUNTRY_DEFAULTS.map((entry) => ({ ...entry }));
  if (!settings.followUpDays?.length) settings.followUpDays = [3, 7, 14];
  await settings.save();
  return settings;
}

async function seedLeads(workspaceId) {
  const usedDomains = new Set(await Lead.distinct('domain', { workspaceId }));
  const leads = buildLeads(usedDomains);

  await Lead.bulkWrite(
    leads.map((lead) => ({
      updateOne: {
        filter: { workspaceId, name: lead.name, city: lead.city },
        update: { $setOnInsert: compact({ ...lead, workspaceId }) },
        upsert: true,
      },
    })),
  );

  return Lead.find({ workspaceId });
}

async function seedDrafts(leads, templates, settings, workspaceId) {
  const firstByChannel = new Map();
  for (const template of templates) {
    if (template.kind !== 'first') continue;
    if (!firstByChannel.has(template.channel)) firstByChannel.set(template.channel, template);
  }

  const operations = [];
  for (const lead of leads) {
    for (const channel of ['email', 'whatsapp']) {
      const template = firstByChannel.get(channel);
      if (!template) continue;
      if (channel === 'email' && !lead.emails.some(isUsableEmail)) continue;
      if (channel === 'whatsapp' && !isWhatsAppCapable(lead)) continue;

      operations.push({
        updateOne: {
          filter: { workspaceId, leadId: lead._id, channel, kind: 'first', step: 0, status: 'draft' },
          update: {
            $setOnInsert: compact({
              workspaceId,
              leadId: lead._id,
              channel,
              kind: 'first',
              step: 0,
              templateId: template._id,
              variant: template.variant,
              subject: channel === 'email' ? render(template.subject, lead, settings) : undefined,
              subjectAlternatives: [],
              body: render(template.body, lead, settings),
              language: 'en',
              generatedBy: 'template',
              status: 'draft',
              needsHumanReview: false,
            }),
          },
          upsert: true,
        },
      });
    }
  }

  if (operations.length) await Message.bulkWrite(operations);
  return Message.countDocuments({ workspaceId, status: 'draft' });
}

/**
 * Seeds an already connected database. Exported so the acceptance run can reuse it.
 * Without a workspace id it targets (or creates) the default workspace.
 */
export async function seedDatabase({
  workspaceId,
  workspaceName,
  ownerEmail,
  ownerFirebaseUid,
  ownerName,
} = {}) {
  const workspace = workspaceId
    ? await findWorkspace(workspaceId)
    : (
        await ensureWorkspace({
          name: workspaceName,
          ownerEmail,
          ownerFirebaseUid,
          ownerName,
        })
      ).workspace;

  const tenant = workspace._id;
  const settings = await seedSettings(tenant);
  const templates = await seedDefaultTemplates(tenant);
  const leads = await seedLeads(tenant);
  const drafts = await seedDrafts(leads, templates, settings, tenant);
  return { workspaceId: String(tenant), templates: templates.length, leads: leads.length, drafts };
}

async function main() {
  await connectDatabase(config().mongodbUri);
  const summary = await seedDatabase({
    workspaceId: process.env.WORKSPACE_ID,
    workspaceName: process.env.WORKSPACE_NAME,
    ownerEmail: process.env.WORKSPACE_OWNER_EMAIL,
    ownerFirebaseUid: process.env.WORKSPACE_OWNER_FIREBASE_UID,
    ownerName: process.env.WORKSPACE_OWNER_NAME,
  });
  console.log(
    `Seed complete for workspace ${summary.workspaceId}: ${summary.templates} active templates, ${summary.leads} leads, ${summary.drafts} first-message drafts.`,
  );
  await disconnectDatabase();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(async (error) => {
    console.error(`Seed failed: ${error.message}`);
    await disconnectDatabase().catch(() => {});
    process.exit(1);
  });
}
