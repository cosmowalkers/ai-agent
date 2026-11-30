// Remove credentials saved by older builds. Auth now bootstraps via the API;
// no credential or login flag in browser storage is trusted.
export const bootstrapSession = () => {
  try {
    window.localStorage.removeItem("web:client-session");
  } catch {
    // Authentication works even when browser storage is unavailable.
  }
};
