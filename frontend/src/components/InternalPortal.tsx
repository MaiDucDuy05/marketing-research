import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Compass,
  Eye,
  EyeOff,
  Layers,
  Loader2,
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
      <div className="ip-loading-shell">
        <div className="ip-loading-inner">
          <div className="ip-loading-mark">
            <Loader2 size={22} className="ip-spin" />
          </div>
          <div className="ip-loading-text">Đang kiểm tra phiên đăng nhập...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="ip-split">
        {/* Left editorial brand panel */}
        <aside className="ip-brand-pane" aria-hidden="true">
          <div className="ip-topo-overlay" />
          <div className="ip-brand-glow" />

          <div className="ip-brand-top">
            <div className="ip-brand-mark">
              <Compass size={19} />
            </div>
            <div>
              <div className="ip-brand-name">Ninh Bình Market Research</div>
              <div className="ip-brand-sub">Geomarketing &amp; Internal MIS</div>
            </div>
          </div>

          <div className="ip-brand-hero">
            <span className="ip-brand-pill">Cổng bảo mật doanh nghiệp</span>
            <h2 className="ip-brand-heading">
              Kho dữ liệu nội bộ &amp; đối chiếu <span>thị trường thực</span>
            </h2>
            <p className="ip-brand-copy">
              Quản trị tập trung dữ liệu cửa hàng, doanh thu, tồn kho và CRM ẩn danh — ghép nối
              trực tiếp với 129 xã/phường trên bản đồ số Ninh Bình.
            </p>

            <div className="ip-feature-list">
              <div className="ip-feature-item">
                <div className="ip-feature-ico">
                  <BarChart3 size={16} />
                </div>
                <div>
                  <div className="ip-feature-title">Hiệu quả kinh doanh theo địa bàn</div>
                  <div className="ip-feature-desc">Theo dõi doanh thu, biên lợi nhuận gộp, ROAS và cảnh báo đứt hàng.</div>
                </div>
              </div>
              <div className="ip-feature-item">
                <div className="ip-feature-ico">
                  <Layers size={16} />
                </div>
                <div>
                  <div className="ip-feature-title">Đối chiếu sức mua &amp; đối thủ</div>
                  <div className="ip-feature-desc">Kết hợp trực tiếp với dân số, chỉ số RWI, hạ tầng số và mật độ PoI.</div>
                </div>
              </div>
              <div className="ip-feature-item">
                <div className="ip-feature-ico">
                  <ShieldCheck size={16} />
                </div>
                <div>
                  <div className="ip-feature-title">Phân quyền truy cập tách biệt</div>
                  <div className="ip-feature-desc">Khóa toàn bộ dữ liệu nội bộ trên bản đồ công khai và trợ lý AI.</div>
                </div>
              </div>
            </div>
          </div>

          <div className="ip-brand-stats">
            <div>
              <div className="ip-stat-val">129</div>
              <div className="ip-stat-lbl">Xã / Phường</div>
            </div>
            <div className="ip-stat-sep" />
            <div>
              <div className="ip-stat-val">4,41 tr</div>
              <div className="ip-stat-lbl">Dân số ước tính</div>
            </div>
            <div className="ip-stat-sep" />
            <div>
              <div className="ip-stat-val">12 giờ</div>
              <div className="ip-stat-lbl">Thời hạn phiên</div>
            </div>
          </div>
        </aside>

        {/* Right clean login panel */}
        <main className="ip-form-pane">
          <div className="ip-form-topbar">
            <button type="button" className="ip-back-text" onClick={onBackPublic}>
              <ArrowLeft size={15} /> Quay lại bản đồ công khai
            </button>
          </div>

          <div className="ip-form-center">
            <form className="ip-form" onSubmit={handleLogin}>
              <div className="ip-eyebrow-chip">
                <Lock size={12} />
                <span>Xác thực quản trị</span>
              </div>

              <h1 className="ip-form-title">Đăng nhập Cổng nội bộ</h1>
              <p className="ip-form-desc">
                Nhập tài khoản được cấp để truy cập dữ liệu bán hàng, tồn kho và nhập tệp CSV.
              </p>

              {error && (
                <div className="ip-login-error" role="alert">
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </div>
              )}

              <label className="ip-field">
                <span>Tên đăng nhập</span>
                <div className="ip-input-wrap">
                  <User size={16} className="ip-input-ico" />
                  <input
                    type="text"
                    autoComplete="username"
                    placeholder="Ví dụ: admin"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
              </label>

              <label className="ip-field">
                <span>Mật khẩu</span>
                <div className="ip-input-wrap">
                  <Lock size={16} className="ip-input-ico" />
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
                    {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              <button className="ip-submit-btn" type="submit" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 size={16} className="ip-spin" />
                    <span>Đang xác thực...</span>
                  </>
                ) : (
                  <span>Đăng nhập</span>
                )}
              </button>

              <div className="ip-login-foot">
                <ShieldCheck size={14} />
                <span>Kết nối được mã hóa; phiên đăng nhập tự hết hạn sau 12 giờ.</span>
              </div>
            </form>
          </div>
        </main>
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
            <User size={13} /> {user.display_name} ({user.username} • {user.role === 'admin' ? 'Quản trị' : 'Chỉ xem'})
          </span>
          <button className="ip-logout-btn" onClick={handleLogout}>
            <LogOut size={14} /> Đăng xuất
          </button>
        </div>
      </header>

      <div className="ip-authed-body">
        <InternalDataPage
          apiUrl={apiUrl}
          userRole={user.role}
          currentUsername={user.username}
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
