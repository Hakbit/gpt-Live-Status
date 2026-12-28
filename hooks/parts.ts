// The panel and Clawd are two parts of one plugin.
// Claude Code takes one hook without a matcher for each event of a plugin, so Clawd names a field that is always
// there: `EVERY_CLAWD` matches any text. And where one hook of a plugin fails, it leaves out the plugin's others on
// that event too, so each part keeps its own faults to itself.
import type { EngineInterface } from 'claude-code'

export const EVERY_CLAWD = /(?:)/

type Next = (e: any) => any

/**
 * Runs one part's hook so that a fault in it only costs that part: whatever it had not passed on yet goes on, once.
 * The hook goes on through the `pass` it is given, and uses it as it would `next`.
 */
export async function apart<N extends Next>($: EngineInterface, part: string, e: unknown, next: N, hook: (pass: N) => Promise<Awaited<ReturnType<N>>>): Promise<Awaited<ReturnType<N>>> {
  let beneath: Promise<Awaited<ReturnType<N>>> | undefined
  const pass = ((passed: unknown) => (beneath = Promise.resolve(next(passed)))) as N
  try {
    // A failure from beneath comes through here as well, and is no fault of the hook's.
    return await hook(pass)
  } catch (error) {
    const settled = beneath ?? next(e)
    const isBeneaths = await Promise.resolve(settled).then(() => false, (reason: unknown) => reason === error)
    if (!isBeneaths) $.ui.log(`${part}: ${error instanceof Error ? error.message : String(error)}`, { to: 'debug' })
    return settled
  }
}
