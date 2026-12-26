import "dotenv/config";
import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { getPhotoRepo } from "./db/index.js";
import { getAuthMode } from "./middleware/auth.js";
import { isHfConfigured } from "./services/hfClient.js";
import { getMediaStorage } from "./services/storage.js";

const port = Number(process.env.PORT || 3001);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Aurelia Skies API listening on http://127.0.0.1:${info.port}`);
  console.log(`  db      : ${getPhotoRepo().mode}`);
  console.log(`  storage : ${getMediaStorage().mode}`);
  console.log(`  auth    : ${getAuthMode()}`);
  console.log(`  hf-api  : ${isHfConfigured() ? process.env.HF_SPACE_ID : "unset (configure HF_SPACE_ID)"}`);
});
