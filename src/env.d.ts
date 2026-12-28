/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Public address of the source code, shown in the footer. */
  readonly VITE_REPO_URL?: string;
  /** Comma-separated MQTT brokers (wss://) for the phone link. Leave empty for the built-in list, or set to "off". */
  readonly VITE_LINK_BROKERS?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
declare const __BUILD_ID__: string;
declare const __PRECACHE__: string[];
