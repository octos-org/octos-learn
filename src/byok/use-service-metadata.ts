import { ApiError } from "@/api/client";
import { useEffect, useState } from "react";
import { cachedServiceMetadata, listClientServices, subscribeServices, type Capability, type ServiceMetadata } from "./services";

export type ServiceMetadataMap = Partial<Record<Capability, ServiceMetadata>>;
export function useServiceMetadata(profileId?: string) {
  const [metadata, setMetadata] = useState<ServiceMetadataMap>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    const unsubscribe = profileId ? subscribeServices(() => {
      const current = cachedServiceMetadata(profileId);
      if (current) { setMetadata(current); setError(""); }
    }) : undefined;
    listClientServices().then(result => {
      if (profileId && profileId !== result.profile_id) throw new Error("Account changed");
      if (active) { setMetadata(result.services); setError(""); }
    }).catch(error => { if (active) setError(error instanceof ApiError ? `Could not load service configuration (${error.status}). ${error.message}` : "Could not load service configuration. Reload to try again."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; unsubscribe?.(); };
  }, [version, profileId]);
  const reload = () => { setLoading(true); setError(""); setVersion(value => value + 1); };
  return { metadata, loading, error, reload };
}
