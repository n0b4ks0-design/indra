import { captureAudioBurst } from '../sensors/telinga';
import { extractTapFeatures, tapFeatureVector, type TapFeatures } from '../fusion/features';
import { classifyKnn, type KnnExample, type KnnResult } from '../fusion/knn';
import { checkChange, deleteBaseline, listBaselines, saveBaseline, type TimeBaseline } from '../fusion/timeMachine';
import { runDetective, type DetectiveAnswer } from '../ai/detective';
import { answerRoom } from '../ai/ask';
import { clearAIConfig, getAIConfig, isAIEnabled, setAIConfig } from '../ai/provider';
import { summaryLines, fmtNum } from '../ai/summary';
import { getLatest, listLatest, record, subscribe, summary, type Entry } from '../core/store';
import { kvGet, kvSet } from '../memory/db';
import { $, esc, measurementHtml, setStatus, sleep } from './dom';

const KNN_KEY = 'knn:examples';

interface StoredExample extends KnnExample {
  at: number;
}

export function sidikJariPanel(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="page-title">Fusi / Sidik Jari Benda</div>
    <div class="card">
      <h2>Sidik Jari Benda <span class="tag">k-NN di perangkat</span></h2>
      <p class="lead">Ketuk benda dengan kuku/kunci di dekat mikrofon. INDRA mengambil ciri bunyi dan getaran ketukan, lalu mencocokkannya dengan contoh berlabel yang KAMU rekam sendiri. Harus dilatih pengguna dulu. Bila ketukan jauh dari semua contoh, jawabannya "tidak yakin".</p>
      <div class="row">
        <label class="field" style="flex:1;min-width:200px">Label benda (mis. "galon penuh", "tembok berongga")
          <input id="k-label" type="text" maxlength="40" placeholder="nama benda" />
        </label>
        <label class="field inline-num">Ambang jarak
          <input id="k-thresh" type="number" step="0.1" min="0.3" max="5" value="1.5" />
        </label>
      </div>
      <div class="row">
        <button id="k-record" class="btn primary">Rekam contoh (2,5 detik)</button>
        <button id="k-recognize" class="btn">Kenali ketukan (2 detik)</button>
        <button id="k-clear" class="btn danger">Hapus semua contoh</button>
      </div>
      <div class="status info" id="k-status">Tekan Rekam contoh, lalu ketuk benda 2–3 kali setelah perekaman mulai.</div>
    </div>
    <div class="card"><h3>Hasil pengenalan</h3><div id="k-result" class="empty">Belum ada.</div></div>
    <div class="card"><h3>Contoh terlatih</h3><div id="k-list" class="empty">Belum ada contoh.</div></div>`;
  const status = $('#k-status', root);
  const labelInput = $<HTMLInputElement>('#k-label', root);
  const threshInput = $<HTMLInputElement>('#k-thresh', root);
  const recordBtn = $<HTMLButtonElement>('#k-record', root);
  const recogBtn = $<HTMLButtonElement>('#k-recognize', root);
  const clearBtn = $<HTMLButtonElement>('#k-clear', root);
  const resultEl = $('#k-result', root);
  const listEl = $('#k-list', root);
  let examples: StoredExample[] = [];
  let busy = false;

  const renderList = (): void => {
    if (examples.length === 0) {
      listEl.className = 'empty';
      listEl.textContent = 'Belum ada contoh.';
      return;
    }
    const counts = new Map<string, number>();
    for (const e of examples) counts.set(e.label, (counts.get(e.label) ?? 0) + 1);
    listEl.className = 'list';
    listEl.innerHTML = [...counts.entries()]
      .map(([label, n]) => `<div class="item"><span class="grow">${esc(label)}</span><span class="val">${n} contoh</span></div>`)
      .join('');
  };
  const persist = async (): Promise<void> => {
    try {
      await kvSet(KNN_KEY, examples);
    } catch (e) {
      setStatus(status, 'Gagal menyimpan ke IndexedDB: ' + (e as Error).message, 'err');
    }
  };
  void kvGet<StoredExample[]>(KNN_KEY)
    .then((rows) => {
      if (Array.isArray(rows)) examples = rows;
      renderList();
    })
    .catch((e: Error) => setStatus(status, 'Gagal memuat contoh: ' + e.message, 'err'));

  const setBusy = (b: boolean): void => {
    busy = b;
    recordBtn.disabled = b;
    recogBtn.disabled = b;
    clearBtn.disabled = b;
  };

  recordBtn.addEventListener('click', async () => {
    if (busy) return;
    const label = labelInput.value.trim();
    if (!label) {
      setStatus(status, 'Isi label benda dulu.', 'err');
      return;
    }
    setBusy(true);
    setStatus(status, 'Merekam 2,5 detik — ketuk benda 2–3 kali SEKARANG.', 'info');
    try {
      const burst = await captureAudioBurst(2500);
      const f: TapFeatures | null = extractTapFeatures(burst.samples, burst.sampleRate);
      if (!f) {
        setStatus(status, 'Tidak ada ketukan yang cukup keras terekam. Dekatkan benda ke mikrofon dan ketuk lebih keras.', 'err');
        return;
      }
      examples.push({ label, features: tapFeatureVector(f), at: Date.now() });
      await persist();
      renderList();
      setStatus(status, `Contoh "${label}" disimpan. Ciri: ${f.dominantHz.toFixed(0)} Hz, sentroid ${f.centroidHz.toFixed(0)} Hz, peluruhan ${f.decayMs.toFixed(0)} ms, kerataan ${f.flatness.toFixed(3)}. Total ${examples.length} contoh.`, 'ok');
    } catch (e) {
      setStatus(status, 'Rekaman gagal: ' + (e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  });

  recogBtn.addEventListener('click', async () => {
    if (busy) return;
    if (examples.length === 0) {
      setStatus(status, 'Belum ada contoh berlabel. Rekam contoh dulu minimal 2 label.', 'err');
      return;
    }
    const threshold = parseFloat(threshInput.value);
    const maxDist = Number.isFinite(threshold) && threshold > 0 ? threshold : 1.5;
    setBusy(true);
    setStatus(status, 'Merekam 2 detik — ketuk benda SEKARANG.', 'info');
    try {
      const burst = await captureAudioBurst(2000);
      const f = extractTapFeatures(burst.samples, burst.sampleRate);
      if (!f) {
        setStatus(status, 'Ketukan terlalu pelan atau tidak terekam.', 'err');
        return;
      }
      const res: KnnResult = classifyKnn(examples, tapFeatureVector(f), 3, maxDist);
      const votes = Object.entries(res.votes).map(([k, v]) => `${k}: ${v}`).join(', ') || '—';
      if (res.label === null) {
        resultEl.innerHTML = `<div class="m bad"><div class="m-t">Hasil</div><div class="m-v">tidak yakin</div><div class="m-m">${esc(res.reason ?? 'Terlalu jauh dari semua contoh')}. Keyakinan ${res.confidence}/100. Jarak terdekat ${res.nearestDistance.toFixed(2)}. Ambang ${maxDist}. Coba rekam contoh untuk benda ini atau naikkan ambang.</div></div>`;
        setStatus(status, 'tidak yakin — ketukan tidak mirip contoh mana pun.', 'info');
      } else {
        resultEl.innerHTML = `<div class="m good"><div class="m-t">Hasil</div><div class="m-v">${esc(res.label)}</div><div class="conf"><span>keyakinan ${res.confidence}/100</span><div class="bar"><i style="width:${res.confidence}%"></i></div></div><div class="m-m">k-NN (k=3) pada ciri [frekuensi dominan, sentroid, waktu peluruhan, kerataan spektral] yang dinormalisasi z-score; jarak terdekat ${res.nearestDistance.toFixed(2)} (ambang ${maxDist}); suara ${votes}; ${examples.length} contoh milik pengguna; ciri ketukan: ${f.dominantHz.toFixed(0)} Hz / ${f.centroidHz.toFixed(0)} Hz / ${f.decayMs.toFixed(0)} ms / ${f.flatness.toFixed(3)}. Semua diproses di perangkat.</div></div>`;
        setStatus(status, `Dikenali: ${res.label} (keyakinan ${res.confidence}/100).`, 'ok');
      }
    } catch (e) {
      setStatus(status, 'Rekaman gagal: ' + (e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  });

  clearBtn.addEventListener('click', async () => {
    examples = [];
    await persist();
    renderList();
    resultEl.className = 'empty';
    resultEl.textContent = 'Belum ada.';
    setStatus(status, 'Semua contoh dihapus.', 'info');
  });
  return () => undefined;
}

export function detektifPanel(root: HTMLElement): () => void {
  const cfg = getAIConfig();
  root.innerHTML = `
    <div class="page-title">AI / Detektif</div>
    <div class="card">
      <h2>Detektif <span class="tag">dugaan · alternatif · langkah berikutnya</span></h2>
      <p class="lead">Detektif mengirim HANYA ringkasan angka (nilai, satuan, ketidakpastian, keyakinan, metode) ke penyedia LLM yang kamu isi sendiri. Tidak ada data mentah, tidak ada foto, tidak ada audio. Tanpa AI, aplikasi tetap berjalan dengan saran lokal. Kunci API hanya disimpan di sessionStorage tab ini dan tidak pernah ditanam di kode.</p>
      <div class="grid2">
        <label class="field">Base URL (OpenAI-compatible)<input id="ai-url" type="text" value="${esc(cfg?.baseUrl ?? 'https://api.openai.com/v1')}" /></label>
        <label class="field">Model<input id="ai-model" type="text" value="${esc(cfg?.model ?? 'gpt-4o-mini')}" /></label>
        <label class="field">Kunci API (disimpan di sesi tab ini saja)<input id="ai-key" type="password" autocomplete="off" placeholder="${cfg ? 'tersimpan di sesi' : 'sk-...'}" /></label>
      </div>
      <div class="row"><button id="ai-save" class="btn">Simpan konfigurasi AI</button><button id="ai-off" class="btn danger">Matikan AI</button></div>
      <div class="status info" id="ai-status"></div>
    </div>
    <div class="card">
      <h3>Ringkasan angka yang akan dikirim</h3>
      <pre class="out" id="d-sum">Belum ada angka terukur.</pre>
      <div class="row"><button id="d-run" class="btn primary">Analisis</button></div>
      <div id="d-result" class="empty">Tekan Analisis setelah ada minimal satu hasil pengukuran.</div>
    </div>`;
  const aiStatus = $('#ai-status', root);
  const sumEl = $('#d-sum', root);
  const resultEl = $('#d-result', root);
  const renderAi = (): void => {
    if (isAIEnabled()) setStatus(aiStatus, 'AI AKTIF — ringkasan angka akan dikirim ke ' + (getAIConfig()?.baseUrl ?? ''), 'ok');
    else setStatus(aiStatus, 'AI NONAKTIF — mode lokal saja. Tidak ada data dikirim ke luar perangkat.', 'info');
  };
  const renderSum = (): void => {
    const lines = summaryLines(summary());
    sumEl.textContent = lines.length ? lines.join('\n') : 'Belum ada angka terukur.';
  };
  renderAi();
  renderSum();
  const unsub = subscribe(renderSum);
  $('#ai-save', root).addEventListener('click', () => {
    const baseUrl = $<HTMLInputElement>('#ai-url', root).value.trim();
    const model = $<HTMLInputElement>('#ai-model', root).value.trim();
    const keyInput = $<HTMLInputElement>('#ai-key', root);
    const apiKey = keyInput.value.trim() || getAIConfig()?.apiKey || '';
    if (!baseUrl || !model || !apiKey) {
      setStatus(aiStatus, 'Base URL, model, dan kunci API wajib diisi.', 'err');
      return;
    }
    if (!/^https:\/\//i.test(baseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(baseUrl)) {
      setStatus(aiStatus, 'Base URL harus HTTPS (atau http://localhost untuk server lokal).', 'err');
      return;
    }
    setAIConfig({ baseUrl, model, apiKey });
    keyInput.value = '';
    renderAi();
  });
  $('#ai-off', root).addEventListener('click', () => {
    clearAIConfig();
    renderAi();
  });
  $('#d-run', root).addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('#d-run', root);
    btn.disabled = true;
    resultEl.className = 'empty';
    resultEl.textContent = isAIEnabled() ? 'Menunggu balasan AI…' : 'Menyusun saran lokal…';
    try {
      const ans: DetectiveAnswer = await runDetective(summary());
      const list = (title: string, items: string[]): string =>
        `<h3 style="margin-top:10px">${esc(title)}</h3>` + (items.length ? `<ul class="clean">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<div class="empty">—</div>');
      resultEl.className = '';
      resultEl.innerHTML =
        `<div class="pill ${ans.source === 'ai' ? 'ok' : 'warn'}">sumber: ${ans.source === 'ai' ? 'AI' : 'lokal'}</div>` +
        (ans.note ? `<div class="status info">${esc(ans.note)}</div>` : '') +
        list('Dugaan', ans.dugaan) +
        list('Alternatif', ans.alternatif) +
        list('Pengukuran berikutnya yang paling membedakan', ans.pengukuran_berikutnya);
    } catch (e) {
      setStatus(aiStatus, 'Analisis gagal: ' + (e as Error).message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
  return () => unsub();
}

export function mesinWaktuPanel(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="page-title">Memori / Mesin Waktu</div>
    <div class="card">
      <h2>Mesin Waktu <span class="tag">garis dasar IndexedDB</span></h2>
      <p class="lead">Simpan "kondisi normal" dari angka terakhir tiap modul. Saat kondisi berubah, INDRA memperingatkan bila selisih melewati toleransi = max(3 × ketidakpastian, 5% nilai dasar). Semua garis dasar disimpan di perangkat (IndexedDB).</p>
    </div>
    <div class="card"><h3>Angka terakhir</h3><div id="w-now" class="list"><div class="empty">Belum ada angka. Jalankan modul dulu.</div></div></div>
    <div class="card">
      <h3>Garis dasar tersimpan</h3>
      <div id="w-base" class="list"><div class="empty">Belum ada garis dasar.</div></div>
      <div class="row"><button id="w-check" class="btn primary">Periksa semua terhadap angka sekarang</button></div>
      <div id="w-result"></div>
    </div>`;
  const nowEl = $('#w-now', root);
  const baseEl = $('#w-base', root);
  const resultEl = $('#w-result', root);
  let baselines: TimeBaseline[] = [];

  const renderNow = (): void => {
    const rows = listLatest().filter((e) => e.measurement.value !== null);
    if (rows.length === 0) {
      nowEl.innerHTML = '<div class="empty">Belum ada angka. Jalankan modul dulu.</div>';
      return;
    }
    nowEl.innerHTML = rows
      .map((e) => {
        const m = e.measurement;
        return `<div class="item"><span class="grow">${esc(e.label)} <span class="sub">· ${esc(e.module)}/${esc(e.action)}</span></span><span class="val">${esc(fmtNum(m.value as number))}${m.uncertainty !== null ? ' ± ' + esc(fmtNum(m.uncertainty)) : ''} ${esc(m.unit)}</span><button class="btn" data-save="${esc(e.module)}:${esc(e.action)}">Simpan dasar</button></div>`;
      })
      .join('');
    nowEl.querySelectorAll<HTMLButtonElement>('[data-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.save ?? '';
        const [mod, act] = key.split(':');
        const entry = listLatest().find((x) => x.module === mod && x.action === act);
        if (!entry) return;
        try {
          await saveBaseline(entry);
          await refreshBase();
        } catch (e) {
          resultEl.innerHTML = `<div class="status err">Gagal menyimpan garis dasar: ${esc((e as Error).message)}</div>`;
        }
      });
    });
  };

  const refreshBase = async (): Promise<void> => {
    try {
      baselines = await listBaselines();
    } catch (e) {
      baseEl.innerHTML = `<div class="status err">Gagal membaca IndexedDB: ${esc((e as Error).message)}</div>`;
      return;
    }
    if (baselines.length === 0) {
      baseEl.innerHTML = '<div class="empty">Belum ada garis dasar.</div>';
      return;
    }
    baseEl.innerHTML = baselines
      .map(
        (b) =>
          `<div class="item"><span class="grow">${esc(b.label)} <span class="sub">· ${esc(b.module)}/${esc(b.action)} · dasar ${esc(fmtNum(b.mean))} ± ${esc(fmtNum(b.uncertainty))} ${esc(b.unit)} · ${esc(new Date(b.createdAt).toLocaleString('id-ID'))}</span></span><button class="btn danger" data-del="${esc(b.id)}">Hapus</button></div>`
      )
      .join('');
    baseEl.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await deleteBaseline(btn.dataset.del ?? '');
        await refreshBase();
      });
    });
  };

  $('#w-check', root).addEventListener('click', () => {
    if (baselines.length === 0) {
      resultEl.innerHTML = '<div class="status info">Belum ada garis dasar untuk diperiksa.</div>';
      return;
    }
    resultEl.innerHTML = baselines
      .map((b) => {
        const cur = getLatest(b.module, b.action);
        if (!cur || cur.value === null) {
          return `<div class="item"><span class="grow">${esc(b.label)}</span><span class="pill warn">belum ada angka baru — ukur ulang modul ${esc(b.module)}</span></div>`;
        }
        const c = checkChange(cur.value, b);
        return `<div class="item"><span class="grow">${esc(c.message)}</span><span class="pill ${c.changed ? 'err' : 'ok'}">${c.changed ? 'BERUBAH' : 'stabil'}</span></div>`;
      })
      .join('');
  });

  renderNow();
  void refreshBase();
  const unsub = subscribe(renderNow);
  return () => unsub();
}

export function tanyaPanel(root: HTMLElement): () => void {
  root.innerHTML = `
    <div class="page-title">AI / Tanya Ruangan</div>
    <div class="card">
      <h2>Tanya Ruangan <span class="tag">bahasa biasa</span></h2>
      <p class="lead">Tanya dengan bahasa biasa, misalnya "Kenapa kipas ini berisik?". INDRA memilih angka yang relevan dan menjawab. Tanpa AI, mode lokal menampilkan angka terkait tanpa menafsirkan. Dengan AI, hanya ringkasan angka yang dikirim (atur di panel Detektif).</p>
      <label class="field">Pertanyaan<textarea id="q-text" maxlength="400" placeholder="Kenapa kipas ini berisik?"></textarea></label>
      <div class="row"><button id="q-ask" class="btn primary">Tanya</button><button id="q-ex1" class="btn">Contoh: Kenapa kipas ini berisik?</button></div>
      <div id="q-result"></div>
    </div>`;
  const input = $<HTMLTextAreaElement>('#q-text', root);
  const resultEl = $('#q-result', root);
  const ask = async (): Promise<void> => {
    const q = input.value.trim();
    if (!q) {
      resultEl.innerHTML = '<div class="status err">Tulis pertanyaan dulu.</div>';
      return;
    }
    const btn = $<HTMLButtonElement>('#q-ask', root);
    btn.disabled = true;
    resultEl.innerHTML = '<div class="status info">Menjawab…</div>';
    try {
      const ans = await answerRoom(q, summary());
      const used = ans.used.length ? `<div class="kv" style="margin-top:8px">Angka dipakai (${ans.used.length}): ${ans.used.map((e) => esc(e.module + '/' + e.action)).join(', ')}</div>` : '';
      resultEl.innerHTML = `<div class="pill ${ans.source === 'ai' ? 'ok' : 'warn'}">sumber: ${ans.source === 'ai' ? 'AI' : 'lokal'}</div><pre class="out">${esc(ans.answer)}</pre>${used}`;
    } catch (e) {
      resultEl.innerHTML = `<div class="status err">Gagal: ${esc((e as Error).message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  };
  $('#q-ask', root).addEventListener('click', () => void ask());
  $('#q-ex1', root).addEventListener('click', () => {
    input.value = 'Kenapa kipas ini berisik?';
  });
  return () => undefined;
}

// ekspor untuk panel lain yang butuh daftar entry
export { getLatest, sleep, record };
