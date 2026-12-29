import { track } from "./shipsite-events";

/**
 * The site's own events, reported through the events kit so each lands in
 * shipsite_events (and on the analytics platforms, in production) only when
 * it actually happens. The kit itself reports task_start, task_complete,
 * task_error, export and page_view; these four are this tool's own.
 */
export type SiteEventName =
  | "clip_rejected"
  | "retake_start"
  | "listen_answered"
  | "task_failed";

export function siteEvent(
  name: SiteEventName,
  props: Readonly<Record<string, string | number | boolean>> = {},
): void {
  track(name, props);
}
