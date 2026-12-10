"use client";

import { useEffect, useState } from "react";
import { api } from "./api";

type Deploy = { state: "pending" | "building" | "ready" | "failed" | "unknown"; url: string | null; description: string | null; live: boolean };

/**
 * After a save: follows the deploy Vercel starts for that commit and says,
 * in plain words, when the change is live, or that the build failed and the
 * site still shows the previous version. Static text, nothing animates.
 */
export function PublishStatus({ commitSha, viewHref, what = "Saved" }: { commitSha: string; viewHref?: string | null; what?: string }) {
  const [state, setState] = useState<Deploy | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    let stop = false;
    const started = Date.now();
    setState(null);
    setTimedOut(false);
    const tick = async () => {
      if (stop) return;
      const r = await api<Deploy>("GET", `/api/admin/deploy?sha=${commitSha}`);
      if (stop) return;
      if (r.ok) setState(r.data);
      const done = r.ok && (r.data.live || r.data.state === "failed");
      if (done) return;
      if (Date.now() - started > 8 * 60_000) {
        setTimedOut(true);
        return;
      }
      setTimeout(tick, 4000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [commitSha]);

  const failed = state?.state === "failed";
  const live = state?.live;
  return (
    <p className={`admin-status${failed ? " is-error" : live ? " is-done" : ""}`} role="status" aria-live="polite">
      {failed ? (
        <>
          {what}, but the site build failed, so the site still shows the previous version.{" "}
          {state?.url ? (
            <a href={state.url} target="_blank" rel="noopener noreferrer">
              See the build log
            </a>
          ) : null}
        </>
      ) : live ? (
        <>
          {what}. Live on the site now.{" "}
          {viewHref ? (
            <a href={viewHref} target="_blank" rel="noopener noreferrer">
              View it
            </a>
          ) : null}
        </>
      ) : timedOut ? (
        <>
          {what}. The site has not finished publishing after 8 minutes.{" "}
          {state?.url ? (
            <a href={state.url} target="_blank" rel="noopener noreferrer">
              Check the deploy
            </a>
          ) : null}
        </>
      ) : (
        <>{what}. Publishing to the site, usually within a minute.</>
      )}
    </p>
  );
}
