"use client";

import React, {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";

export type SceneEntry = {
  id: string;
  node: React.ReactNode;
  active: boolean;
  priority: number;
  /**
   * A stable, human-readable handle for the group this entry is mounted into.
   *
   * `id` comes from `useId`, so it changes shape between builds and says
   * nothing about which section it is. Anything that has to find a section's
   * geometry in the scene graph — <Diagnostics />'s bisect toggles — needs a
   * name that survives both. Falls back to `id` when a caller doesn't set one.
   */
  name?: string;
};

type Entries = Record<string, SceneEntry>;

type SceneRegistry = {
  register: (e: {
    id: string;
    node: React.ReactNode;
    priority?: number;
    active?: boolean;
    name?: string;
  }) => void;
  remove: (id: string) => void;
  setActive: (id: string, active: boolean) => void;
};

/**
 * The registry is a store outside React, not context state, and only
 * <SceneManager /> subscribes to its entries.
 *
 * It used to be `useState` in the provider, with `entries` in the context
 * value. Every `setActive` (a section coming near the viewport or leaving it,
 * a few times per scroll through the page) changed that value, and two things
 * followed in the same frame:
 *
 * - every slice that called `useSceneRegistry()` re-rendered its whole DOM
 *   subtree, though all they use are the three functions;
 * - the <Canvas /> re-rendered too, because R3F bridges every context above it
 *   into the scene. Each Canvas render calls R3F's `configure`, which compares
 *   the measured container rect (8 keys) to the store's `size` (4 keys), never
 *   finds them equal, and calls `setSize`. Every `useThree()` reading the size
 *   then re-rendered, and everything under them: all three section scenes,
 *   the hero's figure, every hull outline.
 *
 * Measured in dev (2026-12-18), each time About's scene went inactive about a
 * screen into the tunnel: 160 DOM components in 39ms, then 162 scene components
 * in 57ms, two frames of 42 and 73ms. Now 12 components in 2ms.
 *
 * Anything else that re-renders the Canvas still costs the whole scene, so
 * keep the contexts above it from changing.
 *
 * Now the context holds the store itself, which never changes, so nothing
 * re-renders through it.
 */
type Store = SceneRegistry & {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => Entries;
};

function createRegistry(): Store {
  let entries: Entries = {};
  const listeners = new Set<() => void>();

  const update = (fn: (prev: Entries) => Entries) => {
    const next = fn(entries);
    if (next === entries) return;
    entries = next;
    listeners.forEach((l) => l());
  };

  return {
    register: (e) =>
      update((prev) => {
        const prevEntry = prev[e.id];
        const nextEntry: SceneEntry = {
          id: e.id,
          node: e.node,
          priority: e.priority ?? prevEntry?.priority ?? 0,
          active: e.active ?? prevEntry?.active ?? false,
          name: e.name ?? prevEntry?.name,
        };

        // avoid pointless updates if nothing changed
        if (
          prevEntry &&
          prevEntry.node === nextEntry.node &&
          prevEntry.priority === nextEntry.priority &&
          prevEntry.active === nextEntry.active &&
          prevEntry.name === nextEntry.name
        ) {
          return prev;
        }

        return { ...prev, [e.id]: nextEntry };
      }),

    remove: (id) =>
      update((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }),

    setActive: (id, active) =>
      update((prev) => {
        const entry = prev[id];
        if (!entry || entry.active === active) return prev;
        return { ...prev, [id]: { ...entry, active } };
      }),

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    getSnapshot: () => entries,
  };
}

const SceneRegistryContext = createContext<Store | null>(null);

function useStore() {
  const ctx = useContext(SceneRegistryContext);
  if (!ctx)
    throw new Error(
      "useSceneRegistry must be used within <SceneRegistryProvider />",
    );
  return ctx;
}

/** `register`, `remove` and `setActive`: stable, and never re-render anything. */
export function useSceneRegistry(): SceneRegistry {
  return useStore();
}

/** Every registered entry. <SceneManager /> only: it re-renders on each change. */
export function useSceneEntries(): Entries {
  const store = useStore();
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
}

export function SceneRegistryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [store] = useState(createRegistry);

  return (
    <SceneRegistryContext.Provider value={store}>
      {children}
    </SceneRegistryContext.Provider>
  );
}
