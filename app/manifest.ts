import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Himalaya Sales Activity & Coaching',
    short_name: 'Himalaya Coach',
    description: 'Sales tracking, Go-to-Market activity, coaching & early warning',
    start_url: '/',
    display: 'standalone',
    background_color: '#f4f7f1',
    theme_color: '#006b54',
    lang: 'id',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
