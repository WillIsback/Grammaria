import { type FormEvent, useState } from "react";
import {
  type ApiKeyStorage,
  saveServerSettings,
  type ServerSettings,
  type SettingsInput,
} from "../services/settings";
import { Impose, useStrategies } from "./Impose";
import { sectionTitle } from "./Sidebar";

interface Props {
  settings: ServerSettings;
  onSaved: (settings: ServerSettings) => void;
}

const input =
  "w-full px-3 py-2 rounded-xl text-sm bg-white dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80 " +
  "text-gray-900 dark:text-white placeholder-gray-300 dark:placeholder-gray-600 " +
  "focus:outline-none focus:ring-4 focus:ring-brand-500/10 focus:border-brand-400";
const primary =
  "px-3 py-2 rounded-xl text-sm font-semibold bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-60 transition-colors";
const secondary =
  "px-3 py-2 rounded-xl text-sm border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800/50";
const hint = "mt-1 text-[11px] leading-snug text-gray-400 dark:text-gray-500";
const label = "block text-xs text-gray-500 dark:text-gray-400 mb-1";

/**
 * Où est rangée la clé enregistrée (application de bureau). Le serveur web
 * n'envoie pas `apiKeyStorage` : rien n'est affiché.
 */
const STOCKAGE_CLE: Record<ApiKeyStorage, string | null> = {
  trousseau: "Clé protégée par le trousseau de votre système.",
  fichier:
    "Aucun trousseau disponible sur ce système : la clé est gardée dans un fichier lisible par votre seul compte.",
  aucune: null,
};

/** Vrai pour une adresse http:// hors du poste : le texte part en clair sur le réseau. */
function enClair(target: string): boolean {
  try {
    const url = new URL(target);
    return (
      url.protocol === "http:" && !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Serveur du modèle (application de bureau), repris de Syntheo 0.9.0 : un
 * résumé avec un seul bouton qui ouvre l'assistant (adresse, puis clé ; rien
 * n'est écrit avant « Terminer »), et une section « Avancé » repliée.
 */
export function LlmSettings({ settings, onSaved }: Props) {
  const [step, setStep] = useState<"resume" | "adresse" | "cle">("resume");
  const [target, setTarget] = useState(settings.llmTarget);
  const [apiKey, setApiKey] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const { modeleLlmUrl } = useStrategies();
  const stockageCle = settings.hasApiKey ? STOCKAGE_CLE[settings.apiKeyStorage ?? "aucune"] : null;

  const save = async (update: SettingsInput, ok: string) => {
    setSaving(true);
    setStatus(null);
    try {
      const saved = await saveServerSettings(update);
      setStatus({ ok: true, text: ok });
      onSaved(saved);
      return saved;
    } catch (error) {
      const text = error instanceof Error ? error.message : "Enregistrement impossible.";
      setStatus({ ok: false, text });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const ouvrir = () => {
    setTarget(settings.llmTarget);
    setApiKey("");
    setStatus(null);
    setStep("adresse");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (step === "adresse") return setStep("cle");
    const saved = await save(
      { llmTarget: target, ...(apiKey ? { llmApiKey: apiKey } : {}) },
      "Serveur enregistré : la liste des modèles ci-dessous confirme la connexion.",
    );
    if (saved) {
      setApiKey("");
      setTarget(saved.llmTarget);
      setStep("resume");
    }
  };

  const avertissement = settings.settingsUnreadable ? (
    <p
      className="mb-3 px-3 py-2 rounded-xl text-xs leading-relaxed bg-red-50 dark:bg-red-950/40
        border border-red-200/70 dark:border-red-800/40 text-red-700 dark:text-red-300"
      role="alert"
    >
      Vos réglages n&rsquo;ont pas pu être lus. Saisissez à nouveau l&rsquo;adresse du modèle et la
      clé.
    </p>
  ) : (
    !settings.configured && (
      <p className="mb-3 text-xs leading-relaxed text-amber-700 dark:text-amber-400" role="status">
        Indiquez l&rsquo;adresse de votre modèle de langage pour commencer à corriger.
      </p>
    )
  );

  return (
    <form onSubmit={handleSubmit} className="mb-6" aria-label="Serveur du modèle">
      <h2 className={sectionTitle}>Serveur du modèle</h2>
      {step === "resume" && avertissement}

      {step === "resume" && (
        <>
          {settings.configured && (
            <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-gray-500 dark:text-gray-400">Adresse</dt>
              <dd className="text-gray-900 dark:text-white break-all">{settings.llmTarget}</dd>
              <dt className="text-gray-500 dark:text-gray-400">Clé</dt>
              <dd className="text-gray-900 dark:text-white">
                {settings.hasApiKey ? "enregistrée" : "aucune"}
              </dd>
            </dl>
          )}
          {modeleLlmUrl && <Impose quoi="Adresse" />}
          {settings.configured && enClair(settings.llmTarget) && (
            <p className="mb-3 text-[11px] leading-snug text-amber-700 dark:text-amber-400">
              Connexion non chiffrée (http) : vos textes passent en clair sur le réseau.
            </p>
          )}
          <button type="button" onClick={ouvrir} className={`w-full ${primary}`}>
            {settings.configured ? "Modifier" : "Configurer le serveur"}
          </button>
        </>
      )}

      {step === "adresse" && (
        <>
          <label htmlFor="llm-target" className={label}>
            Adresse
          </label>
          <input
            id="llm-target"
            type="url"
            required
            value={target}
            disabled={!!modeleLlmUrl}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="http://localhost:11434"
            className={input}
            autoComplete="off"
            spellCheck={false}
          />
          <p className={hint}>
            Ollama : http://localhost:11434 · API compatible OpenAI : son adresse, par exemple
            https://api.mistral.ai
          </p>
        </>
      )}

      {step === "cle" && (
        <>
          <label htmlFor="llm-api-key" className={label}>
            Clé API {settings.hasApiKey ? "(enregistrée)" : "(facultative)"}
          </label>
          <input
            id="llm-api-key"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              settings.hasApiKey ? "Laisser vide pour la conserver" : "Aucune pour Ollama"
            }
            className={input}
            autoComplete="off"
          />
          <p className={hint}>Serveur sans clé (Ollama, vLLM local) : laissez vide.</p>
        </>
      )}

      {step !== "resume" && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className={secondary}
            onClick={() => setStep(step === "cle" ? "adresse" : "resume")}
          >
            {step === "cle" ? "Retour" : "Annuler"}
          </button>
          <button type="submit" disabled={saving} className={`flex-1 ${primary}`}>
            {step === "adresse" ? "Suivant" : saving ? "Enregistrement…" : "Terminer"}
          </button>
        </div>
      )}

      {status && (
        <p
          className={`mt-2 text-xs ${status.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}
          role="status"
        >
          {status.text}
        </p>
      )}

      {step === "resume" && settings.configured && (
        <details className="mt-4 text-xs text-gray-600 dark:text-gray-300">
          <summary className="cursor-pointer text-gray-500 dark:text-gray-400">Avancé</summary>
          <label className="mt-2 flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.llmDisableThinking}
              disabled={saving}
              onChange={(e) =>
                save({ llmDisableThinking: e.target.checked }, "Réglage enregistré.")
              }
              className="mt-0.5 accent-brand-600"
            />
            <span>
              Couper le raisonnement du modèle (recommandé)
              <span className={`block ${hint}`}>
                Un modèle qui raisonne (Qwen3…) réfléchit plusieurs secondes avant d&rsquo;écrire.
              </span>
            </span>
          </label>
          {stockageCle && <p className={`mt-2 ${hint}`}>{stockageCle}</p>}
          {settings.hasApiKey && (
            <button
              type="button"
              onClick={() => save({ llmApiKey: "" }, "Clé API supprimée.")}
              className="mt-1 text-[11px] text-gray-400 hover:text-red-500 transition-colors"
            >
              Supprimer la clé enregistrée
            </button>
          )}
        </details>
      )}
    </form>
  );
}
