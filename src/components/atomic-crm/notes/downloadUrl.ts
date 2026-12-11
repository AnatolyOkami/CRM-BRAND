/**
 * The address that makes the browser save the file instead of showing it. The files are served by the storage of
 * another address than the application, where the "download" attribute of a link is ignored, so the storage is asked
 * for a saved file with its own "download" parameter.
 */
export const downloadUrl = (src: string, name: string): string =>
  src.includes("/storage/v1/object/")
    ? `${src}${src.includes("?") ? "&" : "?"}download=${encodeURIComponent(name)}`
    : src;
