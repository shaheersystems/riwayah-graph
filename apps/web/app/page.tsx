import { getTextDirection } from "@riwayah/ui";

export default function HomePage() {
  return (
    <main dir={getTextDirection("en")}>
      <h1>Isnad Graph Explorer</h1>
      <p>
        Monorepo scaffold initialized. Frontend navigation, Cytoscape.js graph explorer, and API
        integration will be implemented in Phase 5 (issues #13–#17).
      </p>
    </main>
  );
}
