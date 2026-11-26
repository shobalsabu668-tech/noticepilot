/** Thrown when the user cancels processing of a document. */
export class ProcessingCancelledError extends Error {
  constructor() {
    super("Processing was cancelled.");
    this.name = "ProcessingCancelledError";
  }
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ProcessingCancelledError();
}

/**
 * Race a promise against an abort signal. Used for work that cannot itself be
 * interrupted (e.g. a Tesseract job); the caller is responsible for releasing
 * the underlying resource once this rejects.
 */
export function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new ProcessingCancelledError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new ProcessingCancelledError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}
