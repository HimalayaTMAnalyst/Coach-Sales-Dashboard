import Link from 'next/link';
import Image from 'next/image';

export default function NotFound() {
  return <main className="login-form-panel" style={{ background: 'var(--paper)' }}>
    <div style={{ textAlign: 'center', maxWidth: 420 }}>
      <Image src="/himalaya-logo.png" alt="Himalaya" width={140} height={50} />
      <p className="section-kicker" style={{ marginTop: 28 }}>404</p>
      <h1>Halaman tidak ditemukan</h1>
      <p style={{ color: 'var(--muted)', lineHeight: 1.6 }}>Item ini tidak ada, atau berada di luar hierarchy Anda.</p>
      <Link className="btn primary" href="/" style={{ marginTop: 12 }}>Kembali ke Hari ini</Link>
    </div>
  </main>;
}
