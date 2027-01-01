// Pictures only: the made-up demo shop with nothing connected.
import { db } from "../db";
import { connections } from "../db/schema";
db.update(connections).set({ status: "disconnected" }).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
