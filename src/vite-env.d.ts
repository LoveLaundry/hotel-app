/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_USER_API_URL?: string
  readonly VITE_BILL_API_URL?: string
  /** Optional identity portal used for tag QR codes and live pages. */
  readonly VITE_IDENTITY_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
