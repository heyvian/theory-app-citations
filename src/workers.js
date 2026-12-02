export async function withTimeout(signal, milliseconds, message, task) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  const timer = setTimeout(() => controller.abort(new DOMException(message, 'TimeoutError')), milliseconds);
  signal?.addEventListener('abort', abort, { once: true });
  const stopped = new Promise((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
  });
  try {
    return await Promise.race([stopped, task(controller.signal)]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function requestWorker(worker, message, signal, onProgress) {
  signal?.throwIfAborted();
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }) => {
        if (data.error !== undefined) reject(new Error(data.error));
        else if (data.progress !== undefined) onProgress?.(data);
        else resolve(data.result);
      };
      worker.onerror = event => reject(new Error(event.message || 'A background process stopped.'));
      worker.onmessageerror = () => reject(new Error('Could not read the background process response.'));
      worker.postMessage(message);
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
  }
}
