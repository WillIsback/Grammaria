/** API WebExtension utilisées : `browser` (Firefox) ou `chrome` (Chromium, promesses en MV3). */
import type { Reponse } from "./messages";

type Evenement<F> = { addListener(rappel: F): void };
type Message = { type: string; texte?: string };
export type Onglet = { id?: number };

interface Api {
  runtime: {
    connectNative(hote: string): {
      postMessage(message: unknown): void;
      disconnect(): void;
      onMessage: Evenement<(reponse: Reponse) => void>;
      onDisconnect: Evenement<() => void>;
    };
    onInstalled: Evenement<() => void>;
    onMessage: Evenement<(message: Message, _: unknown, repondre: (r: unknown) => void) => void>;
  };
  contextMenus: {
    create(options: { id: string; title: string; contexts: string[] }): void;
    onClicked: Evenement<(info: { frameId?: number }, onglet?: Onglet) => void>;
  };
  commands: { onCommand: Evenement<(commande: string, onglet?: Onglet) => void> };
  scripting: { executeScript(options: object): Promise<unknown> };
  tabs: { sendMessage(onglet: number, message: object, options: object): Promise<unknown> };
}

const global = globalThis as { browser?: Api; chrome?: Api };
export const api = (global.browser ?? global.chrome) as Api;
