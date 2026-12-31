import type * as T from "./types";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Controls that exist only in the public demo. */
export interface DemoControls {
  playing(): boolean;
  play(): void;
  pause(): void;
  /** Jumps to the next thing that happens. */
  next(): void;
  reset(): void;
  addSampleBatch(openingId: string, contactConfirmed: boolean): Promise<T.Upload>;
  /** Something the visitor should be told, such as saved changes being lost. */
  notice(): string | null;
  subscribe(listener: () => void): () => void;
}

export interface DataSource {
  readonly capabilities: { demo: boolean; canUpload: boolean; needsSignIn: boolean };
  readonly demo?: DemoControls;

  login(email: string, password: string): Promise<T.User>;
  logout(): Promise<void>;
  me(): Promise<T.User>;
  listOpenings(query?: T.Paging & { status?: T.OpeningStatus }): Promise<T.Page<T.Opening>>;
  createOpening(input: T.OpeningInput): Promise<T.Opening>;
  getOpening(id: string): Promise<T.Opening>;
  updateOpening(id: string, input: T.OpeningInput & { version: number }): Promise<T.Opening>;
  previewOpening(id: string, input: T.OpeningInput): Promise<T.PreviewCounts>;
  scriptPreview(input: T.OpeningInput): Promise<{ lines: string[] }>;
  setCalling(id: string, body: { on: boolean; version: number }): Promise<T.Opening>;
  setStatus(id: string, body: { status: T.OpeningStatus; version: number }): Promise<T.Opening>;
  activity(id: string, paging?: T.Paging): Promise<T.Page<T.ActivityEntry>>;
  createUpload(openingId: string, body: { contact_confirmed: boolean }): Promise<T.Upload>;
  addFiles(uploadId: string, files: File[]): Promise<T.Upload>;
  uploadFiles(
    openingId: string,
    files: File[],
    contactConfirmed: boolean,
    onProgress: (sent: number, total: number) => void,
  ): Promise<T.Upload>;
  listUploads(openingId: string, paging?: T.Paging): Promise<T.Page<T.Upload>>;
  listCandidates(query?: T.CandidateQuery): Promise<T.Page<T.CandidateSummary>>;
  getCandidate(id: string): Promise<T.Candidate>;
  patchCandidate(
    id: string,
    body: { name?: string; phone?: string; email?: string; version: number },
  ): Promise<T.Candidate>;
  act(id: string, body: T.ActionBody): Promise<T.Candidate>;
  putAnswers(
    id: string,
    body: { version: number; answers: { question_id: string; value: T.AnswerValue }[] },
  ): Promise<T.Candidate>;
  deleteCandidate(id: string, version: number): Promise<void>;
  getResume(id: string): Promise<T.Download>;
  exportShortlist(openingId: string): Promise<T.Download>;
  overview(openingId?: string): Promise<T.Overview>;
  setPaused(paused: boolean): Promise<{ paused: boolean }>;
  advance(minutes: number): Promise<{ now: string }>;
  getSettings(): Promise<T.Settings>;
  putSettings(settings: T.Settings): Promise<T.Settings>;
  listUsers(): Promise<T.User[]>;
  createUser(user: T.NewUser): Promise<T.User>;
  deleteUser(id: string): Promise<void>;
  /** Also signs this account out everywhere else. */
  changePassword(body: { current: string; new: string }): Promise<void>;
  /** Records that everyone waiting in this opening agreed to be contacted. */
  confirmContact(openingId: string): Promise<{ confirmed: number }>;
}
