'use client';

import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  ClipboardCheck,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  checking: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: (username: string, password: string) => Promise<void>;
}

const HIGHLIGHTS = [
  { label: 'Monitorea el progreso', Icon: Activity },
  { label: 'Evalúa PSS-10 y PCL-5', Icon: ClipboardCheck },
  { label: 'Cumple tus metas', Icon: Award },
];

export function LoginScreen({ checking, busy, error, onSubmit }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await onSubmit(username, password);
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#F5F7FE] text-slate-900 grid lg:grid-cols-12">
      {/* Ambient soft gradients & decorative shapes */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-36 -left-32 w-[34rem] h-[34rem] rounded-full bg-indigo-400/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 right-[-6rem] w-[32rem] h-[32rem] rounded-full bg-violet-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/3 right-1/4 w-72 h-72 rounded-full bg-blue-400/10 blur-3xl"
      />

      {/* Subtle dot grid in top-right corner */}
      <div
        aria-hidden="true"
        className="pointer-events-none hidden lg:grid grid-cols-3 gap-2.5 absolute top-8 right-10 opacity-45"
      >
        {Array.from({ length: 9 }).map((_, idx) => (
          <span key={idx} className="w-1.5 h-1.5 rounded-full bg-indigo-300" />
        ))}
      </div>

      {/* Left Branding & UNT Campus Panel */}
      <section
        aria-label="Presentación de MindMetrics BI"
        className="relative hidden lg:flex lg:col-span-6 xl:col-span-6 flex-col justify-between overflow-hidden"
      >
        {/* Decorative curved arc */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 400"
          fill="none"
          className="pointer-events-none absolute -top-12 right-0 w-[420px] h-[280px] text-indigo-400/30"
        >
          <path
            d="M40 0 C 80 190, 260 280, 560 260"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
          />
        </svg>

        <div className="relative z-10 px-10 xl:px-14 pt-10 space-y-10">
          <BrandLogo variant="light" subtitle="Universidad Nacional de Trujillo · 2026-II" />

          <div className="max-w-lg space-y-5 pt-2">
            <h1 className="font-display text-4xl xl:text-[44px] font-extrabold tracking-tight text-slate-900 leading-[1.12]">
              Tu aliado en el{' '}
              <span className="bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-500 bg-clip-text text-transparent">
                bienestar universitario
              </span>
            </h1>

            <p className="text-sm xl:text-[15px] text-slate-600 leading-relaxed max-w-md">
              Monitorea, analiza y potencia el seguimiento de estrés percibido (<strong className="text-slate-800">PSS-10</strong>), síntomas postraumáticos (<strong className="text-slate-800">PCL-5</strong>) y continuidad estudiantil con respaldo de datos.
            </p>

            <div className="flex flex-wrap items-center gap-x-7 gap-y-3 pt-2">
              {HIGHLIGHTS.map(({ label, Icon }) => (
                <div key={label} className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-xl bg-white border border-indigo-100 shadow-sm flex items-center justify-center text-indigo-600 shrink-0">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs font-semibold text-slate-700 leading-tight max-w-[96px]">
                    {label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom UNT Campus Photo with soft blend */}
        <div className="relative mt-6 h-[270px] xl:h-[310px] w-full overflow-hidden">
          <img
            src="/images/unt-campus.jpg"
            alt="Puerta principal de la Universidad Nacional de Trujillo"
            width={1024}
            height={768}
            fetchPriority="high"
            className="h-full w-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#F5F7FE] via-[#F5F7FE]/35 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#F5F7FE]/70"
          />
        </div>
      </section>

      {/* Right Login Card Panel */}
      <section className="relative z-10 lg:col-span-6 xl:col-span-6 flex flex-col justify-center items-center p-6 sm:p-10">
        <div className="w-full max-w-[420px]">
          <div className="mb-7 flex justify-center lg:hidden">
            <BrandLogo variant="light" subtitle="Universidad Nacional de Trujillo · 2026-II" />
          </div>

          <div className="rounded-3xl border border-indigo-100/90 bg-white/95 backdrop-blur-md p-7 sm:p-9 shadow-[0_24px_60px_-18px_rgba(79,70,229,0.18)]">
            <div className="flex flex-col items-center text-center mb-7">
              <div className="mb-4 rounded-2xl bg-gradient-to-br from-indigo-50 via-white to-blue-50 p-2.5 border border-indigo-100/80 shadow-sm">
                <BrandLogo variant="light" compact />
              </div>
              <h2 id="login-title" className="font-display text-2xl font-extrabold text-slate-900 tracking-tight">
                Iniciar sesión
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-500 max-w-xs">
                Ingresa con tu cuenta institucional para acceder a MindMetrics BI
              </p>
            </div>

            {checking ? (
              <div role="status" className="py-10 flex flex-col items-center gap-3 text-slate-500">
                <div className="w-8 h-8 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin" />
                <p className="text-sm font-medium">Verificando sesión activa…</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" aria-labelledby="login-title">
                <div className="mwg-field">
                  <label
                    htmlFor="login-name"
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    <User className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                    <span>Usuario</span>
                  </label>
                  <input
                    id="login-name"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    placeholder="Ej. admin-local o UNT26-EST-0015"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
                  />
                </div>

                <div className="mwg-field">
                  <label
                    htmlFor="login-password"
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    <Lock className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                    <span>Contraseña</span>
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      placeholder="••••••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/80 pl-3.5 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-indigo-600 transition-colors"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-500 px-4 py-3 text-sm font-semibold text-white shadow-nav-active hover:from-violet-700 hover:via-indigo-700 hover:to-blue-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 transition-all"
                >
                  <span>{busy ? 'Autenticando…' : 'Ingresar'}</span>
                  {!busy && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </button>
              </form>
            )}

            <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
              <span>Tu información está segura con MindMetrics</span>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
