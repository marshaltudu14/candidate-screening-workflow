import { ApiError, type DataSource } from "./client";
import type * as T from "./types";

const CHUNK = 20;
const UNSENT = "That did not save. Try again.";

function query(params: Record<string, string | number | undefined | string[]>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    for (const item of Array.isArray(value) ? value : [value]) search.append(key, String(item));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function createHttpSource(fetcher: typeof fetch = (...args) => fetch(...args)): DataSource {
  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = {};
    if (method !== "GET") headers["X-Requested-With"] = "web";
    const form = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && !form) headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await fetcher(`/api${path}`, {
        method,
        headers,
        credentials: "same-origin",
        cache: "no-store",
        body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
      });
    } catch {
      throw new ApiError("offline", method === "GET" ? "We could not load this. Try again." : UNSENT);
    }
    if (response.ok) return response;
    const payload = await response.json().catch(() => null);
    const error = payload?.error;
    throw new ApiError(error?.code ?? "server_error", error?.message ?? UNSENT, error?.fields ?? {});
  }
  const json = async <R>(method: string, path: string, body?: unknown): Promise<R> =>
    (await send(method, path, body)).json() as Promise<R>;
  const download = async (path: string, fallback: string): Promise<T.Download> => {
    const response = await send("GET", path);
    const header = response.headers.get("Content-Disposition") ?? "";
    const named = /filename="?([^";]+)"?/.exec(header)?.[1];
    return { filename: named ?? fallback, blob: await response.blob() };
  };
  const id = encodeURIComponent;

  const source: DataSource = {
    capabilities: { demo: false, canUpload: true, needsSignIn: true },
    login: (email, password) => json("POST", "/auth/login", { email, password }),
    logout: async () => void (await send("POST", "/auth/logout")),
    me: () => json("GET", "/auth/me"),
    listOpenings: (q = {}) => json("GET", `/openings${query(q)}`),
    createOpening: (input) => json("POST", "/openings", input),
    getOpening: (o) => json("GET", `/openings/${id(o)}`),
    updateOpening: (o, input) => json("PUT", `/openings/${id(o)}`, input),
    previewOpening: (o, input) => json("POST", `/openings/${id(o)}/preview`, input),
    scriptPreview: (input) => json("POST", "/script-preview", input),
    setCalling: (o, body) => json("POST", `/openings/${id(o)}/calling`, body),
    setStatus: (o, body) => json("POST", `/openings/${id(o)}/status`, body),
    activity: (o, paging = {}) => json("GET", `/openings/${id(o)}/activity${query(paging)}`),
    createUpload: (o, body) => json("POST", `/openings/${id(o)}/uploads`, body),
    addFiles: (upload, files) => {
      const form = new FormData();
      for (const file of files) form.append("files", file);
      return json("POST", `/uploads/${id(upload)}/files`, form);
    },
    uploadFiles: async (o, files, confirmed, onProgress) => {
      let upload = await source.createUpload(o, { contact_confirmed: confirmed });
      onProgress(0, files.length);
      for (let start = 0; start < files.length; start += CHUNK) {
        upload = await source.addFiles(upload.id, files.slice(start, start + CHUNK));
        onProgress(Math.min(start + CHUNK, files.length), files.length);
      }
      return upload;
    },
    listUploads: (o, paging = {}) => json("GET", `/openings/${id(o)}/uploads${query(paging)}`),
    listCandidates: (q = {}) => json("GET", `/candidates${query(q)}`),
    getCandidate: (c) => json("GET", `/candidates/${id(c)}`),
    patchCandidate: (c, body) => json("PATCH", `/candidates/${id(c)}`, body),
    act: (c, body) => json("POST", `/candidates/${id(c)}/actions`, body),
    putAnswers: (c, body) => json("PUT", `/candidates/${id(c)}/answers`, body),
    deleteCandidate: async (c, version) =>
      void (await send("DELETE", `/candidates/${id(c)}?version=${version}`)),
    getResume: (c) => download(`/candidates/${id(c)}/resume`, "resume"),
    exportShortlist: (o) => download(`/openings/${id(o)}/shortlist.csv`, "shortlist.csv"),
    overview: (o) => json("GET", `/overview${query({ opening_id: o })}`),
    setPaused: (paused) => json("POST", "/pause", { paused }),
    advance: (minutes) => json("POST", "/simulation/advance", { minutes }),
    getSettings: () => json("GET", "/settings"),
    putSettings: (settings) => json("PUT", "/settings", settings),
    // The list may come bare or as a page.
    listUsers: async () => {
      const found = await json<T.User[] | T.Page<T.User>>("GET", "/users");
      return Array.isArray(found) ? found : found.items;
    },
    createUser: (user) => json("POST", "/users", user),
    deleteUser: async (u) => void (await send("DELETE", `/users/${id(u)}`)),
    changePassword: async (body) => void (await send("POST", "/users/me/password", body)),
    confirmContact: (o) => json("POST", `/openings/${id(o)}/confirm-contact`),
  };
  return source;
}
