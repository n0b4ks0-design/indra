import './styles.css';
import { createApp } from './ui/app';

const root = document.getElementById('app');
if (root) createApp(root);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e: unknown) => {
      console.warn('Service worker tidak terdaftar (PWA offline nonaktif; aplikasi tetap berjalan):', e);
    });
  });
}
