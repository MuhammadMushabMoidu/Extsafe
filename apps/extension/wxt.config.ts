import { defineConfig } from "wxt";

export default defineConfig({
  manifest: ({ browser }) => ({
    name: "Extsafe",
    description: "Review the permissions reported for extensions in your active browser profile.",
    optional_permissions: ["management"],
    ...(browser === "firefox" && {
      browser_specific_settings: {
        gecko: {
          id: "extsafe-inventory@extsafe.local",
          strict_min_version: "140.0",
          data_collection_permissions: { required: ["none"] },
        },
      },
    }),
  }),
});
