export async function drainUnreadBody(request: Request): Promise<void> {
  if (!request.body || request.bodyUsed || request.body.locked) return;
  try {
    await request.body.pipeTo(new WritableStream());
  } catch (error) {
    console.warn("Draining the unread request body failed", error);
  }
}
