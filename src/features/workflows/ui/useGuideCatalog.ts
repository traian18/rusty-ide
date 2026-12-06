// The workspace's approach guides for the step editor and validation: listed once per
// workspace and again when guides change (a save on the Guides page, a conversion).

import { useEffect, useState } from "react";
import { useWorkspaceStore } from "../../../store";
import { approachesClient, onGuidesChanged, type GuideEntry } from "../../approaches";

const cache = new Map<string, Promise<GuideEntry[]>>();

function listGuides(root: string): Promise<GuideEntry[]> {
  let listed = cache.get(root);
  if (!listed) {
    listed = approachesClient.list(root).then((list) => list.guides).catch(() => {
      cache.delete(root);
      return [];
    });
    cache.set(root, listed);
  }
  return listed;
}

/** The guides, or undefined while they load (or without the native host): no warnings then. */
export function useGuideCatalog(): GuideEntry[] | undefined {
  const root = useWorkspaceStore((state) => state.rootPath);
  const [guides, setGuides] = useState<GuideEntry[] | undefined>();
  const [version, setVersion] = useState(0);
  useEffect(() => onGuidesChanged(() => {
    cache.clear();
    setVersion((current) => current + 1);
  }), []);
  useEffect(() => {
    if (!root) return;
    let current = true;
    void listGuides(root).then((list) => { if (current) setGuides(list); });
    return () => { current = false; };
  }, [root, version]);
  return guides;
}
