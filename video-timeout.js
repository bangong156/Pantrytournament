// Older Safari supports aborting fetch but has no AbortSignal.timeout().
// Keep the deadline active while the response body is being read as well.
export async function withVideoTimeout(ms, run) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Kết nối quá chậm. Kiểm tra mạng và thử lại.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
