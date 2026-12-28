export const MAX_DRAINED_BYTES = 1024 * 1024;

export async function drainUnreadBody(request: Request): Promise<void> {
  if (!request.body || request.bodyUsed || request.body.locked) return;
  const reader = request.body.getReader();
  let drained = 0;
  try {
    while (drained <= MAX_DRAINED_BYTES) {
      const { done, value } = await reader.read();
      if (done) return;
      drained += value.byteLength;
    }
    await reader.cancel();
  } catch (error) {
    console.warn("Draining the unread request body failed", error);
  }
}
