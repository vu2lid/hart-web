<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';

const INT32_MIN = 0; // HART seems happiest with non-negative seeds
const INT32_MAX = 0x7fffffff; // 2,147,483,647

const prompt = ref('');
const seed = ref<number | null>(null);
const embedMetadata = ref(true);
const loading = ref(false);
const error = ref<string | null>(null);
const resultUrl = ref<string | null>(null);
const durationMs = ref<number | null>(null);

const canSubmit = computed(() => !loading.value && prompt.value.trim().length > 0);
const seedPlaceholder = 42;

function clampSeed(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  let n = Number(v);
  if (!Number.isFinite(n)) return null;
  n = Math.trunc(n);
  if (n < INT32_MIN) n = INT32_MIN;
  if (n > INT32_MAX) n = INT32_MAX;
  return n;
}

function normalizeSeedInPlace() {
  seed.value = clampSeed(seed.value);
}

async function generate() {
  error.value = null;
  resultUrl.value = null;
  durationMs.value = null;

  const body: any = {
    prompt: prompt.value.trim(),
    embedMetadata: embedMetadata.value,
  };

  // normalize seed before sending
  normalizeSeedInPlace();
  if (seed.value !== null) {
    if (!Number.isInteger(seed.value)) {
      error.value = 'Seed must be an integer';
      return;
    }
    if (seed.value < INT32_MIN || seed.value > INT32_MAX) {
      error.value = `Seed must be between ${INT32_MIN} and ${INT32_MAX}`;
      return;
    }
    body.seed = seed.value;
  }

  if (!body.prompt) {
    error.value = 'Prompt required';
    return;
  }

  loading.value = true;
  try {
    const started = performance.now();
    const res: any = await $fetch('/api/generate', { method: 'POST', body });
    durationMs.value = Math.round(performance.now() - started);

    if (res?.ok && res?.file) {
      resultUrl.value = res.file;
      if (typeof res.duration_ms === 'number') durationMs.value = res.duration_ms;
    } else {
      error.value = res?.error || 'generation_failed';
    }
  } catch (e: any) {
    error.value = e?.data?.error || e?.message || 'request_failed';
  } finally {
    loading.value = false;
  }
}

function randomizeSeed() {
  // Uniform 31-bit non-negative integer [0, INT32_MAX]
  const rnd = Math.floor(Math.random() * (INT32_MAX + 1));
  seed.value = rnd;
}

async function copyUrl() {
  if (!resultUrl.value) return;
  try {
    await navigator.clipboard.writeText(location.origin + resultUrl.value);
  } catch {
    /* ignore */
  }
}

function openInNewTab() {
  if (!resultUrl.value) return;
  const a = document.createElement('a');
  a.href = resultUrl.value;
  a.target = '_blank';
  a.rel = 'noopener';
  a.click();
}

function resetAll() {
  prompt.value = '';
  seed.value = null;
  embedMetadata.value = true;
  resultUrl.value = null;
  error.value = null;
  durationMs.value = null;
}

onMounted(() => {
  const el = document.getElementById('prompt-input') as HTMLTextAreaElement | null;
  el?.focus();
});
</script>

<template>
  <main class="shell">
    <header class="header">
      <div class="title">
        <span class="dot"></span>
        <h1>HART — Text → Image (Local)</h1>
      </div>
      <nav class="actions">
        <button
          class="btn ghost"
          @click="resetAll"
          :disabled="loading"
          title="Clear form (and result)"
        >
          Reset
        </button>
        <a class="btn ghost" href="/_debug" target="_blank" rel="noopener" title="Health check"
          >Health</a
        >
      </nav>
    </header>

    <form class="card form" @submit.prevent="generate">
      <div class="row">
        <label for="prompt-input">Prompt <span class="req">*</span></label>
        <textarea
          id="prompt-input"
          v-model="prompt"
          rows="4"
          class="input textarea"
          placeholder="Describe your image (e.g., 'sunset drone view of a city in the Swiss Alps, 35mm, golden hour')"
        />
        <p class="hint">
          Keep it concise; very long prompts may be truncated by the backend (max length policy).
        </p>
      </div>

      <div class="row columns">
        <div class="col">
          <label for="seed-input">Seed <span class="muted">(0–2,147,483,647)</span></label>
          <div class="seed-row">
            <input
              id="seed-input"
              v-model.number="seed"
              @change="normalizeSeedInPlace"
              @blur="normalizeSeedInPlace"
              type="number"
              class="input"
              :placeholder="String(seedPlaceholder)"
              :min="INT32_MIN"
              :max="INT32_MAX"
              :disabled="loading"
            />
            <button type="button" class="btn ghost" @click="randomizeSeed" :disabled="loading">
              Randomize
            </button>
          </div>
          <p class="hint">Re-use the same seed to reproduce a look.</p>
        </div>

        <div class="col">
          <label class="checkbox">
            <input type="checkbox" v-model="embedMetadata" :disabled="loading" />
            <span>Embed metadata (iTXt)</span>
          </label>
          <p class="hint">Stores prompt/params inside the PNG for portability.</p>
        </div>
      </div>

      <div class="row submit-row">
        <button class="btn primary" :disabled="!canSubmit">
          <span v-if="loading" class="spinner" aria-hidden="true"></span>
          {{ loading ? 'Generating…' : 'Generate' }}
        </button>
        <span v-if="error" class="error">{{ error }}</span>
      </div>
    </form>

    <section v-if="resultUrl" class="card result">
      <div class="result-bar">
        <div class="meta">
          <strong>Result</strong>
          <span v-if="durationMs !== null" class="chip">{{ durationMs }} ms</span>
          <span v-if="seed !== null" class="chip">seed: {{ seed }}</span>
          <a :href="resultUrl" download class="chip link">Download</a>
        </div>
        <div class="result-actions">
          <button class="btn ghost" @click="copyUrl">Copy URL</button>
          <button class="btn ghost" @click="openInNewTab">Open</button>
        </div>
      </div>
      <div class="img-wrap">
        <img :src="resultUrl" alt="Generated image" />
      </div>
    </section>

    <footer class="footer">
      <p>
        Running locally. Generation uses GPU via the HART CLI; networking is disabled in the runtime
        container for reproducibility.
      </p>
    </footer>
  </main>
</template>

<style>
:root {
  color-scheme: light dark;
  --bg: #0b0c10;
  --panel: #111217;
  --muted: #8c8f98;
  --border: #23242c;
  --text: #e8e9ee;
  --accent: #6ca0ff;
  --accent-2: #8fd3ff;
  --danger: #ff6b73;
  --ok: #4dd29c;
  --shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
}

@media (prefers-color-scheme: light) {
  :root {
    --bg: #f6f7fb;
    --panel: #ffffff;
    --muted: #5f6673;
    --border: #e6e7ee;
    --text: #14151a;
    --accent: #2f6bff;
    --accent-2: #1890ff;
    --danger: #d64045;
    --ok: #13966b;
    --shadow: 0 10px 24px rgba(22, 26, 40, 0.08);
  }
}

* {
  box-sizing: border-box;
}
html,
body,
#__nuxt {
  height: 100%;
}
body {
  margin: 0;
  background:
    radial-gradient(1200px 600px at 10% -10%, rgba(108, 160, 255, 0.12), transparent 40%),
    radial-gradient(900px 500px at 90% -20%, rgba(24, 144, 255, 0.1), transparent 50%), var(--bg);
  color: var(--text);
  font:
    16px/1.4 system-ui,
    -apple-system,
    Segoe UI,
    Roboto,
    Ubuntu,
    Cantarell,
    'Helvetica Neue',
    Arial,
    'Noto Sans';
}

/* Layout */
.shell {
  max-width: 980px;
  margin: 0 auto;
  padding: 28px 20px 60px;
}
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18px;
}
.title {
  display: flex;
  align-items: center;
  gap: 10px;
}
.title .dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: var(--ok);
  box-shadow: 0 0 0 3px rgba(77, 210, 156, 0.15);
}
.header h1 {
  font-size: 18px;
  margin: 0;
  font-weight: 650;
  letter-spacing: 0.2px;
}
.actions {
  display: flex;
  gap: 8px;
}

/* Cards & form */
.card {
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.02), rgba(255, 255, 255, 0)), var(--panel);
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: var(--shadow);
}
.form {
  padding: 16px;
}
.row {
  margin-bottom: 14px;
}
.row:last-child {
  margin-bottom: 0;
}
.columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
@media (max-width: 760px) {
  .columns {
    grid-template-columns: 1fr;
  }
}

label {
  display: block;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 6px;
  letter-spacing: 0.2px;
}
.req {
  color: var(--danger);
  margin-left: 2px;
}
.muted {
  color: var(--muted);
  font-weight: 500;
}

.input {
  width: 100%;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text);
  border-radius: 10px;
  padding: 10px 12px;
  outline: none;
  transition:
    border 0.15s ease,
    box-shadow 0.15s ease;
}
.input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px rgba(108, 160, 255, 0.2);
}

.textarea {
  min-height: 92px;
  resize: vertical;
}

.seed-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.checkbox {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.hint {
  margin: 6px 2px 0;
  color: var(--muted);
  font-size: 12px;
}

/* Buttons */
.btn {
  -webkit-tap-highlight-color: transparent;
  border: 1px solid var(--border);
  background: var(--panel);
  color: var(--text);
  padding: 8px 12px;
  border-radius: 10px;
  cursor: pointer;
  transition:
    transform 0.03s ease,
    border 0.15s ease,
    background 0.15s ease,
    color 0.15s ease;
}
.btn:hover {
  border-color: var(--accent);
}
.btn:active {
  transform: translateY(1px);
}
.btn[disabled] {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn.primary {
  background: linear-gradient(180deg, var(--accent), var(--accent-2));
  color: white;
  border: none;
}
.btn.primary:hover {
  filter: brightness(1.02);
}
.btn.ghost {
  background: transparent;
}

/* Submit row / status */
.submit-row {
  display: flex;
  gap: 12px;
  align-items: center;
}
.error {
  color: var(--danger);
  font-size: 13px;
}

/* Spinner */
.spinner {
  width: 14px;
  height: 14px;
  display: inline-block;
  margin-right: 8px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.5);
  border-top-color: white;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* Result */
.result {
  margin-top: 18px;
  overflow: hidden;
}
.result-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
}
.meta {
  display: flex;
  align-items: center;
  gap: 10px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 999px;
  border: 1px solid var(--border);
  color: var(--muted);
}
.chip.link {
  text-decoration: none;
  cursor: pointer;
}
.result-actions {
  display: flex;
  gap: 8px;
}
.img-wrap {
  padding: 12px;
}
.img-wrap img {
  max-width: 100%;
  border-radius: 12px;
  display: block;
  border: 1px solid var(--border);
}

/* Footer */
.footer {
  color: var(--muted);
  font-size: 12px;
  margin: 18px 4px 0;
}
</style>
