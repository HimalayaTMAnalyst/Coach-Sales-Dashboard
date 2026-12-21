'use client';

import { useState } from 'react';
import { Eye, EyeOff, LoaderCircle, LockKeyhole } from 'lucide-react';

export default function LoginForm({ demo, demoPassword }: { demo: { username: string; label: string; name: string }[]; demoPassword?: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Login gagal.');
      window.location.assign('/');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Login gagal.');
      setLoading(false);
    }
  }

  return (
    <form className="login-form" onSubmit={submit}>
      <div className="login-form-head">
        <span><LockKeyhole size={17} /></span>
        <div><strong>Masuk</strong><small>Gunakan akun perusahaan Anda</small></div>
      </div>
      <label className="field"><span>Username</span>
        <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" required autoCapitalize="none" />
      </label>
      <label className="field"><span>Password</span>
        <div style={{ position: 'relative' }}>
          <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" required style={{ paddingRight: 46 }} />
          <button type="button" className="icon-button" style={{ position: 'absolute', right: 5, top: 5, border: 0 }} onClick={() => setShow((v) => !v)} aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'}>
            {show ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
      </label>
      {error && <p className="error-box">{error}</p>}
      <button className="btn primary block" style={{ marginTop: 20 }} disabled={loading}>
        {loading ? <><LoaderCircle className="spin" />Memeriksa…</> : 'Masuk'}
      </button>
      {demo.length > 0 && <div className="demo-accounts">
        <p>Akun demo{demoPassword ? ` · password: ${demoPassword}` : ''}</p>
        <div className="chips">
          {demo.map((d) => (
            <button key={d.username} type="button" className="chip" title={d.name} aria-pressed={username === d.username}
              onClick={() => { setUsername(d.username); if (demoPassword) setPassword(demoPassword); }}>{d.label}</button>
          ))}
        </div>
      </div>}
    </form>
  );
}
