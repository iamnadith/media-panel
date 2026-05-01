const uploadAbortControllers = new Map<string, AbortController>();

export const registerUploadAbortController = (
  id: string,
  controller: AbortController,
) => {
  uploadAbortControllers.set(id, controller);
};

export const unregisterUploadAbortController = (id: string) => {
  uploadAbortControllers.delete(id);
};

export const abortClientUpload = (id?: string) => {
  if (!id) { return; }
  uploadAbortControllers.get(id)?.abort();
  uploadAbortControllers.delete(id);
};
