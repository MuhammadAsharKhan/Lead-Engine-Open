import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import pinoHttp from 'pino-http';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './http.js';
import { createVerifyFirebaseToken } from './middleware/verifyFirebaseToken.js';
import { createActivitiesRouter } from './routes/activities.routes.js';
import { createAdminRouter } from './routes/admin.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createCockpitRouter } from './routes/cockpit.routes.js';
import { createEmailsRouter } from './routes/emails.routes.js';
import { createLeadsRouter } from './routes/leads.routes.js';
import { createMessagesRouter } from './routes/messages.routes.js';
import { createOptOutsRouter } from './routes/optouts.routes.js';
import { createSettingsRouter } from './routes/settings.routes.js';
import { createStatsRouter } from './routes/stats.routes.js';
import { createTasksRouter } from './routes/tasks.routes.js';
import { createTemplatesRouter } from './routes/templates.routes.js';
import { createTodayRouter } from './routes/today.routes.js';
import { createWebhooksRouter } from './routes/webhooks.routes.js';
import { createWorkspaceRouter } from './routes/workspace.routes.js';

export function createApp({ verifyIdToken } = {}) {
  const app = express();
  const env = config();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.dashboardOrigin }));
  app.use(
    express.json({
      limit: '1mb',
      // The webhook signs the raw bytes, so keep a copy before Express parses them.
      verify: (req, _res, buffer) => {
        if (req.originalUrl.startsWith('/api/webhooks/')) req.rawBody = buffer;
      },
    }),
  );
  app.use(
    pinoHttp({
      enabled: env.nodeEnv !== 'test',
      // Actions and ids only: never bodies, cookies or secrets.
      serializers: {
        req: (req) => ({ method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      redact: ['req.headers.authorization'],
    }),
  );

  // Health reflects the database, so a host or tunnel check fails when Mongo is gone.
  app.get('/api/health', (_req, res) => {
    const up = mongoose.connection.readyState === 1;
    const data = {
      status: up ? 'ok' : 'degraded',
      database: up ? 'up' : 'down',
      time: new Date().toISOString(),
    };
    res.status(up ? 200 : 503).json(up ? { success: true, data } : { success: false, message: 'Database is not connected', data });
  });

  // Cal.com cannot log in: the signature check inside is the gate (DOC-3 sections 5 and 7).
  app.use('/api/webhooks', createWebhooksRouter());

  const api = express.Router();
  api.use(createVerifyFirebaseToken(verifyIdToken));
  api.use('/auth', createAuthRouter());
  api.use('/workspace', createWorkspaceRouter());
  api.use('/leads', createLeadsRouter());
  api.use('/messages', createMessagesRouter());
  api.use('/tasks', createTasksRouter());
  api.use('/templates', createTemplatesRouter());
  api.use('/settings', createSettingsRouter());
  api.use('/optouts', createOptOutsRouter());
  api.use('/cockpit', createCockpitRouter());
  api.use('/today', createTodayRouter());
  api.use('/stats', createStatsRouter());
  api.use('/admin', createAdminRouter());
  api.use('/activities', createActivitiesRouter());
  api.use('/emails', createEmailsRouter());
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
