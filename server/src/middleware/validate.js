import { badRequest } from '../errors.js';

/** Parses `data` with a zod schema, or throws a 400 with the first problem in plain words. */
export function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    throw badRequest(issue?.message && !issue.message.startsWith('Invalid input') ? issue.message : 'Some fields are missing or invalid.');
  }
  return result.data;
}

export function idParam(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw badRequest('Invalid id.');
  return id;
}
