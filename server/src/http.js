import mongoose from 'mongoose';
import { ZodError } from 'zod';

/** An error the API turns into a JSON response with a real status code. */
export class HttpError extends Error {
  constructor(status, message, problems) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.problems = problems;
  }
}

export function httpError(status, message, problems) {
  return new HttpError(status, message, problems);
}

/** Wraps an async route so a rejection reaches the error handler instead of hanging. */
export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function formatIssues(error) {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

function parseWith(schema, value, label) {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    throw httpError(400, `Invalid ${label}`, formatIssues(result.error));
  }
  return result.data;
}

export const parseBody = (schema, req) => parseWith(schema, req.body, 'request body');
export const parseQuery = (schema, req) => parseWith(schema, req.query, 'query');
export const parseParams = (schema, req) => parseWith(schema, req.params, 'parameters');

export function notFoundHandler(_req, res) {
  res.status(404).json({ success: false, message: 'Not found' });
}

/** Central error handler. Never leaks stack traces or internals to the client. */
export function errorHandler(error, req, res, _next) {
  if (error instanceof ZodError) {
    return res.status(400).json({ success: false, message: 'Invalid request', problems: formatIssues(error) });
  }
  if (error instanceof HttpError) {
    const body = { success: false, message: error.message };
    if (error.problems) body.problems = error.problems;
    return res.status(error.status).json(body);
  }
  if (error instanceof mongoose.Error.ValidationError) {
    return res.status(422).json({
      success: false,
      message: 'Validation failed',
      problems: Object.values(error.errors).map((issue) => ({ path: issue.path, message: issue.message })),
    });
  }
  if (error instanceof mongoose.Error.CastError) {
    return res.status(400).json({ success: false, message: 'Invalid id' });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ success: false, message: 'Duplicate value' });
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Malformed JSON body' });
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'Request body too large' });
  }
  if (error?.name === 'MulterError') {
    return res.status(400).json({ success: false, message: error.message });
  }

  req.log?.error({ err: error }, 'unhandled request error');
  return res.status(500).json({ success: false, message: 'Internal server error' });
}
