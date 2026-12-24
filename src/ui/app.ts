import { startRadar } from './radar';
import { $ } from './dom';
import { getarPanel, telingaPanel, mataPanel } from './panels-basic';
import { gemaPanel, medanPanel, cahayaPanel, nadiPanel, satelitPanel } from './panels-field';
import { sidikJariPanel, detektifPanel, mesinWaktuPanel, tanyaPanel } from './panels-fusion';
import { petaPanel, sinestesiaPanel, labSakuPanel, pabrikPanel } from './panels-extra';
import { izinPanel } from './panels-system';

interface PanelDef {
  id: string;
  title: string;
  group: string;
  render: (root: HTMLElement) => void | (() => void);
}

const PANELS: PanelDef[] = [
  { id: 'getar', title: 'Getar', group: 'Modul', render: getarPanel },
  { id: 'telinga', title: 'Telinga', group: 'Modul', render: telingaPanel },
  { id: 'mata', title: 'Mata', group: 'Modul', render: mataPanel },
  { id: 'gema', title: 'Gema', group: 'Modul', render: gemaPanel },
  { id: 'medan', title: 'Medan', group: 'Modul', render: medanPanel },
  { id: 'cahaya', title: 'Cahaya', group: 'Modul', render: cahayaPanel },
  { id: 'nadi', title: 'Nadi', group: 'Modul', render: nadiPanel },
  { id: 'satelit', title: 'Satelit', group: 'Modul', render: satelitPanel },
  { id: 'sidik', title: 'Sidik Jari Benda', group: 'Fusi & AI', render: sidikJariPanel },
  { id: 'detektif', title: 'Detektif', group: 'Fusi & AI', render: detektifPanel },
  { id: 'waktu', title: 'Mesin Waktu', group: 'Fusi & AI', render: mesinWaktuPanel },
  { id: 'tanya', title: 'Tanya Ruangan', group: 'Fusi & AI', render: tanyaPanel },
  { id: 'pabrik', title: 'Pabrik Indera', group: 'Fusi & AI', render: pabrikPanel },
  { id: 'peta', title: 'Peta Tak Kasatmata', group: 'Eksperimen', render: petaPanel },
  { id: 'sinestesia', title: 'Sinestesia', group: 'Eksperimen', render: sinestesiaPanel },
  { id: 'lab', title: 'Laboratorium Saku', group: 'Eksperimen', render: labSakuPanel },
  { id: 'izin', title: 'Izin & Dukungan', group: 'Sistem', render: izinPanel },
];

export function createApp(root: HTMLElement): void {
  root.innerHTML = `
    <div class="shell">
      <aside class="side">
        <div class="brand">
          <canvas id="radar" aria-hidden="true"></canvas>
          <div>
            <h1>INDRA</h1>
            <p class="tagline">Ukur yang terlihat, dengarkan yang tersembunyi.</p>
          </div>
        </div>
        <nav id="nav" aria-label="Menu modul"></nav>
        <footer class="foot">HP sebagai alat indera digital.<br/>Data mentah tetap di perangkat.<br/>Tanpa pengenalan wajah, pelacakan orang, atau penyadapan.</footer>
      </aside>
      <main class="main" id="main"></main>
    </div>`;
  const nav = $('#nav', root);
  const main = $('#main', root);
  const radar = $<HTMLCanvasElement>('#radar', root);
  const stopRadar = startRadar(radar);
  let cleanup: (() => void) | void;
  const buttons = new Map<string, HTMLButtonElement>();
  let lastGroup = '';

  for (const p of PANELS) {
    if (p.group !== lastGroup) {
      lastGroup = p.group;
      const g = document.createElement('div');
      g.className = 'nav-group';
      g.textContent = p.group;
      nav.appendChild(g);
    }
    const btn = document.createElement('button');
    btn.className = 'nav-btn';
    btn.type = 'button';
    btn.innerHTML = `<span class="dot"></span><span>${p.title}</span>`;
    btn.addEventListener('click', () => navigate(p.id, true));
    nav.appendChild(btn);
    buttons.set(p.id, btn);
  }

  const navigate = (id: string, push: boolean): void => {
    const panel = PANELS.find((p) => p.id === id) ?? PANELS[0];
    if (typeof cleanup === 'function') {
      try {
        cleanup();
      } catch (e) {
        console.error('Gagal membersihkan panel sebelumnya', e);
      }
    }
    cleanup = undefined;
    buttons.forEach((b, key) => b.classList.toggle('active', key === panel.id));
    main.innerHTML = '';
    try {
      cleanup = panel.render(main);
    } catch (e) {
      const err = document.createElement('div');
      err.className = 'status err';
      err.textContent = 'Panel gagal dirender: ' + (e as Error).message;
      main.appendChild(err);
    }
    if (push && location.hash !== '#' + panel.id) history.replaceState(null, '', '#' + panel.id);
    window.scrollTo({ top: 0 });
  };

  window.addEventListener('hashchange', () => navigate(location.hash.replace('#', ''), false));
  window.addEventListener('beforeunload', () => {
    if (typeof cleanup === 'function') cleanup();
    stopRadar();
  });
  navigate(location.hash.replace('#', '') || PANELS[0].id, false);
}
