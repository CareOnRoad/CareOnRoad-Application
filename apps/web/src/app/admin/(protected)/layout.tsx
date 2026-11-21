import { requireAdmin } from "@/lib/auth/require-admin";

/**
 * Vercel kills a function that runs past its duration budget and returns
 * `FUNCTION_INVOCATION_TIMEOUT` (504).
 *
 * The admin dashboard fans out to ten backend reads in parallel, and each one
 * is allowed up to 15s (`DEFAULT_TIMEOUT_MS` in `lib/api/server-client.ts`),
 * so the worst case is bounded by the slowest read rather than the sum. This
 * budget must be larger than that ceiling.
 *
 * Note: for the App Router this must be a route segment export — the
 * `functions` key in `vercel.json` does not apply to Next.js projects.
 */
export const maxDuration = 30;

/**
 * Layout for every protected admin page.
 *
 * The guard resolves the caller before rendering, so a non-admin request never
 * reaches the page. This is UX only — the backend re-checks authorization on
 * each admin API call, so bypassing this layout cannot expose data.
 *
 * The route group `(protected)` keeps `/admin/login` outside this guard;
 * otherwise the login page would redirect to itself in a loop.
 */
export default async function AdminProtectedLayout({
  children
}: {
  children: React.ReactNode;
}) {
  await requireAdmin();

  return <div className="min-h-screen w-full">{children}</div>;
}
