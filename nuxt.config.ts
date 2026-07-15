// nuxt.config.ts
export default defineNuxtConfig({
  devtools: false,

  app: {
    baseURL: process.env.NUXT_APP_BASE_URL || '/',
  },

  runtimeConfig: {
    // Server-only
    modelPath: process.env.MODEL_PATH || '/workspace/models/hart-0.7b-1024px/llm',
    textModelPath: process.env.TEXT_MODEL_PATH || '/workspace/models/Qwen2-VL-1.5B-Instruct',

    // ✅ container-friendly default
    outDir: process.env.OUT_DIR || '/workspace/outputs/hart_samples',

    maxPromptLen: Number(process.env.MAX_PROMPT_LEN || 600),
    queueSize: Number(process.env.QUEUE_SIZE || 1),
    timeoutSecs: Number(process.env.TIMEOUT_SECS || 300),
    verbose: (process.env.VERBOSE ?? 'true').toLowerCase() !== 'false',
  },
});
