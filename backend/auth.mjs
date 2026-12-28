import crypto from 'node:crypto';

const COOKIE_NAME = 'nb_internal_session';
const SESSION_TTL_SEC = 12 * 60 * 60; // 12 hours

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret() {
  return process.env.INTERNAL_SESSION_SECRET || EPHEMERAL_SECRET;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(String(password), salt, keyBuf.length);
    return keyBuf.length === derived.length && crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function b64urlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(payloadObj) {
  const payload = b64urlEncode(JSON.stringify(payloadObj));
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig) return null;

  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const obj = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!obj || typeof obj.exp !== 'number' || Date.now() > obj.exp) return null;
    if (!obj.u) return null;
    return { username: obj.u, display_name: obj.d || obj.u, role: obj.r || 'admin' };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function isHttpsRequest(req) {
  return req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
}

function setSessionCookie(req, res, token) {
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isHttpsRequest(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req, res) {
  const attrs = [
    `${COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

// Simple in-memory rate limit: 10 failed logins per 5 minutes per IP
const failedLogins = new Map();
const MAX_FAILS = 10;
const WINDOW_MS = 5 * 60 * 1000;

function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.ip || req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip) {
  const rec = failedLogins.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.firstAt > WINDOW_MS) {
    failedLogins.delete(ip);
    return false;
  }
  return rec.count >= MAX_FAILS;
}

function recordFail(ip) {
  const now = Date.now();
  const rec = failedLogins.get(ip);
  if (!rec || now - rec.firstAt > WINDOW_MS) {
    failedLogins.set(ip, { count: 1, firstAt: now });
  } else {
    rec.count += 1;
  }
}

export async function initAuth(pool) {
  if (!process.env.INTERNAL_SESSION_SECRET) {
    console.warn('[auth] INTERNAL_SESSION_SECRET not set — using ephemeral secret (sessions reset on restart).');
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS internal_users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT 'Quản trị viên Nội bộ',
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const adminUser = String(process.env.INTERNAL_ADMIN_USER || 'admin').trim();
  const adminPass = String(process.env.INTERNAL_ADMIN_PASSWORD || '');

  if (adminPass) {
    const existing = await pool.query(`SELECT id FROM internal_users WHERE username = $1`, [adminUser]);
    if (existing.rows.length === 0) {
      await pool.query(
        `INSERT INTO internal_users (username, password_hash, display_name, role) VALUES ($1, $2, $3, 'admin')`,
        [adminUser, hashPassword(adminPass), 'Quản trị viên Nội bộ']
      );
      console.log(`[auth] Seeded internal admin user '${adminUser}'.`);
    } else if (String(process.env.INTERNAL_RESET_ADMIN || '').toLowerCase() === 'true') {
      await pool.query(
        `UPDATE internal_users SET password_hash = $2, updated_at = NOW() WHERE username = $1`,
        [adminUser, hashPassword(adminPass)]
      );
      console.log(`[auth] Reset password for internal admin user '${adminUser}'.`);
    }
  } else {
    const total = await pool.query(`SELECT COUNT(*)::int AS c FROM internal_users`);
    if (total.rows[0].c === 0) {
      console.warn('[auth] No internal users exist and INTERNAL_ADMIN_PASSWORD is empty — /internal login is disabled until configured.');
    }
  }
}

export function getInternalUserFromReq(req) {
  const cookies = parseCookies(req.headers?.cookie);
  const fromCookie = verifyToken(cookies[COOKIE_NAME]);
  if (fromCookie) return fromCookie;
  const auth = String(req.headers?.authorization || '');
  if (/^Bearer\s+/i.test(auth)) {
    return verifyToken(auth.replace(/^Bearer\s+/i, '').trim());
  }
  return null;
}

export function requireInternalAuth(req, res, next) {
  const user = getInternalUserFromReq(req);
  if (!user) {
    return res.status(401).json({
      error: 'Cần đăng nhập Cổng Dữ liệu nội bộ để truy cập tài nguyên này.',
      code: 'AUTH_REQUIRED',
    });
  }
  req.internalUser = user;
  return next();
}

export function requireInternalAdmin(req, res, next) {
  const user = getInternalUserFromReq(req);
  if (!user) {
    return res.status(401).json({
      error: 'Cần đăng nhập Cổng Dữ liệu nội bộ để truy cập tài nguyên này.',
      code: 'AUTH_REQUIRED',
    });
  }
  if (user.role !== 'admin') {
    return res.status(403).json({
      error: 'Tài khoản này chỉ có quyền xem (Viewer), không được phép thay đổi dữ liệu.',
      code: 'ADMIN_REQUIRED',
    });
  }
  req.internalUser = user;
  return next();
}

export function registerAuthRoutes(app, pool) {
  app.get('/api/auth/me', (req, res) => {
    const user = getInternalUserFromReq(req);
    if (!user) return res.json({ authenticated: false, user: null });
    return res.json({ authenticated: true, user });
  });

  app.post('/api/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      return res.status(429).json({
        error: 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 5 phút.',
      });
    }

    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
    }

    try {
      const { rows } = await pool.query(
        `SELECT username, password_hash, display_name, role FROM internal_users WHERE username = $1 LIMIT 1`,
        [username]
      );
      if (rows.length === 0 || !verifyPassword(password, rows[0].password_hash)) {
        recordFail(ip);
        return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
      }

      failedLogins.delete(ip);
      const u = rows[0];
      const token = signToken({
        u: u.username,
        d: u.display_name,
        r: u.role,
        exp: Date.now() + SESSION_TTL_SEC * 1000,
      });
      setSessionCookie(req, res, token);
      return res.json({
        authenticated: true,
        token,
        user: { username: u.username, display_name: u.display_name, role: u.role },
      });
    } catch (err) {
      console.error('[auth] Login error:', err);
      return res.status(500).json({ error: 'Lỗi hệ thống khi xác thực.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    return res.json({ ok: true });
  });

  // Admin-only team account management (RBAC: admin | viewer)
  app.get('/api/auth/users', requireInternalAdmin, async (_req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, username, display_name, role, created_at FROM internal_users ORDER BY id ASC`
      );
      res.json({ users: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/auth/users', requireInternalAdmin, async (req, res) => {
    try {
      const username = String(req.body?.username || '').trim();
      const displayName = String(req.body?.display_name || username).trim();
      const password = String(req.body?.password || '');
      const role = req.body?.role === 'admin' ? 'admin' : 'viewer';

      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
        return res.status(400).json({ error: 'Tên đăng nhập phải dài 3–32 ký tự (chữ, số, ., _, -).' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Mật khẩu tối thiểu 6 ký tự.' });
      }

      const { rows } = await pool.query(
        `INSERT INTO internal_users (username, password_hash, display_name, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, username, display_name, role, created_at`,
        [username, hashPassword(password), displayName || username, role]
      );
      res.status(201).json({ user: rows[0] });
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Tên đăng nhập đã tồn tại.' });
      }
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/auth/users/:id', requireInternalAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'ID tài khoản không hợp lệ.' });
      const existing = await pool.query(`SELECT username FROM internal_users WHERE id = $1`, [id]);
      if (existing.rows.length === 0) return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      if (existing.rows[0].username === req.internalUser.username) {
        return res.status(400).json({ error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
      }
      await pool.query(`DELETE FROM internal_users WHERE id = $1`, [id]);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}
