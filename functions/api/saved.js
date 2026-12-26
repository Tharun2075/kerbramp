// GET /api/saved : which of our samples have saved answers, and since when. It reads a file of ours, so no limit counts it.
import { endpoint, json } from "../_lib/http.js";
import { savedDays } from "../_lib/saved.js";

export const onRequest = endpoint("GET", async () => json(savedDays()));
