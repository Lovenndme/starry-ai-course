/**
 * 小蓝的后台在哪。在自己电脑上（开发、双击离线版）是本机的 4180；
 * 网站放到服务器上，后台就和网页在同一个地址，由服务器转到它自己的 4180。
 */
export function agentAddress(page: Pick<Location, 'protocol' | 'hostname' | 'origin'> | undefined = globalThis.location): string {
  const online = page && /^https?:$/.test(page.protocol) && !/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(page.hostname);
  return online ? page.origin : 'http://127.0.0.1:4180';
}
