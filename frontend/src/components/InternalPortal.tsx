import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';
import InternalDataPage from './InternalDataPage';
import { clearInternalToken, getInternalAuthHeaders, setInternalToken } from '../internalAuth';

interface AuthUser {
  username: string;
  display_name: string;
  role: string;
}

interface InternalPortalProps {
  apiUrl: string;
  onBackPublic: () => void;
  onSelectWardOnMap: (wardOsmId: number) => void;
}

export default function InternalPortal({
  apiUrl,
  onBackPublic,
  onSelectWardOnMap,
}: InternalPortalProps) {
  const [checking, setChecking] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkSession = useCallback(async () => {
    setChecking(true);
    try {
      const res = await fetch(`${apiUrl}/api/auth/me`, {
        credentials: 'include',
        headers: getInternalAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated) {
          setUser(data.user);
        } else {
          clearInternalToken();
          setUser(null);
        }
      } else {
        clearInternalToken();
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setChecking(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`${apiUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Đăng nhập thất bại.');
        return;
      }
      if (data.token) setInternalToken(data.token);
      setUser(data.user);
      setPassword('');
    } catch {
      setError('Không kết nối được máy chủ xác thực.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch(`${apiUrl}/api/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: getInternalAuthHeaders(),
      });
    } finally {
      clearInternalToken();
      setUser(null);
      setPassword('');
      setError(null);
    }
  };

  if (checking) {
    return (
      <div className="ip-shell">
        <div className="ip-center-card" style={{ textAlign: 'center', color: '#475569' }}>
          <Lock size={28} color="#14532d" style={{ marginBottom: 10 }} />
          <div>Đang kiểm tra phiên đăng nhập...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="ip-shell">
        <div className="ip-login-wrap">
          <button className="ip-back-link" onClick={onBackPublic}>
            <ArrowLeft size={14} /> Quay lại trang công khai (Bản đồ GIS)
          </button>

          <form className="ip-login-card" onSubmit={handleLogin}>
            <div className="ip-login-brand">
              <div className="ip-login-icon">
                <Lock size={22} />
              </div>
              <div>
                <div className="ip-login-eyebrow">Ninh Bình Market Research • Bảo mật</div>
                <h1 className="ip-login-title">Cổng Dữ liệu Nội bộ</h1>
              </div>
            </div>

            <p className="ip-login-desc">
              Khu vực chứa dữ liệu cửa hàng, doanh thu, giá vốn, tồn kho và CRM ẩn danh.
              Vui lòng đăng nhập để truy cập hoặc nhập file CSV.
            </p>

            {error && <div className="ip-login-error">{error}</div>}

            <label className="ip-field">
              <span>Tên đăng nhập</span>
              <div className="ip-input-wrap">
                <User size={15} className="ip-input-ico" />
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Nhập tên đăng nhập"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            </label>

            <label className="ip-field">
              <span>Mật khẩu</span>
              <div className="ip-input-wrap">
                <Lock size={15} className="ip-input-ico" />
                <input
                  type={showPass ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="ip-eye-btn"
                  onClick={() => setShowPass((s) => !s)}
                  aria-label={showPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPass ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>

            <button className="ip-submit-btn" type="submit" disabled={submitting}>
              {submitting ? 'Đang xác thực...' : 'Đăng nhập Cổng Nội bộ'}
            </button>

            <div className="ip-login-foot">
              <ShieldCheck size={13} />
              <span>Phiên bảo vệ bằng cookie HttpOnly + Bearer theo tab (hết hạn sau 12 giờ).</span>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="ip-authed-root">
      <header className="ip-topbar">
        <div className="ip-topbar-left">
          <button className="ip-nav-back" onClick={onBackPublic}>
            <ArrowLeft size={14} /> Bản đồ công khai
          </button>
          <div className="ip-topbar-divider" />
          <div className="ip-topbar-title">
            <ShieldCheck size={16} color="#10b981" />
            <span>Cổng Dữ liệu Nội bộ</span>
            <span className="ip-badge">Bảo mật</span>
          </div>
        </div>
        <div className="ip-topbar-right">
          <span className="ip-user-chip">
            <User size={13} /> {user.display_name} ({user.username})
          </span>
          <button className="ip-logout-btn" onClick={handleLogout}>
            <LogOut size={14} /> Đăng xuất
          </button>
        </div>
      </header>

      <div className="ip-authed-body">
        <InternalDataPage
          apiUrl={apiUrl}
          onSelectWardOnMap={onSelectWardOnMap}
          onUnauthorized={() => {
            clearInternalToken();
            setUser(null);
          }}
        />
      </div>
    </div>
  );
}
