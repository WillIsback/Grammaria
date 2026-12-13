/**
 * Sous-ensemble des API WebExtension utilisé par l'extension : `browser`
 * (Firefox, promesses) ou `chrome` (Chromium, promesses en Manifest V3).
 */
import type { Reponse } from "./messages";

interface Evenement<F> {
  addListener(rappel: F): void;
}

export interface Onglet {
  id?: number;
  url?: string;
}

export interface Port {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: Evenement<(reponse: Reponse) => void>;
  onDisconnect: Evenement<() => void>;
}

export interface Api {
  runtime: {
    connectNative(hote: string): Port;
    onInstalled: Evenement<() => void>;
    onMessage: Evenement<
      (
        message: { type: string; texte?: string },
        _: unknown,
        repondre: (r: unknown) => void,
      ) => void
    >;
  };
  contextMenus: {
    create(options: { id: string; title: string; contexts: string[] }): void;
    onClicked: Evenement<(info: { frameId?: number }, onglet?: Onglet) => void>;
  };
  commands: { onCommand: Evenement<(commande: string, onglet?: Onglet) => void> };
  scripting: {
    executeScript(options: {
      target: { tabId: number; frameIds: number[] };
      files: string[];
    }): Promise<unknown>;
  };
  tabs: {
    sendMessage(onglet: number, message: unknown, options: { frameId: number }): Promise<unknown>;
  };
}

const global = globalThis as { browser?: Api; chrome?: Api };
export const api = (global.browser ?? global.chrome) as Api;
