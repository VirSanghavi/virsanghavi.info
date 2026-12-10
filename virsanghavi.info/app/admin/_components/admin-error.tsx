import { CmsError } from "@/lib/cms/github";

/** What an admin page shows when it cannot reach the content store. */
export function AdminLoadError({ error }: { error: unknown }) {
  const notConnected = error instanceof CmsError && error.status === 503;
  return (
    <p className="admin-error-box" role="alert">
      {notConnected
        ? "Publishing is not connected on this deployment, so nothing can be read or saved here. Set GITHUB_CMS_TOKEN in the Vercel project."
        : `The site's content could not be loaded: ${error instanceof Error ? error.message : String(error)}. Reload to try again.`}
    </p>
  );
}
