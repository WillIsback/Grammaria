/**
 * Relais vers le serveur LLM amont.
 *
 * Module sans dépendance à Bun pour rester testable sous vitest.
 */

/**
 * En-têtes propres à la connexion entre le navigateur et Grammaria, qui ne
 * doivent pas être retransmis à l'amont. `host` en particulier : le relayer
 * envoie `Host: localhost:25000` à un fournisseur en ligne, dont le reverse
 * proxy route sur cet en-tête et rejette ou égare la requête.
 */
const HOP_BY_HOP_HEADERS = [
  "host",
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "content-length",
];

/** En-têtes à envoyer à l'amont pour une requête relayée. */
export function upstreamHeaders(incoming: Headers, apiKey?: string): Headers {
  const headers = new Headers(incoming);
  for (const name of HOP_BY_HOP_HEADERS) headers.delete(name);
  // Sans clé, le « Bearer » factice de l'interface ne part pas : un serveur
  // strict le refuse (Syntheo #927). Une clé fournie par le client passe.
  if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);
  else if (headers.get("authorization") === "Bearer no-key-needed") headers.delete("authorization");
  return headers;
}

/**
 * En-têtes de la réponse amont à renvoyer au navigateur. `fetch` décompresse
 * déjà le corps : renvoyer `Content-Encoding: gzip` (et la longueur compressée)
 * ferait échouer le navigateur avec ERR_CONTENT_DECODING_FAILED.
 */
export function downstreamHeaders(upstream: Headers): Headers {
  const headers = new Headers(upstream);
  for (const name of [...HOP_BY_HOP_HEADERS, "content-encoding"]) headers.delete(name);
  return headers;
}

/** Valeur envoyée par l'interface quand elle n'a pas pu choisir de modèle. */
export const AUTO_MODEL = "auto";

export interface UpstreamModel {
  id: string;
  /** Champs non standard : usage déclaré par le serveur (Albert, vLLM, passerelles…). */
  type?: string;
  task?: string;
  capability?: string;
}

/** Usages déclarés (`capability`, sinon `type` ou `task`), repris de Syntheo 0.9.0. */
const DECLARE_REDIGE = new Set(
  "llm vlm chat chat-completion completion completions text-generation image-text-to-text conversational".split(
    " ",
  ),
);
const DECLARE_AUTRE = new Set(
  "transcription automatic-speech-recognition speech-to-text asr audio-transcription embedding embeddings text-embeddings-inference feature-extraction sentence-similarity rerank reranker reranking text-classification moderation text-to-speech tts diarization image-generation text-to-image".split(
    " ",
  ),
);
/** Sans déclaration : un mot borné du nom dit que le modèle ne rédige pas. */
const NOM_AUTRE =
  /(?:^|[^a-z0-9])(?:asr|whisper|stt|tts|embeds?|embeddings?|rerank(?:er|ing)?|ocr|guard|moderation)(?:$|[^a-z0-9])/i;

/** Vrai si le modèle rédige : la déclaration du serveur l'emporte sur le nom. */
function redige(m: UpstreamModel): boolean {
  const declare = [m.capability, m.type, m.task]
    .map((v) => (typeof v === "string" ? v.toLowerCase() : ""))
    .find((v) => DECLARE_REDIGE.has(v) || DECLARE_AUTRE.has(v));
  return declare ? DECLARE_REDIGE.has(declare) : !NOM_AUTRE.test(m.id);
}

/**
 * Premier modèle qui rédige, dans l'ordre du serveur (souvent son modèle
 * recommandé en tête). Écarte transcription, embeddings, reranking, OCR… par
 * l'usage déclaré, sinon par le nom. null si aucun ne rédige.
 */
export function pickChatModel(models: UpstreamModel[]): string | null {
  return models.find((m) => typeof m?.id === "string" && m.id.length > 0 && redige(m))?.id ?? null;
}

/**
 * Modèle à utiliser pour une correction : celui de la configuration, sinon
 * celui demandé par l'interface, sinon le premier modèle du serveur amont.
 */
export async function resolveModel(
  configured: string,
  requested: unknown,
  detect: () => Promise<string | null>,
): Promise<string> {
  if (configured) return configured;
  if (typeof requested === "string" && requested && requested !== AUTO_MODEL) return requested;
  const detected = await detect();
  if (detected) return detected;
  throw new Error(
    "Le serveur du modèle ne liste aucun modèle de génération. Renseignez LLM_MODEL_NAME.",
  );
}

/**
 * Vrai si l'erreur d'une API compatible OpenAI signale le refus du paramètre
 * `chat_template_kwargs` (propre à vLLM / SGLang, qui coupe le raisonnement).
 * Le serveur relance alors la requête sans ce paramètre.
 */
export function isThinkingParamRejection(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const { status, message } = err as { status?: number; message?: string };
  if (status !== 400 && status !== 422) return false;
  return /chat_template_kwargs|enable_thinking|unrecognized|unknown (field|parameter|argument)|extra (fields|inputs)/i.test(
    String(message ?? ""),
  );
}
