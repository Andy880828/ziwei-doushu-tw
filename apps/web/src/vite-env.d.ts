/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 後端 API 的 base URL；不設＝同源的 /api（見 src/api/client.ts） */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
