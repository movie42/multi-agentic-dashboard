"use client";

import { useEffect, useRef, useState } from "react";
import type { RolesResponse } from "@/common/canvas/api";
import { DEFAULT_ROLES, type AgentRole } from "@/common/roles/roles";
import { readJson } from "@/client/shared/api/json";

export interface Roles {
  roles: readonly AgentRole[];
  save: (roles: AgentRole[]) => Promise<void>;
}

/** The app's agent roles; the defaults until the saved ones load, and again on window focus. */
export function useRoles(): Roles {
  const [roles, setRoles] = useState<readonly AgentRole[]>(DEFAULT_ROLES);
  /** The load on the way; a save aborts it so an older read never shows over what was just saved. */
  const controller = useRef(new AbortController());

  useEffect(() => {
    const load = () => {
      controller.current.abort();
      controller.current = new AbortController();
      const { signal } = controller.current;
      fetch("/api/roles", { cache: "no-store", signal })
        .then((response) => readJson<RolesResponse>(response))
        .then((body) => {
          if (signal.aborted) return;
          if (!body.ok) throw new Error(body.error);
          setRoles(body.roles);
        })
        .catch((error: unknown) => {
          if (!signal.aborted) console.warn("[roles] load failed", error);
        });
    };
    load();
    window.addEventListener("focus", load);
    return () => {
      controller.current.abort();
      window.removeEventListener("focus", load);
    };
  }, []);

  return {
    roles,
    save: async (next) => {
      controller.current.abort();
      const body = await readJson<RolesResponse>(await fetch("/api/roles", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ roles: next }) }));
      if (!body.ok) throw new Error(body.error);
      setRoles(body.roles);
    },
  };
}
