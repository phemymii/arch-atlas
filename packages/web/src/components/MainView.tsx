import { lazy, Suspense, type ReactNode } from "react";
import { useExplorerStore } from "../store/explorer";

const ArchitectureGraph = lazy(() =>
  import("./ArchitectureGraph").then((m) => ({ default: m.ArchitectureGraph })),
);
const NavigationView = lazy(() =>
  import("./NavigationView").then((m) => ({ default: m.NavigationView })),
);
const PackagesView = lazy(() =>
  import("./PackagesView").then((m) => ({ default: m.PackagesView })),
);
const DeadCodeView = lazy(() =>
  import("./DeadCodeView").then((m) => ({ default: m.DeadCodeView })),
);
const FoldersView = lazy(() =>
  import("./FoldersView").then((m) => ({ default: m.FoldersView })),
);
const BoundariesView = lazy(() =>
  import("./BoundariesView").then((m) => ({ default: m.BoundariesView })),
);

function ViewFallback() {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "var(--text-secondary)",
        fontSize: 13,
      }}
    >
      Loading view…
    </div>
  );
}

function Suspended({ children }: { children: ReactNode }) {
  return <Suspense fallback={<ViewFallback />}>{children}</Suspense>;
}

export function MainView() {
  const viewMode = useExplorerStore((s) => s.viewMode);
  const loading = useExplorerStore((s) => s.loading);
  const scanning = useExplorerStore((s) => s.scanning);

  if (loading) {
    return (
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div
          style={{
            width: 40,
            height: 40,
            border: "2px solid var(--border)",
            borderTopColor: "var(--accent)",
            borderRadius: "50%",
            animation: "spin 0.8s linear infinite",
          }}
        />
        <div style={{ color: "var(--text-secondary)", fontSize: 14 }}>
          Scanning project architecture...
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
      {scanning && (
        <div
          style={{
            position: "absolute",
            top: 72,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 20,
            background: "var(--bg-glass)",
            backdropFilter: "blur(12px)",
            border: "none",
            borderRadius: 20,
            padding: "6px 16px",
            fontSize: 12,
            color: "var(--accent)",
            boxShadow: "var(--shadow-soft)",
          }}
        >
          Updating graph...
        </div>
      )}

      <Suspended>
        {viewMode === "graph" && <ArchitectureGraph />}
        {viewMode === "navigation" && <NavigationView />}
        {viewMode === "packages" && <PackagesView />}
        {viewMode === "boundaries" && <BoundariesView />}
        {viewMode === "dead-code" && <DeadCodeView />}
        {viewMode === "folders" && <FoldersView />}
      </Suspended>
    </div>
  );
}
