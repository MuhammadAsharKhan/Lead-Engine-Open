import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Activity, Lead, Message, OptOut } from '@lead-engine/shared';
import { canMoveStage } from '../src/services/stageService.js';
import {
  clearDatabase,
  currentWorkspaceId,
  login,
  makeLead,
  makeMessage,
  seedQueueTemplates,
  seedSettings,
  startApi,
} from './support.js';

let app;
let agent;

beforeAll(async () => {
  app = await startApi();
});

beforeEach(async () => {
  await clearDatabase();
  await seedSettings();
  await seedQueueTemplates();
  ({ agent } = await login(app));
});

const createLead = (body) => agent.post('/api/leads').send(body);
const importCsv = (body) => agent.post('/api/leads/import').send(body);

describe('domain rule and duplicates', () => {
  it('saves two leads that only have Facebook links', async () => {
    const first = await createLead({ name: 'FB One', website: 'https://www.facebook.com/fb-one' });
    const second = await createLead({ name: 'FB Two', website: 'https://www.facebook.com/fb-two' });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body.data.lead.domain).toBeUndefined();
    expect(first.body.data.lead.social.facebook).toBe('https://www.facebook.com/fb-one');
    expect(second.body.data.lead.domain).toBeUndefined();
  });

  it('rejects a second lead with the same real domain', async () => {
    const first = await createLead({ name: 'Domain One', website: 'https://acme-construction.com' });
    const second = await createLead({
      name: 'Domain Two',
      website: 'https://www.acme-construction.com/contact-us',
    });

    expect(first.status).toBe(201);
    expect(first.body.data.lead.domain).toBe('acme-construction.com');
    expect(second.status).toBe(409);
    expect(second.body.message).toContain('Duplicate lead');
  });

  it('re-derives the domain when the website changes', async () => {
    const created = await createLead({ name: 'Repoint Co', website: 'https://old-site.com' });
    const id = created.body.data.lead._id;

    const patched = await agent
      .patch(`/api/leads/${id}`)
      
      .send({ website: 'https://www.new-site.com/contact' });

    expect(patched.status).toBe(200);
    expect(patched.body.data.lead.domain).toBe('new-site.com');
    expect((await Lead.findById(id)).domain).toBe('new-site.com');
  });

  it('refuses a patch that would take another lead domain', async () => {
    await createLead({ name: 'Owner Co', website: 'https://taken-domain.com' });
    const mover = await createLead({ name: 'Mover Co', website: 'https://mover-domain.com' });

    const patched = await agent
      .patch(`/api/leads/${mover.body.data.lead._id}`)
      
      .send({ website: 'https://taken-domain.com' });

    expect(patched.status).toBe(409);
    expect((await Lead.findById(mover.body.data.lead._id)).domain).toBe('mover-domain.com');
  });

  it('moves a blocked host into social and unsets the domain', async () => {
    const created = await createLead({
      name: 'Social Mover',
      website: 'https://social-mover.com',
      social: { linkedin: 'https://www.linkedin.com/company/social-mover' },
    });
    const id = created.body.data.lead._id;

    const patched = await agent
      .patch(`/api/leads/${id}`)
      
      .send({ website: 'https://www.facebook.com/social-mover' });

    expect(patched.status).toBe(200);
    expect(patched.body.data.lead.domain).toBeUndefined();
    expect(patched.body.data.lead.social.facebook).toBe('https://www.facebook.com/social-mover');
    expect(patched.body.data.lead.social.linkedin).toBe('https://www.linkedin.com/company/social-mover');

    const stored = await Lead.findById(id);
    expect(stored.domain).toBeUndefined();
    expect(await Lead.countDocuments({ _id: id, domain: { $exists: false } })).toBe(1);
    expect(await Lead.countDocuments({ domain: { $type: 'null' } })).toBe(0);
  });

  it('never stores a null domain and clears it when the website is removed', async () => {
    const created = await createLead({ name: 'Clear Me', website: 'https://clear-me.com' });
    const id = created.body.data.lead._id;

    const patched = await agent
      .patch(`/api/leads/${id}`)
      
      .send({ website: '' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.lead.domain).toBeUndefined();
    expect(await Lead.countDocuments({ _id: id, domain: { $exists: false } })).toBe(1);
    expect(await Lead.countDocuments({ domain: { $type: 'null' } })).toBe(0);
  });

  it('lets two leads share the absence of a domain', async () => {
    const first = await createLead({ name: 'No Site One' });
    const second = await createLead({ name: 'No Site Two' });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await Lead.countDocuments({ domain: { $exists: false } })).toBe(2);
    expect(await Lead.countDocuments({ domain: { $type: 'null' } })).toBe(0);
  });
});

describe('opt-outs', () => {
  it('refuses to create a lead whose email is opted out', async () => {
    await OptOut.create({ workspaceId: currentWorkspaceId(), type: 'email', value: 'stop@example.com' });
    const response = await createLead({ name: 'Opted Out Co', emails: [{ address: 'stop@example.com' }] });
    expect(response.status).toBe(409);
    expect(response.body.message).toContain('opted out');
  });

  it('hides existing leads when an opt-out is added by hand', async () => {
    const lead = await makeLead({ emails: [{ address: 'later@example.com', verified: 'unknown', mxOk: true }] });
    const response = await agent
      .post('/api/optouts')
      
      .send({ type: 'email', value: 'later@example.com', reason: 'asked by email' });
    expect(response.status).toBe(201);
    expect(response.body.data.hiddenLeads).toBe(1);

    const saved = await Lead.findById(lead._id);
    expect(saved.optedOut).toBe(true);
    const list = await agent.get('/api/leads');
    expect(list.body.data.total).toBe(0);
  });
});

describe('CSV import', () => {
  const csv = [
    'name,email,phone,website,city,country,industry',
    'Acme One,info@acme-one.com,+971501111111,https://acme-one.com,Dubai,AE,construction',
    'Acme Two,info@acme-two.com,+971502222222,https://acme-two.com,Dubai,AE,construction',
  ].join('\n');

  it('reports a dry run without writing anything', async () => {
    const response = await importCsv({ csv, dryRun: true });
    expect(response.status).toBe(200);
    expect(response.body.data.dryRun).toBe(true);
    expect(response.body.data.imported).toBe(2);
    expect(await Lead.countDocuments()).toBe(0);
  });

  it('imports rows, then skips them as duplicates on a second run', async () => {
    const first = await importCsv({ csv });
    expect(first.status).toBe(200);
    expect(first.body.data.imported).toBe(2);
    expect(await Lead.countDocuments()).toBe(2);

    const imported = await Lead.findOne({ name: 'Acme One' });
    expect(imported.domain).toBe('acme-one.com');
    expect(imported.phones[0].e164).toBe('+971501111111');
    expect(imported.phones[0].type).toBe('mobile');

    const second = await importCsv({ csv });
    expect(second.body.data.imported).toBe(0);
    expect(second.body.data.skipped).toHaveLength(2);
    expect(await Lead.countDocuments()).toBe(2);
  });

  it('reports row level errors and imports the good rows', async () => {
    const mixed = [
      'name,email,phone',
      ',missing-name@example.com,+971501111112',
      'Bad Email,not-an-email,+971501111113',
      'Good One,info@good-one.com,+971501111114',
    ].join('\n');

    const response = await importCsv({ csv: mixed });
    expect(response.status).toBe(200);
    expect(response.body.data.errors).toHaveLength(2);
    expect(response.body.data.errors[0].row).toBe(2);
    expect(response.body.data.errors[1].message).toContain('Invalid email');
    expect(response.body.data.imported).toBe(1);
  });

  it('sends a blocked host to social instead of domain', async () => {
    const response = await importCsv({ csv: 'name,website\nSocial Co,https://www.facebook.com/social-co' });
    expect(response.body.data.imported).toBe(1);

    const imported = await Lead.findOne({ name: 'Social Co' });
    expect(imported.domain).toBeUndefined();
    expect(imported.social.facebook).toBe('https://www.facebook.com/social-co');
  });

  it('skips opted-out rows', async () => {
    await OptOut.create({ workspaceId: currentWorkspaceId(), type: 'email', value: 'blocked@example.com' });
    const response = await importCsv({
      csv: 'name,email\nBlocked Co,blocked@example.com\nFine Co,fine@example.com',
    });
    expect(response.body.data.imported).toBe(1);
    expect(response.body.data.skipped[0].reason).toContain('opted out');
  });

  it('skips rows whose domain was marked do not contact', async () => {
    const lead = await makeLead({ name: 'Blocked Domain Co', domain: 'blocked-domain.com', stage: 'contacted' });
    await agent
      .post(`/api/leads/${lead._id}/stage`)
      
      .send({ stage: 'do_not_contact' });

    const response = await importCsv({
      csv: 'name,website\nNew Co,https://blocked-domain.com',
    });
    expect(response.body.data.imported).toBe(0);
    expect(response.body.data.skipped[0].reason).toContain('opted out');
  });

  it('rejects an empty CSV body', async () => {
    const response = await importCsv({ csv: '' });
    expect(response.status).toBe(400);
  });
});

describe('export', () => {
  it('returns the filtered view as CSV', async () => {
    await makeLead({ name: 'Export Me' });
    const response = await agent.get('/api/leads/export');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.text.split('\n')[0]).toContain('name');
    expect(response.text).toContain('Export Me');
  });
});

describe('merge', () => {
  it('moves contacts to the kept lead and deletes the other', async () => {
    const keep = await makeLead({
      name: 'Keep Co',
      emails: [{ address: 'keep@keep.com', verified: 'unknown', mxOk: true }],
      phones: [{ e164: '+971501110001', type: 'mobile' }],
      tags: ['big'],
    });
    const drop = await makeLead({
      name: 'Drop Co',
      emails: [{ address: 'drop@drop.com', verified: 'unknown', mxOk: true }],
      phones: [{ e164: '+971501110002', type: 'mobile' }],
      tags: ['hiring'],
    });

    const response = await agent
      .post('/api/leads/merge')
      
      .send({ leadId: String(keep._id), mergeLeadId: String(drop._id) });

    expect(response.status).toBe(200);
    expect(response.body.data.lead.emails).toHaveLength(2);
    expect(response.body.data.lead.phones).toHaveLength(2);
    expect(response.body.data.lead.tags.sort()).toEqual(['big', 'hiring']);
    expect(await Lead.findById(drop._id)).toBeNull();
  });
});

describe('bounced email', () => {
  it('marks the address invalid and tags the lead when nothing usable is left', async () => {
    const twoEmails = await makeLead({
      emails: [
        { address: 'first@example.com', verified: 'unknown', mxOk: true },
        { address: 'second@example.com', verified: 'unknown', mxOk: true },
      ],
    });
    const first = await agent
      .post('/api/emails/bounced')
      
      .send({ leadId: String(twoEmails._id), address: 'first@example.com' });
    expect(first.status).toBe(200);

    const saved = await Lead.findById(twoEmails._id);
    const bounced = saved.emails.find((email) => email.address === 'first@example.com');
    expect(bounced.verified).toBe('invalid');
    expect(bounced.bouncedAt).toBeTruthy();
    expect(saved.tags).not.toContain('bounced');
    expect(await Activity.countDocuments({ leadId: twoEmails._id, type: 'bounce' })).toBe(1);

    const solo = await makeLead({ emails: [{ address: 'solo@example.com', verified: 'unknown', mxOk: true }] });
    const second = await agent
      .post('/api/emails/bounced')
      
      .send({ leadId: String(solo._id), address: 'solo@example.com' });
    expect(second.body.data.tagged).toBe(true);
    expect((await Lead.findById(solo._id)).tags).toContain('bounced');
  });

  it('answers 404 for an address that is not on the lead', async () => {
    const lead = await makeLead();
    const response = await agent
      .post('/api/emails/bounced')
      
      .send({ leadId: String(lead._id), address: 'other@example.com' });
    expect(response.status).toBe(404);
  });
});

describe('stage rules', () => {
  it('allows automatic forward moves and terminal stages only', () => {
    expect(canMoveStage('new', 'contacted')).toBe(true);
    expect(canMoveStage('contacted', 'replied')).toBe(true);
    expect(canMoveStage('contacted', 'new')).toBe(false);
    expect(canMoveStage('won', 'replied')).toBe(false);
    expect(canMoveStage('contacted', 'lost')).toBe(true);
    expect(canMoveStage('new', 'nurture')).toBe(true);
    expect(canMoveStage('nurture', 'replied')).toBe(true);
    expect(canMoveStage('contacted', 'new', { manual: true })).toBe(true);
  });

  it('lets the operator set any stage by hand', async () => {
    const lead = await makeLead({ stage: 'contacted' });
    const response = await agent
      .post(`/api/leads/${lead._id}/stage`)
      
      .send({ stage: 'new' });
    expect(response.status).toBe(200);
    expect(response.body.data.lead.stage).toBe('new');
    expect(await Activity.countDocuments({ leadId: lead._id, type: 'stage_change' })).toBe(1);
  });
});

describe('skip and snooze', () => {
  it('sets nextActionAt and removes the lead from the queue', async () => {
    const lead = await makeLead();
    const before = await agent.get('/api/cockpit/queue?mode=new&channel=email');
    expect(before.body.data.total).toBe(1);

    const response = await agent.post(`/api/leads/${lead._id}/skip`).send({ days: 3 });
    expect(response.status).toBe(200);
    expect(response.body.data.lead.nextActionAt).toBeTruthy();

    const after = await agent.get('/api/cockpit/queue?mode=new&channel=email');
    expect(after.body.data.total).toBe(0);
  });
});

describe('delete all leads', () => {
  it('removes every lead with its messages and activities, and keeps opt-outs', async () => {
    const first = await makeLead();
    const second = await makeLead({ stage: 'contacted' });
    await makeMessage(first);
    await agent.post(`/api/leads/${second._id}/stage`).send({ stage: 'lost' });
    await OptOut.create({
      workspaceId: currentWorkspaceId(),
      type: 'email',
      value: 'stop@example.com',
      reason: 'manual',
    });

    const response = await agent.delete('/api/leads').send({});

    expect(response.status).toBe(200);
    expect(response.body.data.deleted).toBe(2);
    expect(await Lead.countDocuments({})).toBe(0);
    expect(await Message.countDocuments({})).toBe(0);
    expect(await Activity.countDocuments({})).toBe(0);
    expect(await OptOut.countDocuments({ value: 'stop@example.com' })).toBe(1);
  });
});
