export const config = {
  port: Number(process.env.PORT ?? 25000),
  /**
   * Interface d'écoute. Par défaut 127.0.0.1 : le serveur n'est joignable que
   * depuis la machine. L'image Docker pose HOST=0.0.0.0 (le conteneur doit
   * écouter toutes ses interfaces pour recevoir le port publié), et l'exposition
   * est alors maîtrisée par la publication du port (127.0.0.1:25000 par défaut
   * dans le docker-compose.yml généré). Exposer sur le réseau exige un proxy
   * inverse authentifiant : le serveur n'a pas d'authentification.
   */
  host: process.env.HOST ?? "127.0.0.1",
  /** Fichiers de l'interface (défaut : `dist/` à côté de server.ts). */
  distDir: process.env.GRAMMARIA_DIST_DIR ?? "",
  llmTarget: process.env.LLM_TARGET ?? "http://127.0.0.1:30000",
  llmApiKey: process.env.LLM_API_KEY ?? "",
  llmModelName: process.env.LLM_MODEL_NAME ?? "",
  llmDisableThinking: process.env.LLM_DISABLE_THINKING !== "false",
  corsOrigins: (process.env.CORS_ORIGIN ?? "").split(",").filter(Boolean),
  /** Mode turbo (#123) : durée d'un « jour » des seuils, en minutes ; absent : jours réels. */
  turboMinutes: Number(process.env.GRAMMARIA_TURBO_MINUTES ?? 0),
  /** Règles témoins (#93) : tirage travaillée / différée, coupé par défaut sur le serveur. */
  temoins: process.env.GRAMMARIA_TEMOINS === "1",
  /** Corrections et analyses par minute et par adresse IP (#124) ; 0 : sans limite. */
  limiteParMinute: Number(process.env.GRAMMARIA_LIMITE_PAR_MINUTE ?? 30),
  otelEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "",
  llmTopK: Number(process.env.LLM_TOP_K ?? -1),
  journalPath: process.env.JOURNAL_PATH ?? "./data/grammaria.db",
};
