import { useState } from "react";
import { User, Lock, LogIn, AlertCircle } from "lucide-react";
import { useServices } from "../services/ServiceContext";

export default function LoginPage({ onLoginSuccess }) {
  const { authService } = useServices();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const user = await authService.login(username, password);
      onLoginSuccess?.(user);
    } catch (err) {
      setError(err.message || "Gagal masuk ke sistem.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex-1 min-h-screen bg-[#F2F6FC] flex items-center justify-center px-5 py-8">
      <div className="w-full max-w-[400px] bg-white rounded-[28px] p-7 shadow-[0_12px_36px_rgba(35,67,107,0.09)] border border-[#E5EBF1]">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-2 flex h-auto w-40 items-center justify-center">
            <img
              src="/assets/dreamsheep-logo.png"
              alt="Logo DREAMSHEEP"
              className="h-auto w-40 object-contain"
            />
          </div>
          <p className="text-[11px] font-medium text-[#5E6D7E] mt-0.5">
            Smart Livestock Monitoring System
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-bold text-[#23436B] mb-1.5"
            >
              Username atau Email
            </label>
            <div className="relative">
              <User
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8B99A8]"
              />
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Masukkan username atau email"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD7E4] text-sm text-[#101D2E] placeholder:text-[#9AA8B7] focus:outline-none focus:border-[#23436B] transition"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-bold text-[#23436B] mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8B99A8]"
              />
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD7E4] text-sm text-[#101D2E] placeholder:text-[#9AA8B7] focus:outline-none focus:border-[#23436B] transition"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 py-3 rounded-xl bg-[#23436B] hover:bg-[#1A3454] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
          >
            <LogIn size={16} />
            <span>{loading ? "Memverifikasi..." : "Masuk ke Dashboard"}</span>
          </button>
        </form>

        <p className="mt-6 pt-4 border-t border-[#F0F4F8] text-center text-[10px] text-[#8B99A8]">
          Dreamsheep © 2026 • IPB University
        </p>
      </div>
    </main>
  );
}
