/**
 * Context for a compiled single-file binary. The build entry registers the
 * embedded client files, the page bundle and the version before the CLI runs.
 * When the server runs from source this stays empty and files load from disk.
 */
type EmbeddedFiles = {
  /** URL path (for example /assets/index.js) to embedded file path. */
  assets: Record<string, string>;
  /** Embedded TanStack Start page bundle. */
  serverEntry?: string;
  version?: string;
};

let embedded: EmbeddedFiles | null = null;

export function setEmbeddedFiles(files: EmbeddedFiles): void {
  embedded = files;
}

export function embeddedAsset(urlPath: string): string | undefined {
  return embedded?.assets[urlPath];
}

export function embeddedServerEntry(): string | undefined {
  return embedded?.serverEntry;
}

export function embeddedVersion(): string | undefined {
  return embedded?.version;
}
