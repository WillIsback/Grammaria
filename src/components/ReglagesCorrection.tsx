/**
 * Rubriques « Corrections » et « Apprentissage » du menu Paramètres : cases à
 * cocher des réglages de correction (déplacées de la barre latérale, alpha 0.9.0-2).
 */
import { isDesktopApp } from "../services/appUpdate";
import type { CorrectionSettings } from "../types";
import { CHECK_PATH, Icon } from "./Icon";
import { imposer, useStrategies } from "./Impose";

interface Props {
  settings: CorrectionSettings;
  setSettings: (settings: CorrectionSettings) => void;
}

export interface Case<K extends string = keyof CorrectionSettings> {
  key: K;
  checked: boolean;
  titre: string;
  aide?: string;
  disabled?: boolean;
}

/** Liste de cases à cocher des Paramètres ; `onChange` reçoit la clé et la nouvelle valeur. */
export function CasesACocher<K extends string>({
  cases,
  onChange,
}: {
  cases: Case<K>[];
  onChange: (key: K, valeur: boolean) => void;
}) {
  return (
    <div className="space-y-0.5">
      {cases.map(({ key, checked, titre, aide, disabled }) => (
        // `relative` : la case `sr-only` reste dans sa ligne, sinon le focus au
        // clic fait défiler tout le modal jusqu'à elle (#189).
        <label
          key={key}
          className="relative flex items-start gap-2.5 px-3 py-2 rounded-xl cursor-pointer
            hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
        >
          <input
            type="checkbox"
            checked={checked}
            disabled={disabled}
            onChange={(e) => onChange(key, e.target.checked)}
            className="peer sr-only"
          />
          <span
            className={`mt-px w-[18px] h-[18px] shrink-0 rounded-md border-2 flex items-center justify-center transition-all duration-150
              ${checked ? "border-brand-500 bg-brand-500" : "border-gray-300 dark:border-gray-600"}
              peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/30`}
          >
            <Icon
              className={`w-3 h-3 text-white ${checked ? "opacity-100" : "opacity-0"}`}
              strokeWidth={3}
            >
              <path d={CHECK_PATH} />
            </Icon>
          </span>
          <span className="text-sm text-gray-700 dark:text-gray-300">
            {titre}
            {aide && <span className="block text-xs text-gray-500 dark:text-gray-400">{aide}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

function Cases({ settings, setSettings, cases }: Props & { cases: Case[] }) {
  return (
    <CasesACocher
      cases={cases}
      onChange={(key, valeur) => setSettings({ ...settings, [key]: valeur })}
    />
  );
}

const CORRECTIONS = [
  { key: "fixGrammar", titre: "Grammaire" },
  { key: "fixSpelling", titre: "Orthographe" },
  { key: "fixSyntax", titre: "Syntaxe" },
  { key: "fixStyle", titre: "Style" },
] as const;

export function ReglagesCorrections(props: Props) {
  const cases = CORRECTIONS.map((c) => ({ ...c, checked: props.settings[c.key] }));
  return <Cases {...props} cases={cases} />;
}

/** Options d'apprentissage ; règles témoins et turbo : bureau seulement. */
export function ReglagesApprentissage(props: Props) {
  const { settings } = props;
  const { beta } = useStrategies();
  const cases: Case[] = [
    {
      key: "revisionQuestion",
      checked: settings.revisionQuestion !== false,
      titre: "Question de révision",
      aide: "Une question courte sur une faute récurrente, pendant que le texte se corrige.",
    },
  ];
  if (isDesktopApp())
    cases.push(
      imposer(
        {
          key: "temoins",
          checked: settings.temoins !== false,
          titre: "Règles témoins (bêta)",
          aide:
            "Une notion sur deux, tirée au sort, attend trois semaines avant d'être travaillée : " +
            "la bêta compare les deux groupes. Décochez hors bêta.",
        },
        beta,
      ),
      {
        key: "turbo",
        checked: settings.turbo === true,
        titre: "Mode turbo",
        aide:
          "Démonstration : un jour d'apprentissage dure une minute. Fausse la Progression ; " +
          "effacez le journal ensuite. L'export de la bêta est bloqué.",
      },
    );
  return <Cases {...props} cases={cases} />;
}
