import { NextResponse } from 'next/server';
import { AppError } from './errors';
import { currentUser, type SessionUser } from './auth';

/** Wrap a route handler: JSON out, AppErrors mapped to HTTP status codes. */
export async function handle(fn: () => unknown | Promise<unknown>) {
  try {
    return NextResponse.json(await fn());
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error(e);
    return NextResponse.json({ error: (e as Error).message }, { status });
  }
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new AppError('Invalid request body');
  }
}

export async function requireUser(): Promise<SessionUser> {
  const me = await currentUser();
  if (!me) throw new AppError('Please log in first.', 401);
  return me;
}

/** Origin of the current request, e.g. http://localhost:3000 (used in the seal text of Word files). */
export function originOf(req: Request): string {
  const h = req.headers;
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto = h.get('x-forwarded-proto') ?? new URL(req.url).protocol.replace(':', '');
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

export type Ctx<P> = { params: Promise<P> };
