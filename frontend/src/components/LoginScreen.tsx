'use client';

import { useState, type ReactNode } from 'react';
import { ArrowRight, Eye, EyeOff, LoaderCircle, LockKeyhole, UserRound } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import styles from './LoginScreen.module.css';

interface LoginScreenProps {
  checking: boolean;
  busy: boolean;
  error: string | null;
  connectionIndicator: ReactNode;
  onSubmit: (username: string, password: string) => Promise<void>;
}

export function LoginScreen({ checking, busy, error, onSubmit, connectionIndicator }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!busy) await onSubmit(username, password);
  };

  return (
    <main id="main-content" tabIndex={-1} className={styles.page}>
      <section className={styles.campus} aria-label="MindMetrics BI · Universidad Nacional de Trujillo">
        <img
          src="/images/unt-campus.jpg"
          alt="Mural y puerta principal de la Universidad Nacional de Trujillo"
          width={1024}
          height={764}
          fetchPriority="high"
          className={styles.photo}
        />
        <div className={styles.photoOverlay} aria-hidden="true" />
        <header className={styles.brand}>
          <div className={styles.wordmark}>
            <span>MindMetrics<span className={styles.brandDot}>.</span></span>
            <span className={styles.bi}>BI</span>
          </div>
          <p className={styles.brandDescription}>Universidad Nacional de Trujillo</p>
        </header>
        <div className={styles.campusContent}>
          <p className={styles.campusEyebrow}>Nuestra comunidad, nuestro enfoque</p>
          <h2 className={styles.campusTitle}>Bienestar<br /> universitario.</h2>
          <p className={styles.campusDescription}>Evaluación y seguimiento del bienestar de nuestra comunidad universitaria.</p>
          <div className={styles.campusFooter}>
            <span>Universidad Nacional de Trujillo</span>
            <span>Trujillo, Perú</span>
          </div>
        </div>
      </section>

      <section className={styles.access} aria-labelledby="login-title">
        <div className={styles.accessHeader}>
          <span className={styles.accessMarker} aria-hidden="true" />
          <span>Portal de acceso</span>
          <img
            src="/images/unt-logo.png"
            alt="Universidad Nacional de Trujillo"
            width={1600}
            height={1136}
            className={styles.universityLogo}
          />
        </div>

        <div className={styles.formContent}>
          <div className={styles.systemBrand}>
            <BrandLogo flat subtitle="Universidad Nacional de Trujillo" />
          </div>
          <h1 id="login-title" className={styles.title}>Iniciar sesión<span>.</span></h1>
          <p id="login-description" className={styles.description}>Ingresa a tu espacio de bienestar universitario.</p>

          {checking ? (
            <div role="status" className={styles.checking}>
              <LoaderCircle className={styles.spinner} size={22} aria-hidden="true" />
              <span>Verificando sesión activa…</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} method="post" aria-labelledby="login-title" aria-describedby="login-description" aria-busy={busy} className={styles.form}>
              <div className={styles.field}>
                <label htmlFor="login-name">Usuario</label>
                <div className={styles.inputWrap}>
                  <UserRound className={styles.fieldIcon} size={20} strokeWidth={1.7} aria-hidden="true" />
                  <input
                    id="login-name"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    placeholder="Escribe tu usuario"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className={styles.input}
                  />
                </div>
              </div>

              <div className={styles.field}>
                <label htmlFor="login-password">Contraseña</label>
                <div className={styles.inputWrap}>
                  <LockKeyhole className={styles.fieldIcon} size={20} strokeWidth={1.7} aria-hidden="true" />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    placeholder="Escribe tu contraseña"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${styles.input} ${styles.passwordInput}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    aria-pressed={showPassword}
                    aria-controls="login-password"
                    className={styles.passwordToggle}
                  >
                    {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              {error && <p role="alert" className={styles.error}>{error}</p>}

              <button type="submit" disabled={busy} className={styles.submit}>
                <span aria-live="polite">{busy ? 'Autenticando…' : 'Ingresar'}</span>
                {busy ? <LoaderCircle className={styles.spinner} size={20} aria-hidden="true" /> : <ArrowRight className={styles.submitArrow} size={21} aria-hidden="true" />}
              </button>
            </form>
          )}

          <p className={styles.help}>¿Necesitas una cuenta? <span>Solicita tu acceso al administrador.</span></p>
          <div className={styles.connectionFooter}>{connectionIndicator}</div>
        </div>

      </section>
    </main>
  );
}
