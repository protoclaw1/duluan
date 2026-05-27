import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import prisma from '../lib/prisma';
import {
  authMiddleware,
  AuthPayload,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../middleware/auth';

const router = Router();

// ── Helpers ───────────────────────────────────────────────

function respond(res: Response, status: number, data?: any, error?: { code: string; message: string }) {
  const body: any = { success: error ? false : true };
  if (data !== undefined) body.data = data;
  if (error) body.error = error;
  res.status(status).json(body);
}

function tokensFor(user: { id: string; email: string }) {
  const payload: AuthPayload = { userId: user.id, email: user.email };
  return {
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(user.id, user.email),
  };
}

// ── POST /api/auth/register ───────────────────────────────

router.post('/register', async (req: Request, res: Response) => {
  try {
    const { email, password, displayName } = req.body;

    // Validate
    if (!email || !password) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Email dan password wajib diisi.',
      });
    }

    if (typeof email !== 'string' || !email.includes('@')) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Format email tidak valid.',
      });
    }

    if (typeof password !== 'string' || password.length < 8) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Password minimal 8 karakter.',
      });
    }

    // Check duplicate
    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (existing) {
      return respond(res, 409, undefined, {
        code: 'EMAIL_TAKEN',
        message: 'Email sudah terdaftar.',
      });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 12);

    // Create user
    const user = await prisma.user.create({
      data: {
        email: email.toLowerCase().trim(),
        passwordHash,
        displayName: displayName || null,
      },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });

    // Issue tokens
    const { accessToken, refreshToken: rt } = tokensFor(user);

    // Store refresh token
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.refreshToken.create({
      data: { token: rt, userId: user.id, expiresAt },
    });

    respond(res, 201, { user, accessToken, refreshToken: rt });
  } catch (err) {
    console.error('[POST /api/auth/register]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mendaftarkan akun.',
    });
  }
});

// ── POST /api/auth/login ──────────────────────────────────

router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Email dan password wajib diisi.',
      });
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
    });

    if (!user || !user.passwordHash) {
      return respond(res, 401, undefined, {
        code: 'INVALID_CREDENTIALS',
        message: 'Email atau password salah.',
      });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return respond(res, 401, undefined, {
        code: 'INVALID_CREDENTIALS',
        message: 'Email atau password salah.',
      });
    }

    // Issue tokens
    const { accessToken, refreshToken: rt } = tokensFor(user);

    // Store refresh token
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.refreshToken.create({
      data: { token: rt, userId: user.id, expiresAt },
    });

    respond(res, 200, {
      user: { id: user.id, email: user.email, displayName: user.displayName, avatarUrl: user.avatarUrl },
      accessToken,
      refreshToken: rt,
    });
  } catch (err) {
    console.error('[POST /api/auth/login]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal login.',
    });
  }
});

// ── POST /api/auth/logout ─────────────────────────────────

router.post('/logout', authMiddleware, async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;

    // Revoke specific refresh token if provided
    if (refreshToken) {
      await prisma.refreshToken.deleteMany({
        where: { token: refreshToken, userId: req.user!.userId },
      });
    } else {
      // Revoke all refresh tokens for the user
      await prisma.refreshToken.deleteMany({
        where: { userId: req.user!.userId },
      });
    }

    respond(res, 200, { message: 'Berhasil logout.' });
  } catch (err) {
    console.error('[POST /api/auth/logout]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal logout.',
    });
  }
});

// ── POST /api/auth/refresh ────────────────────────────────

router.post('/refresh', async (req: Request, res: Response) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Refresh token wajib diisi.',
      });
    }

    // Verify JWT signature and type
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) {
      return respond(res, 401, undefined, {
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token tidak valid atau sudah kadaluarsa.',
      });
    }

    // Verify token exists in DB
    const stored = await prisma.refreshToken.findUnique({
      where: { token: refreshToken },
    });

    if (!stored || stored.userId !== decoded.userId) {
      return respond(res, 401, undefined, {
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token tidak ditemukan.',
      });
    }

    // Delete old token (rotation)
    await prisma.refreshToken.delete({ where: { id: stored.id } });

    // Issue new pair
    const { accessToken, refreshToken: newRT } = tokensFor({
      id: decoded.userId,
      email: decoded.email,
    });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.refreshToken.create({
      data: { token: newRT, userId: decoded.userId, expiresAt },
    });

    respond(res, 200, { accessToken, refreshToken: newRT });
  } catch (err) {
    console.error('[POST /api/auth/refresh]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal memperbarui token.',
    });
  }
});

// ── GET /api/auth/me ──────────────────────────────────────

router.get('/me', authMiddleware, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { id: true, email: true, displayName: true, avatarUrl: true, googleId: true, createdAt: true },
    });

    if (!user) {
      return respond(res, 404, undefined, {
        code: 'USER_NOT_FOUND',
        message: 'Pengguna tidak ditemukan.',
      });
    }

    respond(res, 200, { user });
  } catch (err) {
    console.error('[GET /api/auth/me]', err);
    respond(res, 500, undefined, { code: 'INTERNAL_ERROR', message: 'Gagal mengambil data pengguna.' });
  }
});

// ── POST /api/auth/forgot-password ────────────────────────

router.post('/forgot-password', async (req: Request, res: Response) => {
  try {
    const { email } = req.body;

    if (!email) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Email wajib diisi.',
      });
    }

    // Always return success to prevent email enumeration
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() },
    });

    if (user) {
      // Generate reset token (valid 1 hour)
      const resetToken = crypto.randomBytes(32).toString('hex');
      const resetExpires = new Date(Date.now() + 60 * 60 * 1000);

      // Store as refresh token with special expiry (abusing the table for simplicity)
      // In production you'd have a dedicated PasswordReset table
      await prisma.refreshToken.create({
        data: {
          token: `reset:${resetToken}`,
          userId: user.id,
          expiresAt: resetExpires,
        },
      });

      // TODO: Send email with reset link (MVP: log to console)
      console.log(`[Auth] Password reset token for ${email}: ${resetToken}`);
    }

    respond(res, 200, {
      message: 'Jika email terdaftar, link reset password akan dikirimkan.',
    });
  } catch (err) {
    console.error('[POST /api/auth/forgot-password]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal memproses permintaan.',
    });
  }
});

// ── POST /api/auth/reset-password ─────────────────────────

router.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Token dan password baru wajib diisi.',
      });
    }

    if (typeof password !== 'string' || password.length < 8) {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Password baru minimal 8 karakter.',
      });
    }

    // Find reset token
    const resetKey = `reset:${token}`;
    const stored = await prisma.refreshToken.findUnique({
      where: { token: resetKey },
    });

    if (!stored || stored.expiresAt < new Date()) {
      return respond(res, 400, undefined, {
        code: 'INVALID_RESET_TOKEN',
        message: 'Token reset tidak valid atau sudah kadaluarsa.',
      });
    }

    // Update password
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.update({
      where: { id: stored.userId },
      data: { passwordHash },
    });

    // Delete the reset token
    await prisma.refreshToken.delete({ where: { id: stored.id } });

    // Revoke all existing refresh tokens (force re-login everywhere)
    await prisma.refreshToken.deleteMany({ where: { userId: stored.userId } });

    respond(res, 200, { message: 'Password berhasil direset. Silakan login kembali.' });
  } catch (err) {
    console.error('[POST /api/auth/reset-password]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal mereset password.',
    });
  }
});

// ── GET /api/auth/google ──────────────────────────────────
// Initiates Google OAuth flow — redirects user to Google consent screen

router.get('/google', (_req: Request, res: Response) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/auth/google/callback';

  if (!clientId) {
    return respond(res, 500, undefined, {
      code: 'CONFIG_ERROR',
      message: 'Google OAuth belum dikonfigurasi.',
    });
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'offline',
    prompt: 'consent',
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

// ── GET /api/auth/google/callback ─────────────────────────
// Handles Google OAuth callback — exchanges code for tokens, creates/links user

router.get('/google/callback', async (req: Request, res: Response) => {
  try {
    const { code } = req.query;

    if (!code || typeof code !== 'string') {
      return respond(res, 400, undefined, {
        code: 'VALIDATION_ERROR',
        message: 'Kode otorisasi tidak ditemukan.',
      });
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/auth/google/callback';

    if (!clientId || !clientSecret) {
      return respond(res, 500, undefined, {
        code: 'CONFIG_ERROR',
        message: 'Google OAuth belum dikonfigurasi.',
      });
    }

    // Exchange code for tokens
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      console.error('[Google OAuth] Token exchange failed:', await tokenRes.text());
      return respond(res, 400, undefined, {
        code: 'OAUTH_ERROR',
        message: 'Gagal verifikasi dengan Google.',
      });
    }

    const tokenData = await tokenRes.json() as any;
    const { access_token, id_token } = tokenData;

    // Get user info
    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${access_token}` },
    });

    if (!userRes.ok) {
      return respond(res, 400, undefined, {
        code: 'OAUTH_ERROR',
        message: 'Gagal mengambil data profil Google.',
      });
    }

    const profile = await userRes.json() as any;
    const { sub: googleId, email, name, picture } = profile;

    // Find or create user
    let user = await prisma.user.findFirst({
      where: { OR: [{ googleId }, { email: email?.toLowerCase() }] },
    });

    if (user) {
      // Link Google ID if not already linked
      if (!user.googleId) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { googleId, avatarUrl: picture || user.avatarUrl },
        });
      }
    } else {
      // Create new user
      user = await prisma.user.create({
        data: {
          email: email?.toLowerCase() || `${googleId}@google.user`,
          passwordHash: '', // no password for social auth
          googleId,
          displayName: name,
          avatarUrl: picture,
          verifiedAt: new Date(), // Google accounts are pre-verified
        },
      });
    }

    // Issue tokens
    const { accessToken, refreshToken: rt } = tokensFor(user);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.refreshToken.create({
      data: { token: rt, userId: user.id, expiresAt },
    });

    // Redirect to frontend with tokens in URL hash (mobile app handles this)
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const redirectParams = new URLSearchParams({
      accessToken,
      refreshToken: rt,
    });
    res.redirect(`${frontendUrl}/auth/callback?${redirectParams.toString()}`);
  } catch (err) {
    console.error('[GET /api/auth/google/callback]', err);
    respond(res, 500, undefined, {
      code: 'INTERNAL_ERROR',
      message: 'Gagal login dengan Google.',
    });
  }
});

export default router;
