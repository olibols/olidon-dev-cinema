import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    // Every act is reached by scrolling, in a fixed order, within one session.
    // Splitting them into separate chunks would trade one warm request for seven
    // cold ones mid-journey, which is exactly when a stall is least affordable.
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        manualChunks: {
          scroll: ["lenis"],
        },
      },
    },
  },
});
