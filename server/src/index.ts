import { buildApp } from "./app";
import { getEnv } from "./config/env";

const env = getEnv();

buildApp()
  .then((app) => app.listen({ host: "0.0.0.0", port: env.PORT }))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
