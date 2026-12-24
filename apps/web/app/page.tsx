import { getTextDirection } from "@riwayah/ui";
import { Button } from "@riwayah/ui/components/button";
import { color, font, leading, space, text, tracking } from "@riwayah/ui/theme/tokens.stylex";
import * as stylex from "@stylexjs/stylex";

const styles = stylex.create({
  main: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: space.s4,
    maxWidth: "42rem",
    marginInline: "auto",
    paddingBlock: space.s12,
    paddingInline: space.s6,
  },
  heading: {
    fontFamily: font.heading,
    fontSize: text.xl4,
    lineHeight: leading.xl4,
    letterSpacing: tracking.tight,
    fontWeight: 400,
    color: color.foreground,
  },
  description: {
    fontSize: text.sm,
    lineHeight: leading.base,
    color: color.mutedForeground,
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.s2,
    paddingTop: space.s2,
  },
});

export default function HomePage() {
  return (
    <main dir={getTextDirection("en")} {...stylex.props(styles.main)}>
      <h1 {...stylex.props(styles.heading)}>Isnad Graph Explorer</h1>
      <p {...stylex.props(styles.description)}>
        Monorepo scaffold initialized with Arene UI (Base UI + StyleX) in @riwayah/ui. Frontend
        navigation, Cytoscape.js graph explorer, and API integration will be implemented in Phase 5
        (issues #13–#17).
      </p>
      <div {...stylex.props(styles.actions)}>
        <Button>Explore Graph</Button>
        <Button variant="outline">Browse Hadiths</Button>
      </div>
    </main>
  );
}
