import "./server/jobs/handlers";
import { startWorker } from "./server/jobs";
import { logger } from "./server/core/logger";

const worker = startWorker();
const stop = async () => {
  logger.info("worker stopping");
  await worker.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
