import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { SplittableTabId } from "../splitView";

export function useOpenedMrpack(activateSidebarTab: (tab: SplittableTabId) => void, ready: boolean) {
  const [paths, setPaths] = useState<string[]>([]);
  const importing = useRef(false);
  const activate = useRef(activateSidebarTab);
  activate.current = activateSidebarTab;

  useEffect(() => {
    let disposed = false;
    let pending = Promise.resolve();
    const receive = () => {
      pending = pending.then(async () => {
        if (disposed) return;
        const batch = await invoke<string[]>("take_pending_mrpacks");
        if (disposed || !batch.length) return;
        setPaths((current) => [...current, ...batch]);
      }).catch(console.error);
    };

    const subscription = listen("mrpack-open-request", receive);
    void subscription.then(() => {
      if (!disposed) receive();
    }).catch(console.error);
    return () => {
      disposed = true;
      void subscription.then((unlisten) => unlisten()).catch(console.error);
    };
  }, []);

  useEffect(() => {
    if (ready && paths.length) activate.current("modpacks");
  }, [ready, paths]);

  return useCallback((importPack: (path: string) => Promise<void>) => {
    if (!ready || importing.current || !paths.length) return;
    importing.current = true;
    void importPack(paths[0]).finally(() => {
      importing.current = false;
      setPaths((current) => current.slice(1));
    }).catch(console.error);
  }, [ready, paths]);
}
