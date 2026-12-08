import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  UserOutlined, LockOutlined,
  EyeOutlined, EyeInvisibleOutlined,
  ExclamationCircleOutlined, LoadingOutlined,
  MobileOutlined, ArrowLeftOutlined,
} from '@ant-design/icons';
import api from '../../config/api.js';
import { useAuth } from '../../context/AuthContext.jsx';

// ── OTP box component ─────────────────────────────────────────────────────────
function OtpBox({ value, onChange, onKeyDown, inputRef }) {
  return (
    <input
      ref={inputRef}
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      inputMode="numeric"
      maxLength={1}
      className={`w-11 h-12 text-center text-lg font-bold rounded-lg border-2 transition-colors focus:outline-none
        ${value
          ? 'border-[#FF5F03] bg-orange-50 text-gray-900'
          : 'border-gray-200 bg-gray-50 text-gray-900'}
        focus:border-[#FF5F03] focus:bg-white`}
    />
  );
}

// ── Main Login page ───────────────────────────────────────────────────────────
const Login = () => {
  const { login } = useAuth();

  // step: 'credentials' | 'otp'
  const [step, setStep]               = useState('credentials');
  const [formData, setFormData]       = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading]         = useState(false);
  const [error, setError]             = useState('');
  const [focused, setFocused]         = useState(null);

  // OTP state
  const [otp, setOtp]                 = useState(['', '', '', '', '', '']);
  const [maskedPhone, setMaskedPhone] = useState('');
  const [resendSeconds, setResendSeconds] = useState(0);
  const otpRefs = useRef([]);

  // ── Resend countdown ───────────────────────────────────────────────────────
  const startCountdown = (secs = 30) => {
    setResendSeconds(secs);
    const id = setInterval(() => {
      setResendSeconds((s) => {
        if (s <= 1) { clearInterval(id); return 0; }
        return s - 1;
      });
    }, 1000);
  };

  // ── Step 1: validate credentials → request OTP ────────────────────────────
  const handleCredentialsSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.post('/auth/login-otp/request', formData, { skipAuthRefresh: true });
      if (!res.success) {
        setError(res.message || 'Login failed. Please try again.');
        return;
      }
      setMaskedPhone(res.maskedPhone || '');
      // Show dev OTP in the first box during development
      if (res.devOtp) {
        const digits = String(res.devOtp).split('').slice(0, 6);
        const next = ['', '', '', '', '', ''];
        digits.forEach((d, i) => { next[i] = d; });
        setOtp(next);
      } else {
        setOtp(['', '', '', '', '', '']);
      }
      setStep('otp');
      startCountdown(30);
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } catch (err) {
      setError(err.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // ── Step 2: verify OTP → issue session ────────────────────────────────────
  const handleOtpSubmit = async (e) => {
    e.preventDefault();
    const code = otp.join('');
    if (code.length < 6) { setError('Enter all 6 digits of your OTP.'); return; }
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.post('/auth/login-otp/verify', { email: formData.email, otp: code }, { skipAuthRefresh: true });
      if (!res.success) {
        setError(res.message || 'Incorrect OTP. Please try again.');
        return;
      }
      // AuthContext.applySession expects { token, user }
      window.dispatchEvent(new CustomEvent('bdmtiles:auth-refreshed', { detail: res }));
    } catch (err) {
      setError(err.message || 'Incorrect OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // ── Resend OTP ─────────────────────────────────────────────────────────────
  const handleResend = async () => {
    if (resendSeconds > 0) return;
    setError('');
    try {
      const res = await api.post('/auth/login-otp/request', formData, { skipAuthRefresh: true });
      if (res.devOtp) {
        const digits = String(res.devOtp).split('').slice(0, 6);
        const next = ['', '', '', '', '', ''];
        digits.forEach((d, i) => { next[i] = d; });
        setOtp(next);
      } else {
        setOtp(['', '', '', '', '', '']);
      }
      startCountdown(30);
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } catch (err) {
      setError(err.message || 'Could not resend OTP.');
    }
  };

  // ── OTP input helpers ──────────────────────────────────────────────────────
  const handleOtpChange = (idx, e) => {
    const digit = e.target.value.replace(/\D/g, '').slice(-1);
    setOtp((prev) => { const next = [...prev]; next[idx] = digit; return next; });
    setError('');
    if (digit && idx < 5) otpRefs.current[idx + 1]?.focus();
  };

  const handleOtpKey = (idx, e) => {
    if (e.key === 'Backspace' && !otp[idx] && idx > 0) otpRefs.current[idx - 1]?.focus();
  };

  const handleOtpPaste = (e) => {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!text) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    text.split('').forEach((c, i) => { next[i] = c; });
    setOtp(next);
    otpRefs.current[Math.min(text.length, 5)]?.focus();
  };

  const handleChange = (e) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    if (error) setError('');
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-white">
      <motion.div
        className="w-full max-w-[420px]"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <div className="rounded-2xl shadow-[0_8px_40px_rgba(0,0,0,0.06)] border border-gray-100 overflow-hidden">
          {/* Top accent line */}
          <div className="h-[3px] w-full bg-gradient-to-r from-[#FF5F03] via-[#ff8534] to-[#FF5F03]" />

          <div className="px-8 pt-7 pb-7">
            {/* Logo */}
            <div className="flex flex-col items-center mb-6">
              <img src="/logo 1.png" alt="BDMTILES" className="h-16 w-auto object-contain" />
              <div className="mt-3 text-center">
                <h1 className="text-base font-bold text-gray-800 tracking-wide">Business Control Panel</h1>
                <p className="text-xs text-gray-400 mt-0.5">Authorized Personnel Only</p>
              </div>
            </div>

            {/* Error banner */}
            <AnimatePresence>
              {error && (
                <motion.div
                  className="mb-4 bg-red-50 border border-red-100 text-red-600 px-3 py-2.5 rounded-lg flex items-center gap-2 text-xs"
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                >
                  <ExclamationCircleOutlined className="shrink-0 text-sm" />
                  {error}
                </motion.div>
              )}
            </AnimatePresence>

            {/* ── Step 1: Credentials ── */}
            <AnimatePresence mode="wait">
              {step === 'credentials' && (
                <motion.form
                  key="credentials"
                  onSubmit={handleCredentialsSubmit}
                  className="space-y-4"
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  transition={{ duration: 0.2 }}
                >
                  {/* Email */}
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">
                      Email or Username
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-3 flex items-center">
                        <UserOutlined className={`text-[15px] ${focused === 'email' ? 'text-[#FF5F03]' : 'text-gray-400'}`} />
                      </span>
                      <input
                        name="email" type="text" required autoComplete="username"
                        className="w-full h-[42px] pl-9 pr-3 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-800 placeholder-gray-400 transition-colors focus:outline-none focus:bg-white focus:border-[#FF5F03] focus:ring-1 focus:ring-[#FF5F03]/20"
                        placeholder="Enter email or username"
                        value={formData.email}
                        onChange={handleChange}
                        onFocus={() => setFocused('email')}
                        onBlur={() => setFocused(null)}
                        disabled={loading}
                      />
                    </div>
                  </div>

                  {/* Password */}
                  <div>
                    <label className="block text-[11px] font-bold text-gray-600 uppercase tracking-wider mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-3 flex items-center">
                        <LockOutlined className={`text-[15px] ${focused === 'password' ? 'text-[#FF5F03]' : 'text-gray-400'}`} />
                      </span>
                      <input
                        name="password" type={showPassword ? 'text' : 'password'} required autoComplete="current-password"
                        className="w-full h-[42px] pl-9 pr-9 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-800 placeholder-gray-400 transition-colors focus:outline-none focus:bg-white focus:border-[#FF5F03] focus:ring-1 focus:ring-[#FF5F03]/20"
                        placeholder="Enter your password"
                        value={formData.password}
                        onChange={handleChange}
                        onFocus={() => setFocused('password')}
                        onBlur={() => setFocused(null)}
                        disabled={loading}
                      />
                      <span
                        className="absolute inset-y-0 right-3 flex items-center cursor-pointer text-gray-400 hover:text-gray-600"
                        onClick={() => setShowPassword(!showPassword)}
                      >
                        {showPassword ? <EyeInvisibleOutlined className="text-[15px]" /> : <EyeOutlined className="text-[15px]" />}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || !formData.email || !formData.password}
                    className="w-full h-[42px] rounded-lg font-semibold text-white text-sm bg-[#FF5F03] hover:bg-[#e65500] active:bg-[#cc4b00] disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-md shadow-[#FF5F03]/15"
                  >
                    {loading ? (
                      <span className="flex items-center justify-center gap-2">
                        <LoadingOutlined className="text-sm" /> Sending OTP…
                      </span>
                    ) : 'Continue'}
                  </button>
                </motion.form>
              )}

              {/* ── Step 2: OTP ── */}
              {step === 'otp' && (
                <motion.form
                  key="otp"
                  onSubmit={handleOtpSubmit}
                  className="space-y-5"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 16 }}
                  transition={{ duration: 0.2 }}
                >
                  {/* Back link */}
                  <button
                    type="button"
                    onClick={() => { setStep('credentials'); setError(''); setOtp(['', '', '', '', '', '']); }}
                    className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-gray-800 transition-colors"
                  >
                    <ArrowLeftOutlined className="text-[11px]" /> Back
                  </button>

                  {/* Info */}
                  <div className="flex items-start gap-3 bg-orange-50 border border-orange-100 rounded-xl px-4 py-3">
                    <MobileOutlined className="text-[#FF5F03] text-base mt-0.5 shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-gray-800">OTP sent to your registered number</p>
                      {maskedPhone && (
                        <p className="text-xs text-gray-500 mt-0.5">
                          <span className="font-mono tracking-wider">{maskedPhone}</span>
                        </p>
                      )}
                      <p className="text-[11px] text-gray-400 mt-0.5">Enter the 6-digit code to sign in.</p>
                    </div>
                  </div>

                  {/* 6 OTP boxes */}
                  <div className="flex justify-between gap-2" onPaste={handleOtpPaste}>
                    {otp.map((digit, idx) => (
                      <OtpBox
                        key={idx}
                        value={digit}
                        inputRef={(el) => { otpRefs.current[idx] = el; }}
                        onChange={(e) => handleOtpChange(idx, e)}
                        onKeyDown={(e) => handleOtpKey(idx, e)}
                      />
                    ))}
                  </div>

                  {/* Resend */}
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span>Didn't receive it?</span>
                    {resendSeconds > 0 ? (
                      <span className="text-gray-400 tabular-nums font-medium">
                        Resend in 0:{String(resendSeconds).padStart(2, '0')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResend}
                        className="font-semibold text-[#FF5F03] hover:underline"
                      >
                        Resend code
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading || otp.join('').length < 6}
                    className="w-full h-[42px] rounded-lg font-semibold text-white text-sm bg-[#FF5F03] hover:bg-[#e65500] active:bg-[#cc4b00] disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-md shadow-[#FF5F03]/15"
                  >
                    {loading ? (
                      <span className="flex items-center justify-center gap-2">
                        <LoadingOutlined className="text-sm" /> Verifying…
                      </span>
                    ) : 'Sign in to Portal'}
                  </button>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>

        <p className="text-center text-gray-400 text-[10px] mt-5">
          © {new Date().getFullYear()} BDM GRANIMARMO PRIVATE LIMITED · All rights reserved
        </p>
      </motion.div>
    </div>
  );
};

export default Login;
