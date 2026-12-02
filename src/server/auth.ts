import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { adminUsers, userProfiles, users } from '../db/schema.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
const getTokenSecret = () => process.env.AUTH_TOKEN_SECRET || EPHEMERAL_SECRET;

const INITIAL_SUPER_ADMIN_EMAILS = new Set(
  [
    'bishttech23@gmail.com',
    process.env.ADMIN_BOOTSTRAP_EMAIL || '',
  ]
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  emailVerified: boolean;
  status: string;
  authProvider: string;
  fullName: string;
  isAdmin: boolean;
  adminRole: string | null;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

interface CustomTokenPayload {
  uid: string;
  userId: number;
  email: string;
  exp: number;
}

export function signSessionToken(payload: Omit<CustomTokenPayload, 'exp'>): string {
  const fullPayload: CustomTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7, // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encoded)
    .digest('base64url');
  return `cm.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): CustomTokenPayload | null {
  if (!token.startsWith('cm.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as CustomTokenPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function ensureAdminForBootstrapEmail(userId: number, email: string): Promise<void> {
  if (!INITIAL_SUPER_ADMIN_EMAILS.has(email.toLowerCase())) return;
  try {
    await db
      .insert(adminUsers)
      .values({
        userId,
        role: 'super_admin',
        permissionsJson: JSON.stringify(['*']),
      })
      .onConflictDoNothing({ target: adminUsers.userId });
  } catch (error) {
    console.error('Failed ensuring bootstrap admin role:', error);
  }
}

export async function syncFirebaseUserToDb(
  uid: string,
  email: string,
  displayName?: string,
  emailVerified = true
) {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    // Check if an email account already exists with this email
    const existingByEmail = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    let userRecord;
    if (existingByEmail.length > 0) {
      const updated = await db
        .update(users)
        .set({
          uid,
          emailVerified: existingByEmail[0].emailVerified || emailVerified,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      userRecord = updated[0];
    } else {
      const inserted = await db
        .insert(users)
        .values({
          uid,
          email: normalizedEmail,
          authProvider: 'google',
          emailVerified,
          status: 'active',
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: normalizedEmail,
            emailVerified,
            updatedAt: new Date(),
          },
        })
        .returning();
      userRecord = inserted[0];
    }

    await db
      .insert(userProfiles)
      .values({
        userId: userRecord.id,
        fullName: displayName || normalizedEmail.split('@')[0],
      })
      .onConflictDoNothing({ target: userProfiles.userId });

    await ensureAdminForBootstrapEmail(userRecord.id, normalizedEmail);
    return userRecord;
  } catch (error) {
    console.error('Database query failed syncing user:', error);
    throw new Error('Authentication synchronization failed. Please try again.', { cause: error });
  }
}

export async function buildAuthenticatedUser(userId: number): Promise<AuthenticatedUser | null> {
  try {
    const found = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!found.length || found[0].status === 'deleted') return null;
    const u = found[0];

    await ensureAdminForBootstrapEmail(u.id, u.email);

    const [profile] = await db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, u.id))
      .limit(1);
    const [admin] = await db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.userId, u.id))
      .limit(1);

    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      emailVerified: u.emailVerified,
      status: u.status,
      authProvider: u.authProvider,
      fullName: profile?.fullName || u.email.split('@')[0],
      isAdmin: Boolean(admin),
      adminRole: admin?.role || null,
    };
  } catch (error) {
    console.error('Database query failed building auth user:', error);
    throw new Error('Failed to load user session.', { cause: error });
  }
}

async function resolveBearerToken(authHeader?: string): Promise<AuthenticatedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  // 1. Custom signed session token (Email/Password login)
  if (token.startsWith('cm.')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    return buildAuthenticatedUser(payload.userId);
  }

  // 2. Firebase ID token (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.uid || !decoded.email) return null;
    const userRec = await syncFirebaseUserToDb(
      decoded.uid,
      decoded.email,
      decoded.name,
      Boolean(decoded.email_verified)
    );
    return buildAuthenticatedUser(userRec.id);
  } catch (err) {
    console.error('Token verification failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    const user = await resolveBearerToken(req.headers.authorization);
    if (user && user.status === 'active') {
      req.authUser = user;
    }
  } catch {
    // Non-blocking for optional auth
  }
  next();
};

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const user = await resolveBearerToken(req.headers.authorization);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'This account is suspended or inactive.' });
    }
    req.authUser = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Authentication failed.' });
  }
};

export const requireAdmin = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.authUser) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (!req.authUser.isAdmin) {
    return res.status(403).json({ error: 'Administrator privileges required.' });
  }
  next();
};
