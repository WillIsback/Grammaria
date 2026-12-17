// Télémétrie importée en premier : elle installe le fournisseur de traces
// OpenTelemetry (export OTLP) avant toute autre chose. Elle n'instrumente pas
// le SDK OpenAI : les traces sont créées à la main par `api/handler.ts`.
import "./telemetry.ts";

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import OpenAI from "openai";
import { creerGestionnaire } from "./api/handler.ts";
import type { FragmentModele, ModeleDeps } from "./api/deps.ts";
import { config } from "./config.ts";
import { GrammarChecker } from "./grammar.ts";
import { activerTurbo } from "./src/analysis/regles/seuils.ts";
import { activerTemoins } from "./src/analysis/regles/temoins.ts";
import { avecEnTetesSecurite, cheminStatique } from "./statique.ts";
import { Journal } from "./journal.ts";
import { ouvrirPiloteBun } from "./journal.driver.bun.ts";
import { listerModelesAmont } from "./src/utils/modeles.ts";
import { downstreamHeaders, upstreamHeaders } from "./src/utils/upstream.ts";

/**
 * Serveur Bun (version web, Docker ou serveur local) : fichiers de l'interface
 * et dépendances réelles (SQLite, fichiers, SDK OpenAI)
 * du gestionnaire d'API. Les routes `/api/*` et `/v1/*` sont dans
 * `api/handler.ts`, partagé avec l'application de bureau (qui ne lance pas ce
 * serveur : le gestionnaire y tourne dans la page).
 */

activerTurbo(config.turboMinutes || null);
activerTemoins(config.temoins);

const DIST_DIR = resolve(config.distDir || join(import.meta.dir, "dist"));

// Journal impossible à ouvrir (créé par une version plus récente, fichier
// abîmé, dossier interdit) : arrêt net avec la cause, sans pile d'appels.
async function ouvrirJournal(): Promise<Journal> {
  try {
    return await Journal.ouvrir(ouvrirPiloteBun(config.journalPath));
  } catch (error) {
    const cause = error instanceof Error ? error.message : String(error);
    console.error(`[Journal] Impossible d'ouvrir ${config.journalPath} : ${cause}`);
    process.exit(1);
  }
}
const journal = await ouvrirJournal();

const grammar = new GrammarChecker();
grammar.warmUp();

// Arrêt du serveur (docker stop, Ctrl+C) : sortie propre, et le moteur grammatical
// s'arrête avec lui (grammar.ts tue à la sortie tout moteur encore en vie). Sans
// gestionnaire, Bun lancé en PID 1 dans le conteneur ignorerait SIGTERM.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    grammar.close();
    process.exit(0);
  });
}

// Le modèle se règle par l'environnement : jamais depuis l'interface (réglages en lecture seule).
const llmClient = new OpenAI({
  baseURL: `${config.llmTarget}/v1`,
  apiKey: config.llmApiKey || "unused",
});

/** Routes coûteuses (appel au modèle, écriture au journal), limitées par adresse IP (#124). */
const ROUTES_LIMITEES = new Set(["/v1/chat/completions", "/api/analyze"]);
const appelsParIp = new Map<string, { debut: number; n: number }>();
function tropDAppels(ip: string, now = Date.now()): boolean {
  if (config.limiteParMinute <= 0) return false;
  const fenetre = appelsParIp.get(ip);
  if (!fenetre || now - fenetre.debut >= 60_000) {
    if (appelsParIp.size > 10_000) appelsParIp.clear();
    appelsParIp.set(ip, { debut: now, n: 1 });
    return false;
  }
  return ++fenetre.n > config.limiteParMinute;
}

type LlmChunk = {
  choices?: Array<{
    delta?: { content?: string; reasoning_content?: string; reasoning?: string };
  }>;
};

/** Fragments du SDK OpenAI → fragments du gestionnaire (texte, raisonnement). */
async function* fragments(stream: AsyncIterable<LlmChunk>): AsyncIterable<FragmentModele> {
  for await (const chunk of stream) {
    const choiceDelta = chunk.choices?.[0]?.delta;
    yield {
      content: choiceDelta?.content,
      reasoning: choiceDelta?.reasoning_content || choiceDelta?.reasoning,
    };
  }
}

/** Serveur du modèle via le SDK OpenAI et relais HTTP brut (les traces OTEL sont posées par `api/handler.ts`). */
const modele: ModeleDeps = {
  listerModeles: () => listerModelesAmont(config.llmTarget, config.llmApiKey),

  async ouvrirFlux(corps, signal) {
    // OpenAI SDK requires escape hatch for spread params
    const stream = (await llmClient.chat.completions.create(corps as any, {
      signal,
    })) as unknown as AsyncIterable<LlmChunk>;
    return fragments(stream);
  },

  async relayer(req) {
    const url = new URL(req.url);
    const llmResponse = await fetch(`${config.llmTarget}${url.pathname}${url.search}`, {
      method: req.method,
      // Override Authorization with the real LLM API key (frontend sends a placeholder)
      // and drop Host & co., which describe the browser → Grammaria hop.
      headers: upstreamHeaders(req.headers, config.llmApiKey),
      body: req.method !== "GET" && req.method !== "HEAD" ? req.body : undefined,
      redirect: "follow",
    });
    return new Response(llmResponse.body, {
      status: llmResponse.status,
      headers: downstreamHeaders(llmResponse.headers),
    });
  },
};

const gestionnaireApi = creerGestionnaire({
  journal,
  correcteur: { check: (texte) => grammar.controler(texte) },
  reglages: {
    vuePublique: () => ({
      editable: false,
      configured: config.llmTarget !== "",
      llmTarget: config.llmTarget,
      llmModelName: config.llmModelName,
      llmDisableThinking: config.llmDisableThinking,
      hasApiKey: config.llmApiKey !== "",
    }),
    mettreAJour: () => {
      throw new Error("Les réglages ne sont pas modifiables sur ce serveur.");
    },
  },
  modele,
  options: {
    bureau: false,
    // L'image Docker reçoit le tag de la release (« v0.5.0 ») ; hors image : « 0.0.0 ».
    versionApplication: async () => (process.env.GRAMMARIA_VERSION || "0.0.0").replace(/^v/, ""),
    originesCors: config.corsOrigins,
    llmTopK: config.llmTopK,
  },
});

Bun.serve({
  port: config.port,
  hostname: config.host,
  async fetch(req: Request, server: Bun.Server<undefined>): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    // Large inputs can spend >10s in prefill before the first token. Bun.serve
    // closes idle connections after 10s by default, which aborted the request
    // with an HTTP 500 and then crashed the process via the SSE keepalive.
    // Disable the idle timeout for this streaming route only.
    if (path === "/v1/chat/completions" && req.method === "POST") server.timeout(req, 0);
    if (
      req.method === "POST" &&
      ROUTES_LIMITEES.has(path) &&
      tropDAppels(server.requestIP(req)?.address ?? "")
    ) {
      return new Response(
        JSON.stringify({
          error: "Trop de corrections en peu de temps : réessayez dans une minute.",
        }),
        { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "60" } },
      );
    }

    // === API (/api/*, /v1/*) : api/handler.ts ===
    const apiResponse = await gestionnaireApi(req);
    if (apiResponse) return apiResponse;

    // === Static Files ===
    // Traversée de chemin : rien hors de DIST_DIR (voir statique.ts).
    let filePath = cheminStatique(DIST_DIR, path);
    if (filePath === null) {
      return new Response("Forbidden", { status: 403 });
    }

    if (!existsSync(filePath)) {
      filePath = join(DIST_DIR, "index.html");
    }

    return avecEnTetesSecurite(new Response(Bun.file(filePath)));
  },
});

console.log(`🚀 Grammaria server running on http://${config.host}:${config.port}`);
