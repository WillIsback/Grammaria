import type { CorrectionEntry } from "../types";
import { visibleText } from "../utils/visibleText";
import { Icon } from "./Icon";

interface Props {
  corrections: CorrectionEntry[];
  /** Liste dépliée ; l'état vit chez l'appelant, pour survivre d'une correction à l'autre. */
  open: boolean;
  onToggle: () => void;
}

/** Liste repliable des corrections d'un texte : avant → après, règle, astuce de la fiche. */
export function CorrectionsList({ corrections, open, onToggle }: Props) {
  if (corrections.length === 0) return null;
  return (
    <div className="mt-5">
      <button
        type="button"
        onClick={onToggle}
        className="flex items-center gap-2 w-full text-left group"
      >
        <span className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">
          Corrections ({corrections.length})
        </span>
        <Icon
          className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        >
          <path d="M19 9l-7 7-7-7" />
        </Icon>
      </button>
      {open && (
        <div
          className="mt-2 bg-white dark:bg-gray-800/50 rounded-2xl border
            border-gray-200/60 dark:border-gray-700/60 shadow-subtle divide-y
            divide-gray-100 dark:divide-gray-700/60 overflow-hidden"
        >
          {corrections.map((c, i) => (
            <div
              // corrections list is static per render
              key={i}
              className="px-4 py-3 sm:py-2.5 min-w-0"
            >
              <div
                className="flex flex-col gap-1 text-[13px] min-w-0
                  sm:grid sm:grid-cols-[1fr_auto_1fr_1fr] sm:items-center sm:gap-2"
              >
                <span
                  className="text-red-500 dark:text-red-400 line-through font-mono truncate"
                  title={c.avant}
                >
                  {visibleText(c.avant)}
                </span>
                <span className="hidden sm:inline text-gray-400 shrink-0">→</span>
                <span
                  className="text-emerald-700 dark:text-emerald-400 font-mono truncate"
                  title={c.apres}
                >
                  {visibleText(c.apres)}
                </span>
                <span
                  className="text-[11px] text-gray-400 dark:text-gray-500 italic truncate sm:text-right"
                  title={c.regle}
                >
                  {c.regle}
                </span>
              </div>
              {c.astuce && (
                <p className="mt-1.5 text-xs leading-relaxed text-gray-600 dark:text-gray-300">
                  {c.astuce}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
